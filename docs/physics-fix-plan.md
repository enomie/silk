# Physics fix plan

Source: code review of `src/gpu/cloth.wgsl`, `src/gpu/simulation.ts`, `src/sim/cloth.ts` (numbers in brackets refer to the review list). Goal: the simulation behaves the same at every resolution, uses physical units, and does not rely on tuned hacks. Terms follow the [vocabulary](vocabulary.md).

Nothing below is implemented yet. Each phase ends with a measurable acceptance check, and phases are ordered so that later ones build on earlier ones.

## Phase 0 - Baseline and test harness

Without numbers every later change is guesswork.

- Add a headless-capable probe (extend `tests/`, plus a debug hook in `simulation.ts`) that records per run: fall speed over time, max edge strain, penetration count (node closer than 0.5 · collision distance on the wrong side), kinetic energy at rest, steps/second.
- Fixed scenarios: free fall of the flat cloth (drop preset), four-pin hang, one-pin hang, pile-up on terrain, fast grab. Run each at 32, 64, 128, 256, 512.
- Store the results as the reference table in `docs/development.md`.

**Done when:** one command prints the table and it is reproducible run to run (jitter is index-hashed, so it must be).

## Phase 1 - Units and material model [7, 9, 11, 12, 13]

Make parameters physical and resolution independent.

- Replace unitless stiffness by compliance in XPBD form (`alpha / dt^2`), with real inputs: areal density (kg/m^2, about 0.06 for habotai silk), stretch modulus, shear modulus, bending rigidity.
- Bending as a dihedral-angle constraint over each pair of adjacent triangles instead of the distance-2 constraint; it is isotropic, ignores in-plane compression and has a rigidity that scales per area, so it no longer changes with resolution. Remove the `i >= 8` terms from `solve` and `coarse`.
- Split the "viscosity" slider into independent controls: air damping, internal (structural) damping, and nothing that touches stiffness. Keep the old slider as a preset that sets all three, so saved settings still load.
- Divide by the number of contributing constraints (or use per-constraint Gauss-Seidel colouring) so that border and corner nodes are no softer than inner ones; use per-node mass from the Voronoi area (edge nodes carry half or a quarter).
- Jitter: replace per-edge random rest lengths (non-integrable, permanent residual stress) by a smooth low-frequency perturbation of the initial state or a tiny random initial displacement. Only symmetry breaking is needed.

**Done when:** hang test shows the same sag and the same fold wavelength at 128 and 512 within 10 %.

## Phase 2 - Aerodynamics [3, 4]

- Per-triangle drag from the relative velocity to the air: `F = 0.5 * rho * Cd * A * |n . v_rel| * (n . v_rel) * n` plus a small tangential term; apply to the three nodes. Delete the global `exp(-(0.4+4v)*dt)` damping and the 0.9 "thread friction" rest factor in `integrate`.
- Wind as an air velocity field (uniform plus the existing gust), not as an acceleration. Sign-independent in the normal (`|n . v_rel|`), so both sides behave the same.

**Done when:** a crumpled cloth falls faster than a flat one; a flat cloth reaches a terminal velocity of roughly 0.5 to 1.5 m/s, independent of resolution.

## Phase 3 - Contact and collision rework [1, 2, 5, 6, 14, 15, 16, 17, 18]

The biggest block; it removes the "tunneling cap" and the jitter source.

- Thickness: collision distance becomes `thickness` (plus a small fixed margin), no longer `+65 % of spacing`. Remove `clearancePercent` or redefine it as a pure margin in millimetres. Document the new minimum fold radius.
- Remove the per-step travel cap (`0.5 * collisionDistance`). Replace it with substepping on demand: if the largest displacement in a step exceeds the cap, run extra substeps (bounded), and add continuous (swept) vertex-triangle tests for the remaining fast cases.
- Contact search: refresh the list every step for fast nodes, or enlarge the search radius by `|v_rel| * steps_between_searches`; keep the 4-step schedule only for slow nodes.
- Add edge-edge contacts (closest points between edges of different layers).
- Apply corrections symmetrically: distribute the push to the triangle nodes by barycentric weights (momentum conserving), instead of moving only the point and letting the opposite layer repeat the same correction.
- Orientation: keep a per-contact persistent side flag, set on first contact and only flipped by a swept test, instead of recomputing it from `previous`. Use the same flag for edge and vertex contacts. Remove the `height > -2 * cd` window (deep penetrations get resolved, not ignored).
- `near` exclusion: use geodesic distance on the grid (and a bend-angle test) so tight folds of one fold collide with themselves.
- Partial quads at the border when `(res - 1) % stride != 0`: build the quad grid from the end as well, or choose a stride that divides `res - 1`.
- Hash grid: sort quads by bucket (counting sort) instead of dropping on overflow of `SLOTS`; this removes the non-determinism and the silent misses.

**Done when:** penetration count stays 0 in the pile-up and fast-grab scenarios at all resolutions; fall speed no longer depends on resolution (Phase 0 table).

## Phase 4 - Solver order and velocity [5, 6, 12]

- Order per substep: predict, solve (stretch, shear, bend), contacts, tethers/pins/terrain as part of one constraint loop, then derive velocity once from the final positions. Tether and floor are projected inside the same iterations, not after collision.
- Final pass after the loop: only the hard stretch limit and the collision margin, in that order, then velocity update. Corrections of the final pass are excluded from velocity (or clamped), so they no longer inject energy.
- Contact velocity handling after the position solve: restitution 0, Coulomb friction (`mu * normal impulse`) for cloth-cloth and cloth-terrain, replacing the viscous averaging in `collide` and the `mix(previous, position, floorFriction)` trick.
- Stretch limit: use Gauss-Seidel colouring (4 colours on the row/column edges) instead of Jacobi with `share = 0.5`; this removes the over-correction at corners and makes 1 % a real guarantee. Add a diagonal limit to bound area growth.
- Terrain: project along the terrain normal (use the gradient of `terrainHeight`), test triangles as well as nodes, and zero the normal velocity at the world clamp.

**Done when:** max edge strain below 1.2 % in the four-pin hang at all resolutions; kinetic energy at rest decays to the floating point floor without the CREEP gate.

## Phase 5 - Multi-resolution [10]

- Coarse levels get stretch (tension only) and shear constraints only; no bending at any level. Check that a hanging cloth at 512 is as taut as at 128 without extra bending.
- If the cost of the finest-level iterations allows, replace the fixed iteration counts by a residual-based early exit.

**Done when:** fold wavelength and sag identical across resolutions (see Phase 1 check).

## Phase 6 - CPU/GPU consistency and timing [21, 22, 23]

- Pins and clamps: keep the authoritative state on the GPU. `addPin` / `rotatePins` / `movePins` send commands (target position or transform) to a small compute pass; the CPU reads back only for display (hit tests, gizmo) and treats it as stale.
- Interpolate pin and grab targets linearly across the substeps of a frame, and give pinned nodes the velocity of the target so a released pin keeps its momentum.
- Time: when the GPU cannot keep up, reduce the resolution or the substep count adaptively and show a "running slow" indicator instead of silently dropping time. Keep `time` for gusts in simulation seconds.
- Grab: run the pull inside the constraint loop with the same displacement cap as everything else, remove the double application (`integrate` and `finalize`).

**Done when:** adding, rotating and moving pins at 60 fps shows no teleport (max node displacement per step stays below the cap in the Phase 0 probe).

## Phase 7 - Initial state and clamps [24, 25]

- Initial wave: an isometric one (displace along the normal and adjust the in-plane coordinates so edge lengths stay equal), or only a vertical offset with zero amplitude at the start and a short ramp after releasing.
- `roundClamp`: either build the clamp as a rigid disc with a short smooth transition whose rest lengths are set from the actual 3D distances at creation (zero prestress), or drop the dome and clamp only the existing grid nodes. Rest lengths of edges around a clamp are set from the shape at creation time.
- Use one tolerance everywhere (`MAX_STRETCH`) instead of 1.01 / 1.02 in different places.

**Done when:** no strain spike at pin creation (probe: max edge strain in the first 10 steps after `addPin`).

## Phase 8 - Settings, docs, migration

- Update `SETTINGS` and `docs/usage.md` (units, new sliders, removed ones). Provide a migration for stored settings (old viscosity, clearance, jitter).
- Rewrite `docs/technology.md` (limits section shrinks: edge-edge, travel cap, slot overflow no longer apply) and add `docs/vocabulary.md` entries for the new terms.
- Update `tests/` for every phase's acceptance check.

## Order and risk

1. Phase 0 first; no other work starts without the baseline.
2. Phases 1 and 2 are independent of the contact code and can go in parallel.
3. Phase 3 and 4 touch the same shader functions (`integrate`, `collide`, `finalize`) and must be done by one person in sequence, 3 before 4.
4. Phase 5 needs Phase 1 (bending constraint) done.
5. Phases 6 and 7 are mostly CPU side and can run in parallel with 3 and 4 once Phase 0 exists.

Highest risk: Phase 3 (performance of swept tests and edge-edge at 512, budget about 2x the current compute time) and the visual change when bending and damping become physical (the cloth will look floppier; tune presets so the default still looks good).

Rule for every phase: one commit per phase on its own branch, merged into `main` only when the Phase 0 table shows no regression in the unrelated scenarios.
