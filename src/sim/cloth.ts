/** A 90 cm square cloth. One scene unit is one meter. */
export const CLOTH_SIZE = 0.9;
/** Scale of the scene and terrain; their dimensions were designed for a 4.2 m cloth. */
export const WORLD_SCALE = CLOTH_SIZE / 4.2;

/** Radius of the patch of nodes held by a clamp, meters. */
const CLAMP_RADIUS = 0.012;
/**
 * Longest an edge or a pin's reach may get, relative to its length in the flat cloth: silk
 * cannot be pulled apart. The shader gets the same value.
 */
export const MAX_STRETCH = 1.01;

export type Preset = 'four-pins' | 'three-pins' | 'two-pins' | 'one-pin' | 'drop';

export interface Cloth {
  readonly resolution: number;
  /** Distance between neighboring nodes in the flat cloth, meters. */
  readonly spacing: number;
  /** xyz per node, row by row. */
  readonly positions: Float32Array;
  /** 1 on the nodes that carry a pin. */
  readonly pinFlags: Uint8Array;
  /** Per pin node the nodes its clamp holds, including the pin node itself. */
  readonly clamps: Map<number, number[]>;
}

/** Deterministic pseudo random number in [0, 1) for a node. */
function hash01(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 747796405) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * One direction of the start wave, which makes folds form right away. The nodes move closer
 * together along the ground by as much as they rise or fall, so every edge keeps its length.
 * `height` takes the place on the cloth from 0 to 1.
 */
function waveAxis(resolution: number, spacing: number, height: (t: number) => number) {
  const up = Array.from({ length: resolution }, (_, n) => height(n / (resolution - 1)));
  const along = [0];
  for (let n = 1; n < resolution; n++) along.push(along[n - 1]! + Math.sqrt(spacing ** 2 - (up[n]! - up[n - 1]!) ** 2));
  const half = along[resolution - 1]! / 2;
  return { up, along: along.map((value) => value - half) };
}

/**
 * `noise` is the random start height of every node, plus or minus this fraction of the
 * spacing. The edges keep their even rest length; the noise only breaks the symmetry of the mesh.
 */
export function createCloth(resolution: number, preset: Preset, noise = 0): Cloth {
  const count = resolution * resolution;
  const spacing = CLOTH_SIZE / (resolution - 1);
  const positions = new Float32Array(count * 3);
  const startY = (preset === 'drop' ? 2.1 : 3.25) * WORLD_SCALE;

  const xs = waveAxis(resolution, spacing, (u) => WORLD_SCALE * 0.09 * Math.sin(u * Math.PI * 2));
  const zs = waveAxis(resolution, spacing, (v) => WORLD_SCALE * 0.06 * Math.cos(v * Math.PI * 2));
  for (let row = 0; row < resolution; row++) {
    for (let column = 0; column < resolution; column++) {
      const i = (row * resolution + column) * 3;
      positions[i] = xs.along[column]!;
      positions[i + 1] = startY + xs.up[column]! + zs.up[row]!;
      positions[i + 1] += noise * spacing * (2 * hash01(row * resolution + column) - 1);
      positions[i + 2] = zs.along[row]!;
    }
  }

  const cloth: Cloth = {
    resolution,
    spacing,
    positions,
    pinFlags: new Uint8Array(count),
    clamps: new Map(),
  };

  const last = resolution - 1;
  const cornerNodes = [0, last, last * resolution, count - 1];
  const middle = Math.floor(resolution / 2) * resolution + Math.floor(resolution / 2);
  const pinNodes = {
    'four-pins': cornerNodes,
    'three-pins': cornerNodes.slice(0, 3),
    'two-pins': cornerNodes.slice(0, 2),
    'one-pin': [middle],
    drop: [],
  }[preset];
  for (const node of pinNodes) addPin(cloth, node);
  return cloth;
}

/** Even at a low resolution the clamp holds the neighbors, otherwise nothing could rotate. */
export const clampRadiusInNodes = (spacing: number) => Math.max(CLAMP_RADIUS / spacing, 1.5);

/** Pins a node. Its clamp holds the surrounding nodes in their current shape and moves none of them. */
export function addPin(cloth: Cloth, node: number): void {
  const { resolution, spacing, clamps } = cloth;
  cloth.pinFlags[node] = 1;
  if (clamps.has(node)) return;
  const taken = new Set([...clamps.values()].flat());
  // The pin node always belongs to its own clamp.
  for (const [pinNode, members] of clamps) clamps.set(pinNode, members.filter((member) => member !== node));
  const radius = clampRadiusInNodes(spacing);
  const reach = Math.floor(radius);
  const pinRow = Math.floor(node / resolution);
  const pinColumn = node % resolution;
  const members: number[] = [];
  for (let row = Math.max(0, pinRow - reach); row <= Math.min(resolution - 1, pinRow + reach); row++) {
    for (
      let column = Math.max(0, pinColumn - reach);
      column <= Math.min(resolution - 1, pinColumn + reach);
      column++
    ) {
      const member = row * resolution + column;
      if (Math.hypot(row - pinRow, column - pinColumn) <= radius && (member === node || !taken.has(member))) {
        members.push(member);
      }
    }
  }
  clamps.set(node, members);
}

/** Removes the pin from a node, together with its clamp. */
export function removePin(cloth: Cloth, node: number): void {
  cloth.pinFlags[node] = 0;
  cloth.clamps.delete(node);
}

export function releaseAllPins(cloth: Cloth): void {
  cloth.pinFlags.fill(0);
  cloth.clamps.clear();
}

/** Rotates clamps around their own pin node; `quaternion` is [x, y, z, w]. */
export function rotatePins(cloth: Cloth, nodes: readonly number[], quaternion: readonly number[]): void {
  const { positions, clamps } = cloth;
  const [qx, qy, qz, qw] = quaternion as [number, number, number, number];
  for (const pinNode of nodes) {
    const [cx, cy, cz] = positions.subarray(pinNode * 3, pinNode * 3 + 3) as unknown as [number, number, number];
    for (const node of clamps.get(pinNode) ?? []) {
      const x = positions[node * 3]! - cx;
      const y = positions[node * 3 + 1]! - cy;
      const z = positions[node * 3 + 2]! - cz;
      const tx = 2 * (qy * z - qz * y);
      const ty = 2 * (qz * x - qx * z);
      const tz = 2 * (qx * y - qy * x);
      positions[node * 3] = cx + x + qw * tx + qy * tz - qz * ty;
      positions[node * 3 + 1] = cy + y + qw * ty + qz * tx - qx * tz;
      positions[node * 3 + 2] = cz + z + qw * tz + qx * ty - qy * tx;
    }
  }
}

export interface PinTarget {
  node: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Moves pins. Silk barely stretches: a moved pin cannot get farther from the
 * stationary pins than in the flat cloth.
 */
export function movePins(cloth: Cloth, targets: readonly PinTarget[]): void {
  const { resolution, spacing, positions, pinFlags } = cloth;
  const moving = new Set(targets.map((target) => target.node));
  const stationary: number[] = [];
  pinFlags.forEach((flag, node) => flag && !moving.has(node) && stationary.push(node));

  for (const { node, x, y, z } of targets) {
    if (!pinFlags[node]) continue;
    const p = [x, y, z];
    for (const other of stationary) {
      const max =
        Math.hypot(
          Math.floor(node / resolution) - Math.floor(other / resolution),
          (node % resolution) - (other % resolution),
        ) *
        spacing *
        MAX_STRETCH;
      const d = p.map((v, n) => v - positions[other * 3 + n]!);
      const dist = Math.hypot(...d);
      if (dist > max) d.forEach((v, n) => (p[n] = positions[other * 3 + n]! + (v * max) / dist));
    }
    // The clamp moves as a whole.
    const shift = p.map((v, n) => v - positions[node * 3 + n]!);
    for (const member of cloth.clamps.get(node) ?? []) shift.forEach((v, n) => (positions[member * 3 + n]! += v));
  }
}

/**
 * Limits where the grab area can be pulled: no grabbed node may get
 * farther from a tether than in the flat cloth.
 * `members` are the nodes of the grab area with their offset from the target.
 */
export function limitGrab(
  cloth: Cloth,
  target: readonly number[],
  members: readonly { node: number; offset: readonly number[] }[],
  tethers: readonly number[],
): number[] {
  const { resolution, spacing, positions } = cloth;
  const result = [...target];
  // A sample is enough and keeps the computation small even at 512².
  const stride = Math.max(1, Math.ceil(members.length / 200));
  for (let iteration = 0; iteration < 8; iteration++) {
    for (let m = 0; m < members.length; m += stride) {
      const { node, offset } = members[m]!;
      for (const tether of tethers) {
        const max =
          Math.hypot(
            Math.floor(node / resolution) - Math.floor(tether / resolution),
            (node % resolution) - (tether % resolution),
          ) *
          spacing *
          MAX_STRETCH;
        const d = result.map((v, n) => v + offset[n]! - positions[tether * 3 + n]!);
        const dist = Math.hypot(...d);
        if (dist > max) d.forEach((v, n) => (result[n]! -= v * (1 - max / dist)));
      }
    }
  }
  return result;
}
