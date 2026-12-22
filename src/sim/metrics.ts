/** Measurements on a cloth snapshot (xyz per node), used by the probe in gpu/probe.ts. */

export interface Strain {
  /** Largest relative lengthening of a row or column edge; 0.01 is 1 %. */
  max: number;
  /** Mean signed strain over all row and column edges. */
  mean: number;
  /** 99th percentile: the strain that 99 % of the edges stay below, which leaves out the few edges around clamps. */
  p99: number;
}

export function edgeStrain(positions: Float32Array, resolution: number, spacing: number): Strain {
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  const all = new Float32Array(2 * resolution * (resolution - 1));
  const edge = (a: number, b: number) => {
    const strain =
      Math.hypot(
        positions[a * 3]! - positions[b * 3]!,
        positions[a * 3 + 1]! - positions[b * 3 + 1]!,
        positions[a * 3 + 2]! - positions[b * 3 + 2]!,
      ) /
        spacing -
      1;
    if (strain > max) max = strain;
    sum += strain;
    all[count++] = strain;
  };
  for (let row = 0; row < resolution; row++) {
    for (let column = 0; column < resolution; column++) {
      const node = row * resolution + column;
      if (column + 1 < resolution) edge(node, node + 1);
      if (row + 1 < resolution) edge(node, node + resolution);
    }
  }
  all.sort();
  return { max, mean: sum / count, p99: all[Math.min(count - 1, Math.floor(count * 0.99))]! };
}

export function meanY(positions: Float32Array): number {
  let sum = 0;
  for (let i = 1; i < positions.length; i += 3) sum += positions[i]!;
  return sum / (positions.length / 3);
}

/** Root mean square speed of all nodes between two snapshots `seconds` apart, in m/s. */
export function rmsSpeed(before: Float32Array, after: Float32Array, seconds: number): number {
  let sum = 0;
  for (let i = 0; i < before.length; i++) sum += (after[i]! - before[i]!) ** 2;
  return Math.sqrt(sum / (before.length / 3)) / seconds;
}

/** Closest point of the triangle abc to p (Ericson, Real-Time Collision Detection), like closestPoint in cloth.wgsl. */
export function closestPointOnTriangle(p: readonly number[], a: readonly number[], b: readonly number[], c: readonly number[]): number[] {
  const sub = (u: readonly number[], v: readonly number[]) => [u[0]! - v[0]!, u[1]! - v[1]!, u[2]! - v[2]!];
  const dot = (u: readonly number[], v: readonly number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
  const combine = (wa: number, wb: number, wc: number) => [0, 1, 2].map((n) => wa * a[n]! + wb * b[n]! + wc * c[n]!);
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return combine(1, 0, 0);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return combine(0, 1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return combine(1 - v, v, 0);
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return combine(0, 0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return combine(1 - w, 0, w);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return combine(0, 1 - w, w);
  }
  const total = 1 / (va + vb + vc);
  return combine(1 - (vb + vc) * total, vb * total, vc * total);
}

/**
 * Number of nodes closer than `distance` to a triangle of the cloth that is not
 * close to them in the flat cloth (`near` nodes around the triangle's quad are
 * skipped, like the contact search in cloth.wgsl). A node this close to another
 * layer has been pressed into it or has passed through it.
 */
export function overlapCount(positions: Float32Array, resolution: number, spacing: number, distance: number, near: number): number {
  const count = resolution * resolution;
  const cell = Math.max(4 * spacing, 2 * distance);
  const key = (x: number, y: number, z: number) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) | 0;
  const cellOf = (value: number) => Math.floor(value / cell);

  const grid = new Map<number, number[]>();
  for (let node = 0; node < count; node++) {
    const k = key(cellOf(positions[node * 3]!), cellOf(positions[node * 3 + 1]!), cellOf(positions[node * 3 + 2]!));
    const bucket = grid.get(k);
    if (bucket) bucket.push(node);
    else grid.set(k, [node]);
  }

  const flagged = new Uint8Array(count);
  const point = (node: number) => [positions[node * 3]!, positions[node * 3 + 1]!, positions[node * 3 + 2]!];
  const test = (a: number, b: number, c: number, quadRow: number, quadColumn: number) => {
    const [pa, pb, pc] = [point(a), point(b), point(c)] as [number[], number[], number[]];
    const low = [0, 1, 2].map((n) => Math.min(pa[n]!, pb[n]!, pc[n]!) - distance);
    const high = [0, 1, 2].map((n) => Math.max(pa[n]!, pb[n]!, pc[n]!) + distance);
    // A cloth that blew up has huge triangles; walking their cells would hang the page.
    if (high.some((v, n) => !(v - low[n]! < 8 * cell))) return;
    for (let x = cellOf(low[0]!); x <= cellOf(high[0]!); x++) {
      for (let y = cellOf(low[1]!); y <= cellOf(high[1]!); y++) {
        for (let z = cellOf(low[2]!); z <= cellOf(high[2]!); z++) {
          for (const node of grid.get(key(x, y, z)) ?? []) {
            if (flagged[node]) continue;
            const row = Math.floor(node / resolution);
            const column = node % resolution;
            if (column >= quadColumn - near && column <= quadColumn + 1 + near && row >= quadRow - near && row <= quadRow + 1 + near) continue;
            const p = point(node);
            const q = closestPointOnTriangle(p, pa, pb, pc);
            if (Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!) < distance) flagged[node] = 1;
          }
        }
      }
    }
  };

  for (let row = 0; row < resolution - 1; row++) {
    for (let column = 0; column < resolution - 1; column++) {
      const node = row * resolution + column;
      test(node, node + resolution, node + 1, row, column);
      test(node + 1, node + resolution, node + resolution + 1, row, column);
    }
  }
  return flagged.reduce((sum, flag) => sum + flag, 0);
}

/** Radius of the fold of the stack-drop start shape, meters. */
const FOLD_RADIUS = 0.05;

/**
 * Folds a flat cloth once over itself: the left half lies at height `base`, the right half
 * two fold radii above it, joined by a half circle. No edge changes its length.
 */
export function foldOver(positions: Float32Array, resolution: number, spacing: number, base: number): Float32Array {
  const result = positions.slice();
  const half = (Math.PI * FOLD_RADIUS) / 2;
  for (let node = 0; node < resolution * resolution; node++) {
    const s = ((node % resolution) - (resolution - 1) / 2) * spacing;
    let x: number;
    let y: number;
    if (s <= -half) [x, y] = [s + half, 0];
    else if (s >= half) [x, y] = [half - s, 2 * FOLD_RADIUS];
    else {
      const angle = s / FOLD_RADIUS + Math.PI / 2;
      [x, y] = [FOLD_RADIUS * Math.sin(angle), FOLD_RADIUS * (1 - Math.cos(angle))];
    }
    result[node * 3] = x;
    result[node * 3 + 1] = base + y;
  }
  return result;
}

/**
 * Share of the node pairs of a `foldOver` cloth whose upper node has ended up below the
 * lower one: the layers have passed through each other. Only pairs that are still above
 * one another count.
 */
export function crossedShare(positions: Float32Array, resolution: number, spacing: number): number {
  const half = (Math.PI * FOLD_RADIUS) / 2;
  let pairs = 0;
  let crossed = 0;
  for (let row = 0; row < resolution; row++) {
    for (let column = 0; column < resolution; column++) {
      const s = (column - (resolution - 1) / 2) * spacing;
      if (s > -half - 2 * spacing) continue;
      const lower = (row * resolution + column) * 3;
      const upper = (row * resolution + resolution - 1 - column) * 3;
      const apart = Math.hypot(positions[upper]! - positions[lower]!, positions[upper + 2]! - positions[lower + 2]!);
      if (apart > 3 * spacing) continue;
      pairs++;
      if (positions[upper + 1]! < positions[lower + 1]!) crossed++;
    }
  }
  return pairs ? crossed / pairs : 0;
}
