import type { Preset } from '../sim/cloth';
import type { GrabTarget } from '../sim/grab';
import { crossedShare, edgeStrain, foldOver, meanY, overlapCount, rmsSpeed } from '../sim/metrics';
import { createSettings, type Settings } from '../settings';
import type { Simulation } from './simulation';

/** Seconds per simulation step, like STEP_SECONDS in simulation.ts. */
const STEP_SECONDS = 1 / 240;

export const RESOLUTIONS = [32, 64, 128, 256, 512];

interface GrabPlan {
  node: number;
  /** The grab starts and ends at these times, seconds from the start of the run. */
  from: number;
  until: number;
  /** Target at `seconds` into the grab, relative to where the node was when it was grabbed. */
  offset: (seconds: number) => [number, number, number];
}

interface Scenario {
  name: string;
  preset: Preset;
  settings: Partial<Settings>;
  seconds: number;
  /** Seconds between measurements; must divide the grab start. */
  sample: number;
  /** Count overlaps (slow at high resolutions). */
  overlaps: boolean;
  grab?: GrabPlan;
  /** Starts folded once over itself at this height, so that the upper half lands on the lower one. */
  foldAt?: number;
}

const circle = (seconds: number): [number, number, number] => {
  const angle = 2 * Math.PI * 1.5 * seconds;
  return [0.25 * Math.sin(angle), 0.15 * Math.sin(angle), 0.25 * (1 - Math.cos(angle))];
};

/** All scenarios run with default settings (no wind) apart from the ones named here. */
export const SCENARIOS: Scenario[] = [
  { name: 'free-fall', preset: 'drop', settings: { terrainRelief: 0 }, seconds: 1.2, sample: 0.1, overlaps: false },
  { name: 'four-pin-hang', preset: 'four-pins', settings: {}, seconds: 3, sample: 0.5, overlaps: true },
  { name: 'one-pin-hang', preset: 'one-pin', settings: {}, seconds: 3, sample: 0.5, overlaps: true },
  { name: 'pile-up', preset: 'drop', settings: {}, seconds: 4, sample: 0.5, overlaps: true },
  // No gravity: the start wave relaxes through bending alone, so its height over time shows the bending stiffness.
  { name: 'wave-relax', preset: 'drop', settings: { gravity: 0, terrainRelief: 0 }, seconds: 2, sample: 0.5, overlaps: false },
  // Cloth hanging from its top edge corners in a strong wind.
  { name: 'wind', preset: 'two-pins', settings: { wind: 3 }, seconds: 3, sample: 0.5, overlaps: true },
  // The upper half falls 10 cm onto the lower one: does it stay on top?
  { name: 'stack-drop', preset: 'drop', settings: { terrainRelief: 0 }, seconds: 1.5, sample: 0.5, overlaps: true, foldAt: -0.06 },
  {
    name: 'fast-grab',
    preset: 'one-pin',
    settings: {},
    seconds: 3,
    sample: 0.5,
    overlaps: true,
    grab: { node: 0, from: 1.5, until: 2.5, offset: circle },
  },
];

export interface ProbeRow {
  scenario: string;
  resolution: number;
  /** Largest row or column edge strain seen; and at the end the largest and the 99th percentile (without the clamps' few edges). */
  strainMax: number;
  strainEnd: number;
  strainP99End: number;
  /** Nodes pressed into another layer (closer than half the collision distance), most seen and at the end. */
  overlapsMax: number;
  overlapsEnd: number;
  /** Fastest fall of the mean height, m/s (positive is down). */
  fallPeak: number;
  /** RMS node speed at the end, m/s. */
  rmsEnd: number;
  /** Height of the middle node and the lowest node at the end, m. */
  centerY: number;
  minY: number;
  /** Highest minus lowest node at the end, m; for wave-relax also after every sample. */
  heightRange: number;
  heightRangeSeries: number[];
  /** Share of the fold's node pairs that passed through each other (stack-drop only). */
  crossed?: number;
  /** Collision distance used, m. */
  collisionDistance: number;
  /** Simulation steps per second of wall time (GPU work only). */
  stepsPerSecond: number;
}

/** Everything the probe needs from the app; it must not touch the user's saved pins or settings. */
export interface ProbeHost {
  simulation: Simulation;
  /** Builds a cloth of this size and preset and shows it, without saving anything. */
  build(resolution: number, preset: Preset, noise: number): void;
  /** Brings back the cloth the user had. */
  restore(): void;
}

export function createProbe(host: ProbeHost) {
  const { simulation } = host;
  const state = { rows: [] as ProbeRow[], status: 'idle', running: false };

  async function runScenario(scenario: Scenario, resolution: number, extra: Partial<Settings>): Promise<ProbeRow> {
    const settings: Settings = { ...createSettings(), ...scenario.settings, ...extra, resolution };
    host.build(resolution, scenario.preset, settings.noisePercent / 100);
    simulation.resetClock();
    const { cloth } = simulation;
    const thickness = settings.thicknessMm / 1000;
    const collisionDistance = thickness + cloth.spacing * (settings.clearancePercent / 100);
    const near = Math.ceil(collisionDistance / cloth.spacing) + 1;
    const center = Math.floor(resolution / 2) * resolution + Math.floor(resolution / 2);

    let positions = await simulation.readPositions();
    if (scenario.foldAt !== undefined) {
      positions = foldOver(positions, resolution, cloth.spacing, scenario.foldAt);
      await simulation.writePositions(positions);
    }
    let strainMax = -Infinity;
    let overlapsMax = 0;
    let fallPeak = 0;
    let wall = 0;
    let steps = 0;
    let grabOrigin: number[] | undefined;
    const measure = async () => {
      positions = await simulation.readPositions();
      strainMax = Math.max(strainMax, edgeStrain(positions, resolution, cloth.spacing).max);
    };

    const intervals = Math.round(scenario.seconds / scenario.sample);
    const stepsPerInterval = Math.round(scenario.sample / STEP_SECONDS);
    let heightBefore = meanY(positions);
    const heightRangeSeries: number[] = [];
    const range = (data: Float32Array) => {
      let low = Infinity;
      let high = -Infinity;
      for (let i = 1; i < data.length; i += 3) {
        low = Math.min(low, data[i]!);
        high = Math.max(high, data[i]!);
      }
      return high - low;
    };
    heightRangeSeries.push(range(positions));
    for (let interval = 0; interval < intervals; interval++) {
      const start = interval * scenario.sample;
      const { grab } = scenario;
      if (grab && !grabOrigin && start >= grab.from - 1e-9) {
        grabOrigin = [...positions.subarray(grab.node * 3, grab.node * 3 + 3)];
      }
      const target = grab
        ? (step: number): GrabTarget | undefined => {
            const seconds = start + step * STEP_SECONDS;
            if (!grabOrigin || seconds < grab.from - 1e-9 || seconds >= grab.until - 1e-9) return undefined;
            const [dx, dy, dz] = grab.offset(seconds - grab.from);
            return { node: grab.node, x: grabOrigin[0]! + dx, y: grabOrigin[1]! + dy, z: grabOrigin[2]! + dz };
          }
        : undefined;
      const begin = performance.now();
      await simulation.runSteps(stepsPerInterval, settings, target, grab ? 4 : 8);
      wall += performance.now() - begin;
      steps += stepsPerInterval;
      await measure();
      const height = meanY(positions);
      fallPeak = Math.max(fallPeak, (heightBefore - height) / scenario.sample);
      heightBefore = height;
      heightRangeSeries.push(range(positions));
      if (scenario.overlaps && (interval % 2 === 1 || interval === intervals - 1)) {
        overlapsMax = Math.max(overlapsMax, overlapCount(positions, resolution, cloth.spacing, 0.5 * collisionDistance, near));
      }
    }

    const endStrain = edgeStrain(positions, resolution, cloth.spacing);
    const overlapsEnd = scenario.overlaps ? overlapCount(positions, resolution, cloth.spacing, 0.5 * collisionDistance, near) : 0;
    overlapsMax = Math.max(overlapsMax, overlapsEnd);
    const before = positions;
    await simulation.runSteps(1, settings);
    const after = await simulation.readPositions();
    let minY = Infinity;
    for (let i = 1; i < after.length; i += 3) minY = Math.min(minY, after[i]!);
    return {
      scenario: scenario.name,
      resolution,
      strainMax,
      strainEnd: endStrain.max,
      strainP99End: endStrain.p99,
      overlapsMax,
      overlapsEnd,
      fallPeak,
      rmsEnd: rmsSpeed(before, after, STEP_SECONDS),
      centerY: after[center * 3 + 1]!,
      minY,
      heightRange: range(after),
      heightRangeSeries,
      ...(scenario.foldAt !== undefined && { crossed: crossedShare(after, resolution, cloth.spacing) }),
      collisionDistance,
      stepsPerSecond: steps / (wall / 1000),
    };
  }

  return {
    state,
    /** Runs the scenarios (all by default) at the resolutions (all by default); results land in `state.rows`. `settings` overrides settings in every scenario. */
    async run(options: { resolutions?: number[]; scenarios?: string[]; settings?: Partial<Settings> } = {}): Promise<ProbeRow[]> {
      if (state.running) throw new Error('The probe is already running.');
      state.running = true;
      state.rows = [];
      simulation.exclusive = true;
      try {
        for (const scenario of SCENARIOS) {
          if (options.scenarios && !options.scenarios.includes(scenario.name)) continue;
          for (const resolution of options.resolutions ?? RESOLUTIONS) {
            state.status = `${scenario.name} at ${resolution}`;
            state.rows.push(await runScenario(scenario, resolution, options.settings ?? {}));
          }
        }
        state.status = 'done';
      } catch (error) {
        state.status = `failed: ${String(error)}`;
        throw error;
      } finally {
        simulation.exclusive = false;
        state.running = false;
        host.restore();
      }
      return state.rows;
    },
    /** The rows as a Markdown table, for docs/development.md. */
    table(rows: readonly ProbeRow[] = state.rows): string {
      const mm = (meters: number) => (meters * 1000).toFixed(1);
      const header = '| scenario | res | strain max % | strain end % | strain p99 end % | overlaps max | overlaps end | fall peak m/s | rms end mm/s | center y m | min y m | height range mm | cd mm | steps/s | crossed % |';
      const lines = rows.map(
        (row) =>
          `| ${row.scenario} | ${row.resolution} | ${(row.strainMax * 100).toFixed(2)} | ${(row.strainEnd * 100).toFixed(2)} | ${(row.strainP99End * 100).toFixed(2)} | ${row.overlapsMax} | ${row.overlapsEnd} | ${row.fallPeak.toFixed(2)} | ${mm(row.rmsEnd)} | ${row.centerY.toFixed(3)} | ${row.minY.toFixed(3)} | ${mm(row.heightRange)} | ${mm(row.collisionDistance)} | ${row.stepsPerSecond.toFixed(0)} | ${row.crossed === undefined ? '' : (row.crossed * 100).toFixed(1)} |`,
      );
      return [header, `|${' --- |'.repeat(15)}`, ...lines].join('\n');
    },
  };
}
