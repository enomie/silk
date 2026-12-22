# Technology

Terms follow the [vocabulary](vocabulary.md).

- **TypeScript**, **Vite**, **three.js** with `WebGPURenderer`, UI in plain HTML and CSS
- A browser without WebGPU only shows a notice.
- Scale: one scene unit is one meter (`CLOTH_SIZE`, `WORLD_SCALE` in `src/sim/cloth.ts`).

## Simulation

A custom cloth simulation in WebGPU compute shaders with a fixed time step. Coarse levels keep high resolutions as taut as low ones.

**Self-collision:** nodes against triangles. The neighbor search over a hash grid of quads runs less often than the steps and remembers a few contacts (nearby triangles) per node; the distance is enforced every step. A node's previous position decides its orientation (which side of a triangle it stays on).

**Division of work:** the CPU manages pins and clamps. It reads positions back only for hit tests, gizmo and grab limits (the snapshot). That copy is a few frames old, so a newly pinned clamp is held by the GPU where it is until its position has been read back.

## Rendering

The render mesh is finer than the simulation mesh: the vertex shader lays a smooth surface (cubic B-spline) along the nodes, with a target number of vertices per side (see `smoothSurface.ts`; at high resolutions the simulation mesh itself). While frozen the render mesh is rebuilt much finer (the bake, `setBaked` in `clothView.ts`). It evens out jagged folds; the hem and corners stay exact, elsewhere it rounds slightly past the nodes. Collision still uses the flat triangles, so in tight contact the curved surface can poke through slightly.

Drawn straight from the GPU buffers: top and bottom side with the anisotropic satin material (warp and weft gloss, sheen, streaks, hem; no regular thread pattern), the narrow side wall matte so that it does not flash white.

## Limits

- Collision does not test edge against edge. In tight folds, on impact or during fast grabbing the cloth can briefly pass through itself.
- At tight folds, mostly where layers touch, the simulation can turn jagged. The smooth surface softens this but does not remove it.
- So that no node skips a layer, a node's travel per step is limited to half the collision distance. This also slows down free fall.
- If the cloth is much thicker than the spacing, only every n-th node (collision stride) takes part in the collision mesh.
