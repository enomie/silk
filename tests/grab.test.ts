import { describe, expect, it } from 'vitest';
import { approach } from '../src/sim/grab';

describe('approach', () => {
  it('reaches a near target', () => {
    expect(approach([0, 0, 0], [0.1, 0, 0], 0.2)).toEqual([0.1, 0, 0]);
  });

  it('goes only the given distance towards a far one', () => {
    const [x, y, z] = approach([1, 0, 0], [1, 3, 4], 1);
    expect([x, y, z].map((v) => +v!.toFixed(6))).toEqual([1, 0.6, 0.8]);
  });
});
