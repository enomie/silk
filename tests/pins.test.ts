import { describe, expect, it } from 'vitest';
import { addPin, createCloth, movePins } from '../src/sim/cloth';
import { restorePins, savePins } from '../src/sim/pins';

describe('saved pins', () => {
  it('come back at the same place, also at another resolution', () => {
    const before = createCloth(64, 'two-pins');
    movePins(before, [{ node: 0, x: -0.2, y: 0.4, z: 0.1 }]);
    const savedPins = savePins(before);

    const after = createCloth(96, 'drop');
    for (const command of restorePins(96, savedPins)) {
      if (command.type === 'addPin') addPin(after, command.node);
      else if (command.type === 'move') movePins(after, command.targets);
    }
    savePins(after).forEach((pin, n) => {
      for (const key of ['u', 'v', 'x', 'y', 'z'] as const) expect(pin[key]).toBeCloseTo(savedPins[n]![key], 1);
    });
  });
});
