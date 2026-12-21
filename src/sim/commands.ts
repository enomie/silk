import type { PinTarget } from './cloth';

/** Pin changes that the controls send to the simulation. */
export type Command =
  | { type: 'addPin'; node: number }
  | { type: 'removePin'; node: number }
  | { type: 'move'; targets: PinTarget[] }
  | { type: 'rotate'; nodes: number[]; quaternion: number[] }
  | { type: 'releaseAll' };

/** CPU copy of the cloth for pins, hit tests and gizmo. */
export interface Snapshot {
  resolution: number;
  positions: Float32Array;
  pinNodes: number[];
}
