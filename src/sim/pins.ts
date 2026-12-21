import type { Cloth } from './cloth';
import type { Command } from './commands';

/** A pin independent of the resolution: place (u, v) on the cloth and position in space. */
export interface SavedPin {
  u: number;
  v: number;
  x: number;
  y: number;
  z: number;
}

export function savePins({ resolution, positions, clamps }: Cloth): SavedPin[] {
  return [...clamps.keys()].map((node) => ({
    u: (node % resolution) / (resolution - 1),
    v: Math.floor(node / resolution) / (resolution - 1),
    x: positions[node * 3]!,
    y: positions[node * 3 + 1]!,
    z: positions[node * 3 + 2]!,
  }));
}

/** Commands that put the pins back on a freshly built cloth of the given resolution. */
export function restorePins(resolution: number, savedPins: readonly SavedPin[]): Command[] {
  const targets = savedPins.map(({ u, v, x, y, z }) => ({
    node: Math.round(v * (resolution - 1)) * resolution + Math.round(u * (resolution - 1)),
    x,
    y,
    z,
  }));
  // All pins move in one step, so that none of them holds another one back.
  return [
    ...targets.map(({ node }): Command => ({ type: 'addPin', node })),
    { type: 'move', targets },
  ];
}
