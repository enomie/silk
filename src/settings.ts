export interface Range {
  readonly min: number;
  readonly max: number;
  readonly default: number;
}

/** Range and default of every setting, in UI units (see docs/usage.md). */
export const SETTINGS = {
  /** Cloth thickness, millimeters. */
  thicknessMm: { min: 0.3, max: 10, default: 0.3 },
  /** Width of the border in color mode, millimeters. */
  borderMm: { min: 0, max: 100, default: 3 },
  /** Radius of the grab area, centimeters. */
  grabRadiusCm: { min: 1, max: 30, default: 8 },
  /** Share of the grab radius that fades out softly, percent. */
  grabSoftnessPercent: { min: 0, max: 100, default: 100 },
  /** Nodes per side. */
  resolution: { min: 32, max: 512, default: 128 },
  /** Extra collision distance on top of the thickness, percent of the spacing. */
  clearancePercent: { min: 15, max: 95, default: 65 },
  gravity: { min: 0, max: 20, default: 9.8 },
  /** Speed of the air, m/s. */
  wind: { min: 0, max: 8, default: 0 },
  /** Friction coefficient of the cloth on itself (Coulomb): sliding force per force pressing the layers together. */
  clothFriction: { min: 0.1, max: 5, default: 0.5 },
  /** Strength of the air drag, 1 = silk in still air; 0 = vacuum apart from a little viscosity. */
  airDrag: { min: 0, max: 3, default: 1 },
  /** Share of the speed differences between neighboring nodes that fades per step. */
  internalDamping: { min: 0, max: 1, default: 0.1 },
  sheen: { min: 0.2, max: 2.5, default: 1.35 },
  /** Strength of the highlight along the warp. */
  warpGloss: { min: 0, max: 0.95, default: 0.75 },
  /** Strength of the highlight along the weft. */
  weftGloss: { min: 0, max: 1.5, default: 0.6 },
  /** Random start height of every node, plus or minus percent of the spacing: breaks up regular wrinkles. */
  noisePercent: { min: 0, max: 5, default: 3 },
  /** Strength of streaks and slubs in the silk. */
  irregularity: { min: 0, max: 2, default: 0.8 },
  /** Height scale of the terrain. */
  terrainRelief: { min: 0, max: 2, default: 1 },
} as const satisfies Record<string, Range>;

export type SettingName = keyof typeof SETTINGS;
export type Settings = Record<SettingName, number>;

export function createSettings(): Settings {
  const entries = Object.entries(SETTINGS).map(([name, range]) => [name, range.default]);
  return Object.fromEntries(entries) as Settings;
}
