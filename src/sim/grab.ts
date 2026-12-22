/** Where the grabbed node should go. */
export interface GrabTarget {
  node: number;
  x: number;
  y: number;
  z: number;
}

/** The point on the way from `from` to `to` that is at most `maxDistance` away from `from`. */
export function approach(from: readonly number[], to: readonly number[], maxDistance: number): number[] {
  const distance = Math.hypot(...to.map((value, axis) => value - from[axis]!));
  const share = distance > maxDistance ? maxDistance / distance : 1;
  return from.map((value, axis) => value + (to[axis]! - value) * share);
}
