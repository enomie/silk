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
| wave-relax | drop preset without gravity and terrain, 2 s: the start wave relaxes through bending alone, so its height range over time shows how stiff the cloth bends |
| wind | two pins at the top edge, 3 m/s wind, 3 s |
| stack-drop | drop preset folded once over itself, the upper half falls 10 cm onto the lower one, 1.5 s; `crossed` is the share of node pairs that passed through each other |
| fast-grab | one pin, after 1.5 s the corner is dragged on a circle (about 2.4 m/s) for 1 s |

Columns: `height range` is the highest minus the lowest node at the end. Strain is the lengthening of row and column edges (`max` over the run and at the end, `p99` at the end without the few edges around clamps). Overlaps are nodes closer than half the collision distance to a triangle of another part of the cloth. Fall peak is the fastest fall of the mean height. `rms end` is the RMS node speed after the run. `cd` is the collision distance.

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

### After phase 1 (material model)

Same scenarios, branch `phase-1-material`. Changes: no per-edge rest length jitter (start noise instead), stretch, shear and bend averaged per kind of constraint so border nodes are no softer, border nodes lighter (half and quarter cell), `viscosity` split into air damping and internal damping.

| scenario | res | strain max % | strain end % | strain p99 end % | overlaps max | overlaps end | fall peak m/s | rms end mm/s | height range mm |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| free-fall | 32 | 0.70 | 0.00 | 0.00 | 0 | 0 | 1.99 | 0.0 | 0.0 |
| free-fall | 128 | 0.63 | 0.15 | 0.05 | 0 | 0 | 0.59 | 1.8 | 0.0 |
| free-fall | 512 | 0.71 | 0.48 | 0.13 | 0 | 0 | 0.17 | 173.4 | 64.1 |
| four-pin-hang | 32 | 5.65 | 5.61 | 4.26 | 0 | 0 | 0.15 | 0.0 | 131.0 |
| four-pin-hang | 128 | 17.31 | 17.31 | 5.55 | 0 | 0 | 0.18 | 0.0 | 129.4 |
| four-pin-hang | 512 | 264.78 | 264.76 | 5.98 | 0 | 0 | 0.15 | 0.0 | 129.8 |
| one-pin-hang | 32 | 42.58 | 42.58 | 5.83 | 0 | 0 | 0.71 | 50.7 | 635.2 |
| one-pin-hang | 128 | 42.32 | 42.32 | 5.69 | 2 | 2 | 0.45 | 54.1 | 638.3 |
| one-pin-hang | 512 | 261.91 | 261.91 | 7.68 | 0 | 0 | 0.17 | 124.1 | 471.6 |
| pile-up | 32 | 1.52 | 1.37 | 1.33 | 0 | 0 | 0.91 | 1.7 | 258.9 |
| pile-up | 128 | 13.87 | 1.34 | 1.01 | 0 | 0 | 0.55 | 0.1 | 261.1 |
| pile-up | 512 | 14.24 | 1.10 | 0.68 | 0 | 0 | 0.17 | 2.4 | 262.9 |
| fast-grab | 32 | 42.58 | 42.58 | 7.19 | 0 | 0 | 0.71 | 449.9 | 599.5 |
| fast-grab | 128 | 225.88 | 156.69 | 22.01 | 372 | 74 | 0.45 | 120.9 | 633.9 |
| fast-grab | 512 | 340.58 | 261.91 | 7.87 | 1701 | 142 | 0.17 | 125.7 | 471.5 |

Wave relaxation, height range of the start wave in millimeters at 0, 0.5, 1, 1.5 and 2 s (no gravity):

| res | before | after |
| --- | --- | --- |
| 32 | 64.2, 70.5, 76.8, 75.4, 75.1 | 59.1 at 2 s |
| 64 | 64.3, 65.6, 64.6, 64.4, 64.4 | 59.4 at 2 s |
| 128 | 64.3, 64.3, 62.4, 62.1, 62.0 | 61.7 at 2 s |
| 256 | 64.3, 62.9, 62.6, 62.4, 62.2 | 62.0 at 2 s |
| 512 | 64.3, 62.4, 62.7, 62.5, 62.4 | 62.1 at 2 s |

What changed:

- The spread of the wave height over the resolutions at 2 s fell from 21 % (62.0 to 75.1 mm) to 5 % (59.1 to 62.1 mm). The "before" row was measured on `main` with the same probe.
- The strain p99 in free-fall and pile-up fell from 2.3 to 3.6 % to 0 to 1.3 %: most of the old strain was the rest length jitter itself (an edge could be 3 % longer than its neighbor's). The hang scenarios still show 4 to 6 %: the stretch limit is still too weak (phase 4).
- The strain max of the hang and grab scenarios still grows with the resolution (clamp dome, phase 7), and fall speed is unchanged (phase 3).
- The one-pin hang and the fast grab still do not repeat exactly; the pile-up repeats bit for bit with start noise.
- Not covered: this test hardly bends the cloth (the wave loses 3 to 8 % of its height in 2 s), so it shows that the resolution dependence did not get worse, not that bending is now physical.

### After phase 2 (aerodynamics)

Changes: quadratic drag along the normal from the speed relative to the air (implicit), 0.4/s viscous drag, wind as air speed, no global damping and no rest factor, internal damping (default 0.1) as its own pass after the step.

| scenario | res | strain max % | strain p99 end % | overlaps max | fall peak m/s | rms end mm/s | height range mm |
| --- | --- | --- | --- | --- | --- | --- | --- |
| free-fall | 32 | 1.01 | 0.00 | 0 | 0.92 | 0.0 | 0.0 |
| free-fall | 64 | 1.13 | 0.02 | 0 | 0.94 | 1.7 | 0.0 |
| free-fall | 128 | 1.00 | 0.16 | 0 | 0.59 | 8.6 | 0.0 |
| free-fall | 512 | 0.69 | 0.13 | 0 | 0.17 | 173.4 | 64.2 |
| four-pin-hang | 128 | 17.31 | 5.55 | 0 | 0.18 | 0.0 | 129.4 |
| four-pin-hang | 512 | 266.05 | 5.98 | 0 | 0.15 | 0.0 | 129.8 |
| one-pin-hang | 128 | 46.02 | 5.81 | 1 | 0.45 | 60.4 | 617.7 |
| pile-up | 128 | 13.76 | 1.01 | 0 | 0.55 | 0.1 | 260.6 |
| pile-up | 512 | 14.24 | 0.66 | 0 | 0.17 | 3.1 | 262.9 |
| wave-relax | 32 | 0.53 | 0.04 | 0 | 0.00 | 3.2 | 47.5 |
| wave-relax | 64 | 0.28 | 0.05 | 0 | 0.00 | 2.8 | 52.2 |
| wave-relax | 128 | 0.72 | 0.09 | 0 | 0.00 | 2.6 | 59.5 |
| wave-relax | 256 | 0.74 | 0.17 | 0 | 0.00 | 4.5 | 61.6 |
| wave-relax | 512 | 1.00 | 0.26 | 0 | 0.00 | 5.8 | 61.3 |
| wind | 32 | 12.80 | 5.46 | 0 | 0.54 | 277.6 | 727.8 |
| wind | 128 | 27.34 | 7.67 | 0 | 0.42 | 320.8 | 722.4 |
| wind | 512 | 910.87 | 16.80 | 0 | 0.17 | 130.5 | 516.6 |
| fast-grab | 128 | 191.47 | 22.93 | 427 | 0.45 | 97.6 | 629.3 |
| fast-grab | 512 | 361.71 | 7.74 | 1729 | 0.17 | 126.6 | 471.3 |

What changed:

- A flat cloth now falls at 0.92 and 0.94 m/s at 32 and 64 (before 1.99 and 1.15), matching sqrt(g / 12) = 0.9 m/s. From 128 up the travel cap still limits it (0.59, 0.31, 0.17 m/s); that needs phase 3.
- The wave-relax spread grew again (47.5 to 61.6 mm, about 25 %): with the heavy global damping gone, the resolution-dependent bending of the solver shows (phase 5).
- Without the rest factor the cloth crawls a little more at rest (free-fall at 128: 8.6 instead of 1.8 mm/s).
- Wind at 512 has a transient strain spike of 911 % (130 % at the end); not investigated, probably the clamp edges under load.
- Not measured: that a crumpled cloth falls faster than a flat one (there is no crumpled start state), and drag does not know about layers shielding each other.

Fixed along the way: internal damping inside the constraint passes (phase 1) blew the cloth up as soon as it was above 0 in scenarios with pins (strain over 18,000 % in the fast grab). It is now a pass of its own and stays stable up to 1.

## After phase 7: clamps and start state

The clamp keeps the shape the cloth has when the pin is made (the dome, `roundClamp`, is gone), the start wave moves nodes together so that no row or column edge is stretched, and the pin reach uses `MAX_STRETCH` (1.01, before 1.02) like the stretch limit.

Strain max in percent, `main` before and after, same probe:

| scenario | 32 | 64 | 128 | 256 | 512 |
| --- | --- | --- | --- | --- | --- |
| four-pin-hang before | 5.6 | 9.3 | 17.3 | 52.4 | 266 |
| four-pin-hang after | 4.6 | 7.3 | 13.1 | 38.7 | 165 |
| one-pin-hang before | 42.6 | 40.6 | 49.4 | 106 | 262 |
| one-pin-hang after | 14.7 | 40.5 | 35.5 | 112 | 233 |

Most overlapping nodes before → after: one-pin-hang 256 67 → 77, 512 19 → 344; wind 128 1 → 10, 256 17 → 62; fast-grab 128 423 → 230, 256 131 → 235.

- At the moment a pin is made the largest strain is that of the cloth before (0.5 to 1 %, was 262 % inside a clamp at 512). Ten steps later it is up to 23 % at 512 as the weight comes onto the clamp.
- **Correction:** the phase 0 note blamed the dome for the strain with four pins. Corner clamps never had a dome. That strain builds up under load just outside the clamp and needs the solver work of phase 4; so does what remains with one pin.
- Wind at 256 is repeatable: with a reach of 1.02 it has 2 overlapping nodes, with 1.01 it has 62.
- One-pin-hang and fast-grab differ from run to run; no cause for the higher one-pin overlap count at 512 was found.

## After phase 4 (part): reach from the clamp rim, stretch limit at the end, Coulomb friction

- **Rim reach limit:** `finalize` also limits how far a node gets from the rim of each clamp (`U.clampRadius`), not only from the pin node. This is the largest single gain.
- **Stretch limit** passes are split: half before the contacts, half after `finalize`.
- **Friction** is Coulomb: cloth on itself with `clothFriction` as the coefficient, cloth on terrain with 0.5. The terrain pushes along its normal, without bounce; the world edge ends the speed towards it.

Strain max in percent, phase 7 → now:

| scenario | 32 | 64 | 128 | 256 | 512 |
| --- | --- | --- | --- | --- | --- |
| four-pin-hang | 4.6 → 3.6 | 7.3 → 5.2 | 13 → 7.5 | 39 → 11 | 165 → 16 |
| one-pin-hang | 15 → 7.6 | 40 → 9.6 | 35 → 13 | 112 → 18 | 233 → 17 |
| wind | 11 → 5.8 | 16 → 9.2 | 44 → 14 | 73 → 18 | 495 → 37 |
| fast-grab, during the run | 48 → 14 | 56 → 46 | 158 → 189 | 227 → 725 | 448 → 1450 |
| fast-grab, at the end | 16 → 9.2 | 52 → 9.5 | 51 → 16 | 143 → 19 | 251 → 17 |

Not met and worse:

- The target of 1.2 % with four pins is far off (3.6 to 16 %).
- **Fast grab spikes higher** while the node is pulled (up to 1450 % at 512). With the limit entirely before the contacts it was 447 %, but hangs stayed at 30 to 50 %; with it entirely at the end the spike reached 20000 %. The cause of the spike is not known.
- **Pile-up keeps more stretch at rest:** p99 at 512 rose from 0.66 to 4.9 %. Friction on the terrain holds the stretched edges. In return the pile comes to rest (RMS speed 0.2 mm/s, before 3.1).
- Most overlapping nodes, phase 7 → now: one-pin-hang 256 77 → 103, wind 256 62 → 70, fast-grab 256 235 → 342.

Tried and not adopted: a Gauss-Seidel stretch limit in four colours. At 2 sweeps (same cost) it was worse than Jacobi below 512; with the rim limit in place it made no measurable difference.

Not done from the plan: diagonal limit, triangle against terrain, tether and floor inside the solver iterations.

## Grab speed limit

The strain spike of the fast grab came from the travel cap: the grab moved its nodes up to about 10 mm per step, while every other node moves at most half the collision distance (1.3 mm at 256) by itself, so the cloth behind was torn long. With the cap switched off the peak at 256 fell from 1000 to 265 %. The cap stays (it prevents tunneling, phase 3); instead the grab point follows the pointer at `GRAB_SPEED` = 2 times the cap speed (about 1.2 m/s at 128, 0.6 at 256, 0.34 at 512).

Fast-grab, before → after:

| | 32 | 64 | 128 | 256 | 512 |
| --- | --- | --- | --- | --- | --- |
| strain max % | 14 → 16 | 46 → 47 | 189 → 79 | 725 → 31 | 1450 → 27 |
| most overlapping nodes | 1 → 0 | 46 → 35 | 103 → 49 | 342 → 49 | 1211 → 0 |

The price: the cloth trails a fast pointer, more at higher resolutions. Since the grab is released after one second, the slower grab also no longer draws the full circle of the scenario, so part of the gain is a gentler motion.
### Phase 3 experiments: the travel cap (not adopted)

The per-step travel cap (`0.5 * collisionDistance`) is what makes the fall speed depend on the resolution, and also what keeps layers from tunneling. Variants measured on the shader of `main` (overlaps as max/end, stack-drop and fast-grab):

| variant | free-fall 128 / 256 m/s | stack-drop 128 | stack-drop 256 | fast-grab 128 | fast-grab 256 |
| --- | --- | --- | --- | --- | --- |
| `main`: cap 0.5 cd for all | 0.59 / 0.31 | 0/0 | 5/2 | 427/162 | 145/145 |
| no cap | 1.00 / 1.03 | 3/3 | 57/42 | 346/346 | 3238/3238 |
| 0.5 cd only for nodes with contacts | 1.00 / 1.03 | 11/11 | 19/15 | 228/54 | 1971/798 |
| the same, 2 cd without contacts | 1.00 / 1.03 | 11/11 | 17/15 | 210/42 | 1199/415 |
| the same, search radius 3 cd, search every 2nd step | 1.00 / 1.03 | 0/0 | 3/1 | 965/553 | 6291/5891 |

The fourth variant gave an equal fall speed from 64 to 256 (0.69 m/s at 512), but over all scenarios it was clearly worse than `main`: at 256, overlaps in the wind scenario went from 23 to 496 and in the one-pin hang from 54 to 661. So none is adopted. Speed can only be freed once a fast node cannot jump through a triangle: swept vertex-triangle and edge-edge tests.

### Phase 3 experiments: swept tests (not adopted)

Overlaps max/end; `main` is the phase 2 shader. One-pin hang, wind and fast grab do not repeat exactly, so small differences are noise.

| variant | stack-drop 256 | one-pin 256 | wind 256 | fast-grab 256 |
| --- | --- | --- | --- | --- |
| `main` (cap, search every 4th step) | 5/2 | 54/54 | 23/23 | 145/145 |
| swept vertex-triangle, cap | 2/1 | 41/41 | 27/27 | 152/152 |
| swept vertex-triangle, no cap | 27/20 | 4469/1896 | 1047/610 | 4168/3651 |
| the same, search every step (3x slower) | 82/71 | 2411/969 | 545/97 | 3023/1692 |
| swept vertex-triangle and edge-edge, cap | 1716/1716 | 11173/11173 | 248/248 | 10103/10103 |

- The swept vertex-triangle test is about neutral with the cap and does not make it safe to remove the cap.
- A node can only be tested against the triangles the contact search kept (within 2 cd of where it was, at most 16). Searching more often helps but is not enough: the search, not the narrow test, is what limits fast motion.
- The edge-edge attempt (each node's four edges against the edges of its contact triangles, pushing only the node) made penetration far worse. The cause was not tracked down; a symmetric, per edge pair formulation is probably needed.

Removing the cap therefore needs a new contact search (sorted grid without slot limit, swept bounds, more contacts), not only new narrow tests.

## Phase 3: contact grid sorted by bucket

The contact grid no longer has fixed slots per bucket (`SLOTS` = 128, further quads were silently dropped). It counts the quads per bucket, gives each bucket that much room (`allocate`) and fills it (`scatter`). It needs about 2 MB instead of 67 MB at 512.

Most overlapping nodes, before → after, same probe:

| scenario | 64 | 128 | 256 | 512 |
| --- | --- | --- | --- | --- |
| one-pin-hang | 0 → 0 | 0 → 0 | 96 → 8 | 0 → 0 |
| fast-grab | 32 → 26 | 60 → 57 | 66 → 12 | 0 → 0 |
| wind | 0 → 0 | 2 → 4 | 53 → 60 | 0 → 0 |
| stack-drop | 0 → 0 | 0 → 0 | 3 → 2 | 48 → 90 |

Steps per second show no change beyond their usual spread.

Travel cap on the new grid, still not relaxable:

- Cap doubled (one collision distance per step): falling gets faster (512: 0.17 → 0.35 m/s), but overlaps reach thousands and the stack passes through itself (38 % at 512).
- Cap doubled, contact search every step, 32 contacts: still 1800 to 2600 overlaps at 512, and 3 to 4 times slower.

So dropped entries caused part of the overlaps, but removing the cap still needs contacts that are tested along the path of a step, with a search that covers that path.

## Phase 3: swept tests on the sorted grid

**Adopted:** a swept node-triangle test in `collide`. A node that crossed the plane of a remembered triangle during the step, inside the triangle, is pushed back however deep it went. With the travel cap as it is, most overlapping nodes (before → after):

| scenario | 128 | 256 | 512 |
| --- | --- | --- | --- |
| one-pin-hang | 0 → 0 | 8 → 13 | 0 → 0 |
| fast-grab | 57 → 30 | 12 → 1 | 0 → 0 |
| wind | 4 → 3 | 60 → 63 | 0 → 0 |
| stack-drop | 0 → 0 | 2 → 4 | 90 → 70 |

**Travel cap doubled** (one collision distance per step): the swept test helps a lot (stack-drop 512: 3069 overlaps and 38 % crossed → 764 and 0.6 %), but that is still far above the 70 with the cap as it is. The cap stays.

**Edge-edge test, not adopted:** closest points between the node's mesh edges and the triangle edges, both edges moving half, with a sweep by comparing the offset before and after the step. Unlike the first attempt it works, but with the normal cap it is mixed (128 and 256: wind 63 → 29 and stack 4 → 0, but one-pin 13 → 52 and fast-grab 1 → 105), and with the doubled cap the stack passes through itself (up to 32 %).
