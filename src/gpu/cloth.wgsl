// Field order, binding numbers and entry point names are mirrored by simulation.ts.
struct Uniforms {
  resolution: u32, nodeCount: u32, collisionStride: u32, tetherCount: u32,
  spacing: f32, drag: f32, gravity: f32, wind: f32,
  time: f32, stretch: f32, shear: f32, bend: f32,
  terrainRelief: f32, floorMargin: f32, collisionDistance: f32, floorFriction: f32,
  clothFriction: f32, internalDamping: f32,
  /** Radius of a clamp in node distances. */
  clampRadius: f32,
  /** Buckets of the contact hash grid. */
  bucketCount: u32,
  tethers: array<vec4u, 2>,
  /** Steps still to come in this batch, including this one; set before every step. */
  stepsLeft: f32,
}

@group(0) @binding(0) var<uniform> U: Uniforms;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> previous: array<vec4f>;
/**
 * xyz: target position, w: 1 if pinned, 2 if just pinned and to be held where it is (xyz not
 * known yet), negative if grabbed (magnitude = weight).
 */
@group(0) @binding(4) var<storage, read> pinTargets: array<vec4f>;
/**
 * Contact grid, sorted by bucket: the count of every bucket, then where its quads start, then
 * the quads of all buckets one after the other, and last the number of quads placed so far.
 */
@group(0) @binding(5) var<storage, read_write> hashGrid: array<atomic<u32>>;
/** Per node: count, then CONTACTS nearby triangles (2 * quad + half). */
@group(0) @binding(6) var<storage, read_write> contacts: array<u32>;

/** Seconds per step, like STEP_SECONDS in simulation.ts. */
const STEP: f32 = 1.0 / 240.0;
const CONTACTS: u32 = 16u;
/** Viscous part of the air drag, per second: lets slow motion die out, where the quadratic part vanishes. */
const VISCOUS_DRAG: f32 = 0.4;
/** Scale of the scene, like WORLD_SCALE in sim/cloth.ts. */
const WORLD_SCALE: f32 = 0.9 / 4.2;

/**
 * Relative inverse mass of a node. A node stands for the cloth around it: a border node
 * for half a cell, a corner node for a quarter, so they give way more easily.
 */
fn inverseMass(coords: vec2i) -> f32 {
  let last = i32(U.resolution) - 1;
  let onBorder = select(0.0, 1.0, coords.x == 0 || coords.x == last) + select(0.0, 1.0, coords.y == 0 || coords.y == last);
  return exp2(onBorder);
}

/** Share of a correction that the node at `coords` takes; the rest goes to the neighbor, a pinned one takes none. */
fn correctionShare(coords: vec2i, neighborCoords: vec2i, neighborPinned: bool) -> f32 {
  let own = inverseMass(coords);
  return own / (own + select(inverseMass(neighborCoords), 0.0, neighborPinned));
}

/**
 * Jacobi relaxation: the corrections of one kind of constraint (stretch, shear, bend) are
 * averaged over the constraints the node has and scaled by this and the stiffness. A node
 * at the border has fewer constraints, so it is no softer than one in the middle.
 */
const RELAXATION: f32 = 1.2;

fn nodeCoords(node: u32) -> vec2i {
  return vec2i(i32(node % U.resolution), i32(node / U.resolution));
}

/** Node at the given coordinates (x: column, y: row), clamped to the cloth. */
fn nodeAt(coords: vec2i) -> u32 {
  let clamped = clamp(coords, vec2i(0), vec2i(i32(U.resolution) - 1));
  return u32(clamped.y) * U.resolution + u32(clamped.x);
}

/** Pulls grabbed nodes to the target, more weakly at the edge of the grab area. */
fn pullTowardsGrab(position: vec3f, pinTarget: vec4f) -> vec3f {
  return mix(position, pinTarget.xyz, clamp(-pinTarget.w, 0.0, 1.0) * 0.25);
}

@compute @workgroup_size(64)
fn integrate(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  let pinTarget = pinTargets[node];
  if (pinTarget.w > 0.5) {
    let current = src[node].xyz;
    // In equal parts over the steps of the batch, so a moved clamp does not jump. The previous
    // position follows one step behind, so a released clamp keeps its speed.
    let next = select(mix(current, pinTarget.xyz, 1.0 / max(U.stepsLeft, 1.0)), current, pinTarget.w > 1.5);
    dst[node] = vec4f(next, 1.0);
    previous[node] = vec4f(current, 1.0);
    return;
  }
  let position = src[node].xyz;
  let coords = nodeCoords(node);
  // Position change per column step and per row step.
  let dColumn = src[nodeAt(coords + vec2i(1, 0))].xyz - src[nodeAt(coords - vec2i(1, 0))].xyz;
  let dRow = src[nodeAt(coords + vec2i(0, 1))].xyz - src[nodeAt(coords - vec2i(0, 1))].xyz;
  let rawNormal = cross(dRow, dColumn);
  let normal = rawNormal / max(length(rawNormal), 1e-9);
  // The air moves with the wind; drag acts on the speed of the node relative to it.
  let gust = 0.65 + 0.35 * sin(U.time * 1.9 + (position.x * 1.3 + position.z * 1.1) / WORLD_SCALE) * cos(U.time * 1.2 - position.z * 0.9 / WORLD_SCALE);
  let air = vec3f(0.884, 0.0, 0.468) * (U.wind * gust);
  var relative = (position - previous[node].xyz) / STEP - air;
  // Pressure drag along the normal, quadratic in the speed and the same from both sides.
  // Solved implicitly, so that it cannot overshoot however fast the node is.
  let across = dot(relative, normal);
  relative -= normal * (across - across / (1.0 + U.drag * abs(across) * STEP));
  relative *= exp(-VISCOUS_DRAG * STEP);
  var travel = (relative + air) * STEP + vec3f(0.0, -U.gravity, 0.0) * STEP * STEP;
  // No step farther than half the collision distance, otherwise the node skips a layer.
  travel *= min(1.0, 0.5 * U.collisionDistance / max(length(travel), 1e-9));
  var next = position + travel;
  next = pullTowardsGrab(next, pinTarget);
  dst[node] = vec4f(next, 1.0);
  previous[node] = vec4f(position, 1.0);
}

/**
 * Jacobi: every node reads the old neighbors and writes only itself. Stretch, shear and
 * bend are averaged separately (see RELAXATION).
 */
@compute @workgroup_size(64)
fn solve(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  let position = src[node].xyz;
  // Pinned nodes do not give way.
  if (pinTargets[node].w > 0.5) {
    dst[node] = vec4f(position, 1.0);
    return;
  }
  let coords = nodeCoords(node);
  let neighborOffsets = array<vec2i, 12>(
    vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1),
    vec2i(1, 1), vec2i(-1, -1), vec2i(1, -1), vec2i(-1, 1),
    vec2i(2, 0), vec2i(-2, 0), vec2i(0, 2), vec2i(0, -2),
  );
  var sums = array<vec3f, 3>(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  var counts = array<f32, 3>(0.0, 0.0, 0.0);
  for (var i = 0; i < 12; i++) {
    let neighborCoords = coords + neighborOffsets[i];
    if (any(neighborCoords < vec2i(0)) || any(neighborCoords >= vec2i(i32(U.resolution)))) { continue; }
    let neighbor = nodeAt(neighborCoords);
    let group = select(select(0u, 1u, i >= 4), 2u, i >= 8);
    counts[group] += 1.0;
    let offset = src[neighbor].xyz - position;
    let dist = length(offset);
    if (dist < 1e-7) { continue; }
    let rest = U.spacing * select(select(1.0, 1.41421356, i >= 4), 2.0, i >= 8);
    let share = correctionShare(coords, neighborCoords, pinTargets[neighbor].w > 0.5);
    sums[group] += offset * ((dist - rest) / dist) * share;
  }
  var correction = vec3f(0.0);
  let stiffness = vec3f(U.stretch, U.shear, U.bend);
  for (var group = 0u; group < 3u; group++) {
    if (counts[group] > 0.0) { correction += sums[group] * (RELAXATION * stiffness[group] / counts[group]); }
  }
  dst[node] = vec4f(position + correction, 1.0);
}

/**
 * Internal damping: lets the velocity of a node follow the mean of its neighbors, which leaves
 * the motion of the cloth as a whole alone. Runs once per step on the finished positions and
 * writes the new previous positions to dst, which are then copied over previous.
 */
@compute @workgroup_size(64)
fn damp(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  let position = src[node].xyz;
  if (pinTargets[node].w > 0.5) {
    dst[node] = previous[node];
    return;
  }
  let coords = nodeCoords(node);
  let directions = array<vec2i, 4>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1));
  var sum = vec3f(0.0);
  var count = 0.0;
  for (var i = 0; i < 4; i++) {
    let neighborCoords = coords + directions[i];
    if (any(neighborCoords < vec2i(0)) || any(neighborCoords >= vec2i(i32(U.resolution)))) { continue; }
    let neighbor = nodeAt(neighborCoords);
    sum += src[neighbor].xyz - previous[neighbor].xyz;
    count += 1.0;
  }
  let velocity = position - previous[node].xyz;
  dst[node] = vec4f(position - mix(velocity, sum / count, U.internalDamping), 1.0);
}

// MAX_STRETCH, the longest an edge may get relative to its rest length, is put in front by simulation.ts.

/**
 * Hard stretch limit on the row and column edges. Jacobi: every node moves towards
 * its neighbors by half of what an edge exceeds the limit (all of it if the
 * neighbor is pinned). Only lengthening is corrected, so folds stay possible.
 */
@compute @workgroup_size(64)
fn limit(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  let position = src[node].xyz;
  if (pinTargets[node].w > 0.5) {
    dst[node] = vec4f(position, 1.0);
    return;
  }
  let coords = nodeCoords(node);
  let directions = array<vec2i, 4>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1));
  var sum = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let neighborCoords = coords + directions[i];
    if (any(neighborCoords < vec2i(0)) || any(neighborCoords >= vec2i(i32(U.resolution)))) { continue; }
    let neighbor = nodeAt(neighborCoords);
    let offset = src[neighbor].xyz - position;
    let dist = length(offset);
    let excess = dist - U.spacing * MAX_STRETCH;
    if (excess <= 0.0 || dist < 1e-7) { continue; }
    let share = correctionShare(coords, neighborCoords, pinTargets[neighbor].w > 0.5);
    sum += offset / dist * excess * share;
  }
  dst[node] = vec4f(position + sum, 1.0);
}

/** Node distance of the coarse level (a level stride, set per pipeline from simulation.ts). */
override STRIDE: i32 = 2;

/**
 * Coarse level: otherwise a correction only travels a few nodes per pass, which
 * makes high resolutions soft. Tension only acts against stretching so that folds
 * remain possible; bending stiffens the cloth as at a low resolution.
 */
@compute @workgroup_size(64)
fn coarse(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  let position = src[node].xyz;
  if (pinTargets[node].w > 0.5) {
    dst[node] = vec4f(position, 1.0);
    return;
  }
  let coords = nodeCoords(node);
  let directions = array<vec2i, 12>(
    vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1),
    vec2i(1, 1), vec2i(-1, -1), vec2i(1, -1), vec2i(-1, 1),
    vec2i(2, 0), vec2i(-2, 0), vec2i(0, 2), vec2i(0, -2),
  );
  var sums = array<vec3f, 3>(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  var counts = array<f32, 3>(0.0, 0.0, 0.0);
  for (var i = 0; i < 12; i++) {
    let neighborCoords = coords + directions[i] * STRIDE;
    if (any(neighborCoords < vec2i(0)) || any(neighborCoords >= vec2i(i32(U.resolution)))) { continue; }
    let neighbor = nodeAt(neighborCoords);
    let group = select(select(0u, 1u, i >= 4), 2u, i >= 8);
    counts[group] += 1.0;
    let offset = src[neighbor].xyz - position;
    let dist = length(offset);
    let rest = U.spacing * f32(STRIDE) * length(vec2f(directions[i]));
    if (dist < 1e-7 || (i < 8 && dist <= rest)) { continue; }
    let share = correctionShare(coords, neighborCoords, pinTargets[neighbor].w > 0.5);
    sums[group] += offset * ((dist - rest) / dist) * share;
  }
  var correction = vec3f(0.0);
  let stiffness = vec3f(U.stretch, U.shear, U.bend);
  for (var group = 0u; group < 3u; group++) {
    if (counts[group] > 0.0) { correction += sums[group] * (RELAXATION * stiffness[group] / counts[group]); }
  }
  dst[node] = vec4f(position + correction, 1.0);
}

fn bucketOf(cell: vec3i) -> u32 {
  let h = (u32(cell.x) * 73856093u) ^ (u32(cell.y) * 19349663u) ^ (u32(cell.z) * 83492791u);
  return h % U.bucketCount;
}

/** Edge length of a hash grid cell: twice the reach within which a quad is remembered. */
fn cellSize() -> f32 {
  return 2.0 * (2.0 * U.collisionDistance + 0.75 * f32(U.collisionStride) * U.spacing);
}

/** The bucket of the quad named after `node`, from its center; -1 if the node names no quad. */
fn quadBucket(node: u32) -> i32 {
  let coords = nodeCoords(node);
  let stride = i32(U.collisionStride);
  if (any(coords % stride != vec2i(0)) || any(coords + stride >= vec2i(i32(U.resolution)))) { return -1; }
  let center = 0.25 * (src[node].xyz + src[nodeAt(coords + vec2i(stride, 0))].xyz
    + src[nodeAt(coords + vec2i(0, stride))].xyz + src[nodeAt(coords + vec2i(stride))].xyz);
  return i32(bucketOf(vec3i(floor(center / cellSize()))));
}

/** First pass of the grid: how many quads every bucket gets. */
@compute @workgroup_size(64)
fn insert(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= U.nodeCount) { return; }
  let bucket = quadBucket(id.x);
  if (bucket >= 0) { atomicAdd(&hashGrid[bucket], 1u); }
}

/** Second pass, over the buckets: gives each one room for its quads and resets the count. */
@compute @workgroup_size(64)
fn allocate(@builtin(global_invocation_id) id: vec3u) {
  let bucket = id.x;
  if (bucket >= U.bucketCount) { return; }
  let count = atomicExchange(&hashGrid[bucket], 0u);
  if (count == 0u) { return; }
  atomicStore(&hashGrid[U.bucketCount + bucket], atomicAdd(&hashGrid[arrayLength(&hashGrid) - 1u], count));
}

/** Third pass: enters every quad, which counts the buckets up again. */
@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= U.nodeCount) { return; }
  let bucket = quadBucket(id.x);
  if (bucket < 0) { return; }
  let slot = atomicLoad(&hashGrid[U.bucketCount + u32(bucket)]) + atomicAdd(&hashGrid[bucket], 1u);
  atomicStore(&hashGrid[2u * U.bucketCount + slot], id.x);
}

/** Barycentric weights of the point in the triangle abc closest to p. */
fn closestPoint(p: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec3f {
  let ab = b - a;
  let ac = c - a;
  let ap = p - a;
  let d1 = dot(ab, ap);
  let d2 = dot(ac, ap);
  if (d1 <= 0.0 && d2 <= 0.0) { return vec3f(1.0, 0.0, 0.0); }
  let bp = p - b;
  let d3 = dot(ab, bp);
  let d4 = dot(ac, bp);
  if (d3 >= 0.0 && d4 <= d3) { return vec3f(0.0, 1.0, 0.0); }
  let vc = d1 * d4 - d3 * d2;
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) {
    let v = d1 / (d1 - d3);
    return vec3f(1.0 - v, v, 0.0);
  }
  let cp = p - c;
  let d5 = dot(ab, cp);
  let d6 = dot(ac, cp);
  if (d6 >= 0.0 && d5 <= d6) { return vec3f(0.0, 0.0, 1.0); }
  let vb = d5 * d2 - d1 * d6;
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) {
    let w = d2 / (d2 - d6);
    return vec3f(1.0 - w, 0.0, w);
  }
  let va = d3 * d6 - d5 * d4;
  if (va <= 0.0 && d4 >= d3 && d5 >= d6) {
    let w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return vec3f(0.0, 1.0 - w, w);
  }
  let total = 1.0 / (va + vb + vc);
  return vec3f(1.0 - (vb + vc) * total, vb * total, vc * total);
}

/** The three nodes of a triangle; two triangles per quad, quads named after their first node. */
fn triangleNodes(triangleId: u32) -> vec3u {
  let quadCoords = nodeCoords(triangleId / 2u);
  let stride = i32(U.collisionStride);
  let right = nodeAt(quadCoords + vec2i(stride, 0));
  let down = nodeAt(quadCoords + vec2i(0, stride));
  if (triangleId % 2u == 0u) { return vec3u(triangleId / 2u, down, right); }
  return vec3u(right, down, nodeAt(quadCoords + vec2i(stride)));
}

/** Remembers for every node the nearest triangles of other layers for the next steps. */
@compute @workgroup_size(64)
fn find(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  let contactStart = node * (CONTACTS + 1u);
  let position = src[node].xyz;
  let coords = nodeCoords(node);
  let stride = i32(U.collisionStride);
  // Whatever is closer than the collision distance in the flat cloth does not repel.
  let near = i32(ceil(U.collisionDistance / U.spacing)) + 1;
  let first = vec3i(floor(position / cellSize() - 0.5));
  var contactCount = 0u;
  var distances: array<f32, CONTACTS>;
  var seen: array<u32, 8>;
  for (var corner = 0u; corner < 8u; corner++) {
    let bucket = bucketOf(first + vec3i(i32(corner & 1u), i32((corner >> 1u) & 1u), i32((corner >> 2u) & 1u)));
    seen[corner] = bucket;
    var duplicate = false;
    for (var earlier = 0u; earlier < corner; earlier++) { duplicate = duplicate || seen[earlier] == bucket; }
    if (duplicate) { continue; }
    let quadCount = atomicLoad(&hashGrid[bucket]);
    if (quadCount == 0u) { continue; }
    let start = 2u * U.bucketCount + atomicLoad(&hashGrid[U.bucketCount + bucket]);
    for (var slotIndex = 0u; slotIndex < quadCount; slotIndex++) {
      let quadNode = atomicLoad(&hashGrid[start + slotIndex]);
      let quadCoords = nodeCoords(quadNode);
      if (all(coords >= quadCoords - near) && all(coords <= quadCoords + stride + near)) { continue; }
      for (var triangleHalf = 0u; triangleHalf < 2u; triangleHalf++) {
        let nodes = triangleNodes(quadNode * 2u + triangleHalf);
        let a = src[nodes.x].xyz;
        let b = src[nodes.y].xyz;
        let c = src[nodes.z].xyz;
        let weights = closestPoint(position, a, b, c);
        let dist = distance(position, weights.x * a + weights.y * b + weights.z * c);
        if (dist >= 2.0 * U.collisionDistance) { continue; }
        // When the list is full, a nearer triangle replaces the farthest one.
        var slot = contactCount;
        if (contactCount < CONTACTS) {
          contactCount++;
        } else {
          slot = 0u;
          for (var other = 1u; other < CONTACTS; other++) {
            if (distances[other] > distances[slot]) { slot = other; }
          }
          if (dist >= distances[slot]) { continue; }
        }
        distances[slot] = dist;
        contacts[contactStart + 1u + slot] = quadNode * 2u + triangleHalf;
      }
    }
  }
  contacts[contactStart] = contactCount;
}

/**
 * Keeps every node at the collision distance from the remembered triangles. Which
 * side it stays on (orientation) is decided by its position in the previous step:
 * a node that slipped through is pushed back.
 */
@compute @workgroup_size(64)
fn collide(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  let position = src[node].xyz;
  if (pinTargets[node].w > 0.5) {
    dst[node] = vec4f(position, 1.0);
    return;
  }
  let contactStart = node * (CONTACTS + 1u);
  let previousPosition = previous[node].xyz;
  var push = vec3f(0.0);
  var velocity = vec3f(0.0);
  var totalWeight = 0.0;
  var touching = 0.0;
  for (var contact = 0u; contact < contacts[contactStart]; contact++) {
    let nodes = triangleNodes(contacts[contactStart + 1u + contact]);
    let a = src[nodes.x].xyz;
    let b = src[nodes.y].xyz;
    let c = src[nodes.z].xyz;
    let weights = closestPoint(position, a, b, c);
    let offset = position - (weights.x * a + weights.y * b + weights.z * c);
    let dist = length(offset);
    let normal = cross(b - a, c - a);
    let area = length(normal);
    if (area < 1e-12) { continue; }
    let unit = normal / area;
    let previousA = previous[nodes.x].xyz;
    let previousB = previous[nodes.y].xyz;
    let previousC = previous[nodes.z].xyz;
    let orientation = select(-1.0, 1.0, dot(previousPosition - previousA, cross(previousB - previousA, previousC - previousA)) >= 0.0);
    let height = dot(offset, unit) * orientation;
    // Above the triangle the orientation counts, at the edge only the distance.
    let inside = all(weights > vec3f(0.0));
    var correction = vec3f(0.0);
    // Swept test: did the node go through the triangle during this step, however far?
    var crossed = false;
    let before = dot(previousPosition - previousA, cross(previousB - previousA, previousC - previousA)) * orientation;
    if (before > 0.0 && height < 0.0) {
      let startHeight = dot(previousPosition - previousA, normalize(cross(previousB - previousA, previousC - previousA))) * orientation;
      let time = startHeight / (startHeight - height);
      let at = mix(previousPosition, position, time);
      let atA = mix(previousA, a, time);
      let atB = mix(previousB, b, time);
      let atC = mix(previousC, c, time);
      let hit = closestPoint(at, atA, atB, atC);
      crossed = distance(at, hit.x * atA + hit.y * atB + hit.z * atC) < 0.1 * U.collisionDistance;
    }
    if (crossed || (inside && height < U.collisionDistance && height > -2.0 * U.collisionDistance)) {
      correction = unit * orientation * (U.collisionDistance - height);
    } else if (!inside && dist < U.collisionDistance && dist > 1e-6) {
      correction = offset / dist * (U.collisionDistance - dist);
    } else {
      continue;
    }
    // Deeper contacts weigh more.
    let weight = length(correction);
    push += correction * weight;
    totalWeight += weight;
    // Only sliding along the triangle counts; a pull towards or away from it would glue folds shut.
    let slide = weights.x * (a - previousA) + weights.y * (b - previousB) + weights.z * (c - previousC) - (position - previousPosition);
    velocity += slide - unit * dot(slide, unit);
    touching += 1.0;
  }
  if (touching > 0.0) {
    push /= max(totalWeight, 1e-9);
    velocity /= touching;
  }
  // Coulomb friction: sliding stops as long as it is at most the friction coefficient times
  // the push apart, beyond that it is only reduced by so much. Both layers take half.
  let slip = length(velocity);
  let grip = min(1.0, U.clothFriction * length(push) / max(slip, 1e-12));
  dst[node] = vec4f(position + push + velocity * (0.5 * grip), 1.0);
}

fn terrainHeight(worldX: f32, worldZ: f32) -> f32 {
  let x = worldX / WORLD_SCALE;
  let z = worldZ / WORLD_SCALE;
  let hill1 = 0.42 * sin(x * 0.65 + 0.4) * cos(z * 0.62 - 0.3);
  let hill2 = 0.22 * cos(x * 1.35 - z * 1.15);
  let dome = 0.55 * exp(-(x * x + z * z) * 0.14);
  return WORLD_SCALE * (-0.55 + U.terrainRelief * (hill1 + hill2 + dome));
}

@compute @workgroup_size(64)
fn finalize(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  var position = src[node].xyz;
  if (pinTargets[node].w > 0.5) {
    dst[node] = vec4f(position, 1.0);
    return;
  }
  position = pullTowardsGrab(position, pinTargets[node]);
  // No node farther from a tether than in the flat cloth.
  let coords = vec2f(nodeCoords(node));
  for (var tether = 0u; tether < U.tetherCount; tether++) {
    let pinNode = U.tethers[tether / 4u][tether % 4u];
    let limit = distance(coords, vec2f(nodeCoords(pinNode))) * U.spacing * MAX_STRETCH;
    let offset = position - pinTargets[pinNode].xyz;
    let dist = length(offset);
    if (dist > limit) { position = pinTargets[pinNode].xyz + offset * (limit / dist); }
    // The same from the rim of the clamp on the way to this node: measured from the pin alone,
    // a node next to a wide clamp could swing far away from its clamped neighbor.
    let pinCoords = vec2f(nodeCoords(pinNode));
    let away = coords - pinCoords;
    if (length(away) <= U.clampRadius) { continue; }
    let anchorCoords = vec2i(round(pinCoords + normalize(away) * (U.clampRadius - 0.75)));
    let anchor = pinTargets[nodeAt(anchorCoords)];
    if (anchor.w <= 0.5) { continue; }
    let reach = distance(coords, vec2f(anchorCoords)) * U.spacing * MAX_STRETCH;
    let fromRim = position - anchor.xyz;
    let rimDist = length(fromRim);
    if (rimDist > reach) { position = anchor.xyz + fromRim * (reach / rimDist); }
  }
  var previousPosition = previous[node].xyz;
  // At the edge of the world the speed towards it ends.
  let bounded = clamp(position.xz, vec2f(-8.9 * WORLD_SCALE), vec2f(8.9 * WORLD_SCALE));
  if (bounded.x != position.x) { position.x = bounded.x; previousPosition.x = bounded.x; }
  if (bounded.y != position.z) { position.z = bounded.y; previousPosition.z = bounded.y; }
  let terrainY = terrainHeight(position.x, position.z) + U.floorMargin;
  if (position.y < terrainY) {
    // Out along the normal of the terrain, so that a slope pushes sideways too.
    let e = 0.001;
    let slopeX = (terrainHeight(position.x + e, position.z) - terrainHeight(position.x - e, position.z)) / (2.0 * e);
    let slopeZ = (terrainHeight(position.x, position.z + e) - terrainHeight(position.x, position.z - e)) / (2.0 * e);
    let normal = normalize(vec3f(-slopeX, 1.0, -slopeZ));
    let depth = (terrainY - position.y) * normal.y;
    position += normal * depth;
    // No bounce, and Coulomb friction: the harder the node is pushed out, the more sliding stops.
    let step = position - previousPosition;
    let along = step - normal * dot(step, normal);
    position -= along * min(1.0, U.floorFriction * depth / max(length(along), 1e-12));
    previousPosition = position - (along - along * min(1.0, U.floorFriction * depth / max(length(along), 1e-12)));
  }
  previous[node] = vec4f(previousPosition, 1.0);
  dst[node] = vec4f(position, 1.0);
}

@compute @workgroup_size(64)
fn normals(@builtin(global_invocation_id) id: vec3u) {
  let node = id.x;
  if (node >= U.nodeCount) { return; }
  let coords = nodeCoords(node);
  let dColumn = src[nodeAt(coords + vec2i(1, 0))].xyz - src[nodeAt(coords - vec2i(1, 0))].xyz;
  let dRow = src[nodeAt(coords + vec2i(0, 1))].xyz - src[nodeAt(coords - vec2i(0, 1))].xyz;
  let normal = cross(dRow, dColumn);
  dst[node] = vec4f(normal / max(length(normal), 1e-9), 0.0);
}
