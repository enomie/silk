import { describe, expect, it } from 'vitest';
import { createCloth } from '../src/sim/cloth';
import { closestPointOnTriangle, crossedShare, edgeStrain, foldOver, meanY, overlapCount, rmsSpeed } from '../src/sim/metrics';

/** A flat cloth without the start wave. */
function flat(resolution: number) {
  const cloth = createCloth(resolution, 'drop');
  for (let node = 0; node < resolution * resolution; node++) {
    const [column, row] = [node % resolution, Math.floor(node / resolution)];
    cloth.positions.set([column * cloth.spacing - 0.45, 1, row * cloth.spacing - 0.45], node * 3);
  }
  return cloth;
}

describe('edgeStrain', () => {
  it('is zero for a flat cloth', () => {
    const cloth = flat(16);
    const { max, mean } = edgeStrain(cloth.positions, 16, cloth.spacing);
    expect(max).toBeCloseTo(0, 5);
    expect(mean).toBeCloseTo(0, 5);
  });

  it('reports a stretched cloth', () => {
    const cloth = flat(16);
    for (let node = 0; node < 256; node++) cloth.positions[node * 3] = cloth.positions[node * 3]! * 1.05;
    expect(edgeStrain(cloth.positions, 16, cloth.spacing).max).toBeCloseTo(0.05, 4);
  });
});

describe('rmsSpeed and meanY', () => {
  it('measures a uniform fall', () => {
    const before = flat(8).positions;
    const after = before.slice();
    for (let i = 1; i < after.length; i += 3) after[i] = after[i]! - 0.01;
    expect(rmsSpeed(before, after, 0.1)).toBeCloseTo(0.1, 5);
    expect(meanY(before) - meanY(after)).toBeCloseTo(0.01, 5);
  });
});

describe('closestPointOnTriangle', () => {
  const [a, b, c] = [[0, 0, 0], [1, 0, 0], [0, 0, 1]] as const;
  it('projects onto the face, an edge and a vertex', () => {
    expect(closestPointOnTriangle([0.25, 1, 0.25], a, b, c)).toEqual([0.25, 0, 0.25]);
    expect(closestPointOnTriangle([0.5, 1, -1], a, b, c)).toEqual([0.5, 0, 0]);
    expect(closestPointOnTriangle([-1, 1, -1], a, b, c)).toEqual([0, 0, 0]);
  });
});

describe('overlapCount', () => {
  const spacing = 0.9 / 31;

  it('finds no overlap in a flat cloth', () => {
    const cloth = flat(32);
    expect(overlapCount(cloth.positions, 32, cloth.spacing, 0.5 * spacing, 3)).toBe(0);
  });

  it('finds a fold that presses two layers into each other', () => {
    const cloth = flat(32);
    // Folds the right half back over the left half, 0.1 spacing above it.
    for (let row = 0; row < 32; row++) {
      for (let column = 16; column < 32; column++) {
        const node = row * 32 + column;
        const x = cloth.positions[node * 3]!;
        cloth.positions[node * 3] = -x;
        cloth.positions[node * 3 + 1] = 1 + 0.1 * spacing;
      }
    }
    expect(overlapCount(cloth.positions, 32, cloth.spacing, 0.5 * spacing, 3)).toBeGreaterThan(100);
  });

  it('ignores layers that keep their distance', () => {
    const cloth = flat(32);
    for (let row = 0; row < 32; row++) {
      for (let column = 16; column < 32; column++) {
        const node = row * 32 + column;
        cloth.positions[node * 3] = -cloth.positions[node * 3]!;
        cloth.positions[node * 3 + 1] = 1 + 2 * spacing;
      }
    }
    expect(overlapCount(cloth.positions, 32, cloth.spacing, 0.5 * spacing, 3)).toBe(0);
  });
});

describe('foldOver and crossedShare', () => {
  it('folds without stretching and sees no crossing', () => {
    const cloth = flat(32);
    const folded = foldOver(cloth.positions, 32, cloth.spacing, 0);
    expect(edgeStrain(folded, 32, cloth.spacing).max).toBeLessThan(0.02);
    expect(crossedShare(folded, 32, cloth.spacing)).toBe(0);
  });

  it('sees layers that changed places', () => {
    const cloth = flat(32);
    const folded = foldOver(cloth.positions, 32, cloth.spacing, 0);
    for (let i = 1; i < folded.length; i += 3) folded[i] = -folded[i]!;
    expect(crossedShare(folded, 32, cloth.spacing)).toBe(1);
  });
});
