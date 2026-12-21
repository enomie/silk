import { describe, expect, it } from 'vitest';
import { createSettings, SETTINGS } from '../src/settings';

describe('createSettings', () => {
  it('returns the defaults, all settings within their ranges', () => {
    const settings = createSettings();
    for (const [name, range] of Object.entries(SETTINGS)) {
      const value = settings[name as keyof typeof SETTINGS];
      expect(value).toBe(range.default);
      expect(value).toBeGreaterThanOrEqual(range.min);
      expect(value).toBeLessThanOrEqual(range.max);
    }
  });
});
