import { WORLD_SCALE } from './cloth';

/** Terrain height in meters at (x, z); relief 0 is flat. */
export function terrainHeight(x: number, z: number, relief: number): number {
  x /= WORLD_SCALE;
  z /= WORLD_SCALE;
  const hill1 = 0.42 * Math.sin(x * 0.65 + 0.4) * Math.cos(z * 0.62 - 0.3);
  const hill2 = 0.22 * Math.cos(x * 1.35 - z * 1.15);
  const dome = 0.55 * Math.exp(-(x * x + z * z) * 0.14);
  return WORLD_SCALE * (-0.55 + relief * (hill1 + hill2 + dome));
}
