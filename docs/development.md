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
