# Development

```bash
npm install
npm run dev        # http://localhost:5111
npm test           # Vitest
npm run typecheck
npm run build      # type check and output to dist/
npm run preview    # view the build, also on port 5111
```

The tests cover settings, cloth and pin logic. Terms follow the [vocabulary](vocabulary.md). Shaders and rendering are checked in the browser. In development mode the simulation is available as `window.simulation`.

## Folders

```
src/
  main.ts          entry point, wires the parts together
  settings.ts      settings: ranges and defaults
  gpu/             simulation (cloth.wgsl) and its control (simulation.ts)
  sim/             CPU side
    cloth.ts       cloth setup, presets, pins, clamps
    commands.ts    commands to the simulation, snapshot
    grab.ts        grab area and grab target
    pins.ts        saved pins
    terrain.ts     terrain height
  render/
    scene.ts, studio.ts, terrain.ts, pipeline.ts
    prints.ts, defaultPrint.ts     print list and default print
    satin.ts, silk.ts              satin material and silk look
    smoothSurface.ts, clothView.ts render mesh and cloth view
  input/controls.ts   grab, pins, gizmo, camera
  ui/panel.ts         bars and settings panel
tests/             unit tests
prints/            prints for the Print dropdown
docs/              this documentation, incl. vocabulary.md (the naming contract)
```

## Probe and baseline

The probe (`src/gpu/probe.ts`, metrics in `src/sim/metrics.ts`) runs fixed scenarios on the real GPU simulation and measures them. It exists in development mode only. Open the dev server, then in the browser console:

```js
await probe.run()                                                  // all scenarios, 32 to 512
await probe.run({ resolutions: [64, 128], scenarios: ['pile-up'] })
probe.table()                                                      // Markdown table of the last run
```

While it runs, the render loop does not advance the simulation; afterwards the user's cloth and pins are restored (nothing is saved). All scenarios use default settings without wind. Steps are exact (240 Hz), so runs are repeatable, except where noted below.

| scenario | what happens |
| --- | --- |
| free-fall | drop preset, no terrain relief, 1.2 s |
| four-pin-hang | 4 pins, 3 s |
| one-pin-hang | 1 pin in the middle, 3 s |
| pile-up | drop preset onto the terrain, 4 s |
| fast-grab | one pin, after 1.5 s the corner is dragged on a circle (about 2.4 m/s) for 1 s |

Columns: strain is the lengthening of row and column edges (`max` over the run and at the end, `p99` at the end without the few edges around clamps). Overlaps are nodes closer than half the collision distance to a triangle of another part of the cloth. Fall peak is the fastest fall of the mean height. `rms end` is the RMS node speed after the run. `cd` is the collision distance.

### Reference (before the physics fixes, `main` at the Phase 0 commit)

| scenario | res | strain max % | strain end % | strain p99 end % | overlaps max | overlaps end | fall peak m/s | rms end mm/s | center y m | min y m | cd mm | steps/s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| free-fall | 32 | 4.03 | 3.99 | 2.87 | 0 | 0 | 1.99 | 0.0 | -0.108 | -0.108 | 19.2 | 1801 |
| free-fall | 64 | 4.05 | 3.64 | 2.52 | 0 | 0 | 1.15 | 0.1 | -0.113 | -0.113 | 9.6 | 1098 |
| free-fall | 128 | 4.12 | 3.88 | 2.32 | 0 | 0 | 0.59 | 2.7 | -0.115 | -0.115 | 4.9 | 619 |
| free-fall | 256 | 4.62 | 4.21 | 3.21 | 0 | 0 | 0.31 | 311.3 | 0.066 | 0.047 | 2.6 | 397 |
| free-fall | 512 | 4.86 | 4.53 | 3.25 | 0 | 0 | 0.17 | 173.4 | 0.229 | 0.210 | 1.4 | 164 |
| four-pin-hang | 32 | 8.76 | 8.70 | 5.52 | 0 | 0 | 0.15 | 0.0 | 0.583 | 0.583 | 19.2 | 4636 |
| four-pin-hang | 64 | 10.55 | 10.54 | 5.30 | 0 | 0 | 0.17 | 0.0 | 0.581 | 0.581 | 9.6 | 2509 |
| four-pin-hang | 128 | 16.31 | 16.29 | 5.82 | 0 | 0 | 0.18 | 0.0 | 0.581 | 0.581 | 4.9 | 1555 |
| four-pin-hang | 256 | 41.78 | 41.76 | 6.14 | 0 | 0 | 0.18 | 0.0 | 0.581 | 0.581 | 2.6 | 562 |
| four-pin-hang | 512 | 163.68 | 163.68 | 6.28 | 0 | 0 | 0.15 | 0.0 | 0.581 | 0.581 | 1.4 | 143 |
| one-pin-hang | 32 | 42.46 | 42.46 | 6.05 | 0 | 0 | 0.72 | 50.3 | 0.682 | 0.048 | 19.2 | 2900 |
| one-pin-hang | 64 | 42.58 | 42.58 | 5.95 | 0 | 0 | 0.63 | 65.9 | 0.683 | 0.052 | 9.6 | 1769 |
| one-pin-hang | 128 | 57.22 | 42.61 | 5.75 | 2 | 2 | 0.45 | 62.4 | 0.683 | 0.047 | 4.9 | 839 |
| one-pin-hang | 256 | 104.07 | 104.07 | 7.55 | 104 | 104 | 0.28 | 68.8 | 0.683 | 0.047 | 2.6 | 402 |
| one-pin-hang | 512 | 260.51 | 260.51 | 8.26 | 0 | 0 | 0.17 | 121.5 | 0.683 | 0.216 | 1.4 | 147 |
| pile-up | 32 | 4.49 | 4.45 | 3.65 | 0 | 0 | 0.91 | 0.0 | 0.092 | -0.151 | 19.2 | 4380 |
| pile-up | 64 | 13.02 | 4.46 | 3.07 | 0 | 0 | 0.89 | 0.0 | 0.085 | -0.155 | 9.6 | 3515 |
| pile-up | 128 | 15.16 | 4.83 | 2.92 | 0 | 0 | 0.55 | 0.2 | 0.081 | -0.158 | 4.9 | 1706 |
| pile-up | 256 | 12.40 | 4.81 | 2.69 | 0 | 0 | 0.31 | 0.5 | 0.079 | -0.160 | 2.6 | 611 |
| pile-up | 512 | 16.33 | 4.82 | 2.66 | 0 | 0 | 0.17 | 2.5 | 0.077 | -0.162 | 1.4 | 161 |
| fast-grab | 32 | 42.46 | 42.46 | 19.05 | 0 | 0 | 0.72 | 507.4 | 0.682 | 0.083 | 19.2 | 2022 |
| fast-grab | 64 | 60.78 | 47.38 | 13.02 | 15 | 15 | 0.63 | 284.0 | 0.683 | 0.045 | 9.6 | 1471 |
| fast-grab | 128 | 178.12 | 69.44 | 29.24 | 758 | 319 | 0.45 | 115.6 | 0.683 | 0.059 | 4.9 | 745 |
| fast-grab | 256 | 327.20 | 183.42 | 7.78 | 170 | 170 | 0.28 | 101.7 | 0.683 | 0.047 | 2.6 | 385 |
| fast-grab | 512 | 478.97 | 260.51 | 8.14 | 1824 | 1 | 0.17 | 123.8 | 0.683 | 0.216 | 1.4 | 135 |

`steps/s` is GPU work only on one machine and varies by 20 to 50 % between runs, so compare it only roughly. The simulation needs 240 steps/s to run in real time.

### What the baseline shows

- **Fall speed depends on the resolution** (1.99, 1.15, 0.59, 0.31, 0.17 m/s from 32 to 512): the per-step travel cap, as `0.5 * collisionDistance * 240`.
- **The 1 % stretch limit does not hold.** In the four-pin hang 99 % of the edges are below 5.3 to 6.3 % strain; the limit is 1 %.
- **The largest strain grows with the resolution** (8.8 % at 32 to 164 % at 512 with four pins). The edges around the clamps carry it: the clamp's dome (`roundClamp`) drops the boundary by half the clamp radius, which is a few node spacings at high resolutions.
- **Overlaps appear in the one-pin hang and the fast grab** (up to 1824 nodes at 512), none in the other scenarios.
- **Not every scenario repeats exactly.** The four-pin hang and the pile-up reproduced bit for bit in a second run; the one-pin hang and the fast grab did not (the grab reads CPU positions that come from a delayed read-back, and the one-pin hang probably through the order of atomics in the hash grid; the latter is not confirmed). Compare these two only roughly.
