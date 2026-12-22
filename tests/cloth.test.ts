import { describe, expect, it } from 'vitest';
import { addPin, CLOTH_SIZE, createCloth, MAX_STRETCH, limitGrab, movePins, rotatePins, type Cloth } from '../src/sim/cloth';
import { edgeStrain } from '../src/sim/metrics';

const point = (cloth: Cloth, node: number) => [...cloth.positions.subarray(node * 3, node * 3 + 3)];

describe('movePins', () => {
  it('moves all pins together', () => {
    const cloth = createCloth(8, 'two-pins');
    const targets = [0, 7].map((node) => {
      const [x, y, z] = point(cloth, node);
      return { node, x: x! + 1, y: y!, z: z! };
    });
    movePins(cloth, targets);
    expect(point(cloth, 7)[0]).toBeCloseTo(targets[1]!.x, 5);
  });

  it('does not pull a single pin farther than the cloth reaches', () => {
    const cloth = createCloth(8, 'two-pins');
    movePins(cloth, [{ node: 7, x: 50, y: 3, z: 0 }]);
    const [a, b] = [point(cloth, 0), point(cloth, 7)];
    expect(Math.hypot(...a.map((v, n) => v - b[n]!))).toBeLessThanOrEqual(CLOTH_SIZE * MAX_STRETCH + 1e-4);
  });
});

describe('clamps', () => {
  it('has 4, 3, 2, 1 or no pins depending on the preset', () => {
    const presets = ['four-pins', 'three-pins', 'two-pins', 'one-pin', 'drop'] as const;
    expect(presets.map((p) => createCloth(17, p).clamps.size)).toEqual([4, 3, 2, 1, 0]);
  });

  it('holds a round patch of nodes', () => {
    const cloth = createCloth(64, 'one-pin');
    const [pinNode, members] = [...cloth.clamps][0]!;
    const radius = 1.5 * cloth.spacing;
    for (const node of members) {
      const d = point(cloth, node).map((v, n) => v - point(cloth, pinNode)[n]!);
      expect(Math.hypot(...d)).toBeLessThanOrEqual(radius);
    }
    expect(members.length).toBe(9);
  });

  it('moves no node when a pin is added', () => {
    const cloth = createCloth(64, 'drop', 0.03);
    const before = cloth.positions.slice();
    addPin(cloth, 20 * 64 + 30);
    expect(cloth.positions).toEqual(before);
  });

  it('rotates only its own clamp while the pin stays put', () => {
    const cloth = createCloth(64, 'two-pins');
    const before = cloth.positions.slice();
    // 90 degrees around the vertical axis.
    rotatePins(cloth, [0], [0, Math.SQRT1_2, 0, Math.SQRT1_2]);
    expect(point(cloth, 0)).toEqual([...before.subarray(0, 3)]);
    expect(point(cloth, 1)[2]! - before[2]!).toBeCloseTo(-(before[3]! - before[0]!), 4);
    expect(point(cloth, 63)).toEqual([...before.subarray(63 * 3, 64 * 3)]);
  });
});

describe('limitGrab', () => {
  const cloth = createCloth(17, 'four-pins');
  const middle = 8 * 17 + 8;
  const members = [{ node: middle, offset: [0, 0, 0] }];
  const tethers = [0, 16, 16 * 17, 17 * 17 - 1];

  it('leaves a reachable target unchanged', () => {
    const target = point(cloth, middle);
    expect(limitGrab(cloth, target, members, tethers)).toEqual(target);
  });

  it('keeps a target far up and to the side within reach of all tethers', () => {
    const result = limitGrab(cloth, [2, 3, 0], members, tethers);
    const reach = (CLOTH_SIZE / 2) * Math.SQRT2 * MAX_STRETCH;
    for (const tether of tethers) {
      const d = point(cloth, tether).map((v, n) => v - result[n]!);
      expect(Math.hypot(...d)).toBeLessThan(reach * 1.05);
    }
  });
});

describe('start noise', () => {
  const heights = (noise: number) => {
    const cloth = createCloth(16, 'drop', noise);
    return Array.from({ length: 256 }, (_, node) => cloth.positions[node * 3 + 1]!);
  };

  it('changes nothing without noise and is the same every time', () => {
    expect(heights(0)).toEqual(heights(0));
    expect(heights(0.03)).toEqual(heights(0.03));
    expect(heights(0.03)).not.toEqual(heights(0));
  });

  it('stays within the given fraction of the spacing', () => {
    const spacing = CLOTH_SIZE / 15;
    const [plain, noisy] = [heights(0), heights(0.03)];
    const deviations = noisy.map((h, node) => Math.abs(h - plain[node]!));
    expect(Math.max(...deviations)).toBeLessThanOrEqual(0.03 * spacing + 1e-6);
    expect(Math.max(...deviations)).toBeGreaterThan(0.01 * spacing);
  });
});

describe('start wave', () => {
  it('stretches no row or column edge', () => {
    for (const resolution of [32, 128, 512]) {
      const cloth = createCloth(resolution, 'four-pins');
      expect(edgeStrain(cloth.positions, resolution, cloth.spacing).max).toBeLessThan(1e-3);
    }
  });
});
