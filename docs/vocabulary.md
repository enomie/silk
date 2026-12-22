# Vocabulary

One word per thing. Code, comments, UI labels and docs all use the terms below, so a search for a term finds every place that deals with it. When a new concept appears, add it here first.

Language: American English everywhere (`color`, `center`, `meter`, `gray`).

## Naming rules

1. **One term per concept.** If a term in the glossary exists, use it. Do not use the "avoid" words for that concept.
2. **No single letters for concepts.** `node`, `row`, `column`, `resolution`, `positions` instead of `k`, `r`, `c`, `res`, `pos`. Single letters are fine only for math (`x`, `y`, `z`, `t`, `u`, `v`, barycentric `a`, `b`, `c` of a triangle).
3. **Units.** Inside the code every length is in meters and every time in seconds. A value in any other unit carries a suffix: `Mm`, `Cm`, `Percent`, `Hz`. All settings are stored in UI units and therefore carry their suffix (`thicknessMm`). Convert at the boundary (`writeUniforms`, `setThickness`, ...), never deeper.
4. **Verb first for functions and actions:** `addPin`, `removePin`, `selectPreset`, `setFrozen`. Getters and fields are nouns. Booleans read as a question: `pinMarkersVisible`, `exporting`, `frozen`.
5. **Set vs. change:** `setX(value)` assigns. `changeSetting(name)` reports that a setting was changed.
6. **Same name across layers.** The same concept has the same name in TypeScript, WGSL, CSS, HTML `data-*` ids, the UI label and the docs (modulo casing: `pinMarkers`, `pin-markers`, "Pin markers").
7. **Index names say what they index:** `node` (index of a node), `pin` is a node that carries a pin, `triangleId`, `vertex` (render mesh only), `bucket` (hash grid).
8. **Comments use the glossary terms too.** Comments explain why, not what; keep them short.

## Glossary

### Cloth model (CPU and GPU)

| Term | Meaning | Avoid |
| --- | --- | --- |
| **cloth** | The simulated silk scarf as an object: a square of `resolution × resolution` nodes. | scarf (only in the product title), fabric, silk (for the object) |
| **silk** | The look and material of the cloth: gloss, sheen, streaks, print. | |
| **node** | One simulated point of the cloth. Identified by its `node` index. | point, particle, vertex, `k`, `index` |
| **resolution** | Number of nodes per side. UI label "Resolution". | res, mesh (as a number), size |
| **spacing** | Distance between neighboring nodes in the flat cloth, meters. | |
| **row**, **column** | Grid coordinates of a node. `node = row * resolution + column`. Columns run along +x, rows along +z. | `r`, `c`, x/y (for grid coordinates) |
| **positions** | `Float32Array`, xyz per node, in `node` order. | pos |
| **simulation mesh** | The grid of nodes, as triangles for collision and hit tests. | coarse mesh |
| **quad** | Four neighboring nodes (two triangles). | cell (reserved for the hash grid) |
| **level** | A coarse solver pass that connects nodes `STRIDE` apart (`coarse` pass). | |
| **ping-pong buffers** | Position buffers **A** and **B**, alternately source and destination of a pass. A holds the result after each step. | |
| **previous** | Positions of the previous step (Verlet). | prev, before |
| **normals** | Per-node surface normals, computed after the last step. | |
| **snapshot** | CPU copy of the cloth (`resolution`, `positions`, `pinNodes`) for pins, hit tests and gizmo. | frame (Frame) |
| **step** | One fixed simulation step. | tick, frame |
| **frame** | One displayed animation frame (`requestAnimationFrame`) only. | |

### Pins and grabbing

| Term | Meaning | Avoid |
| --- | --- | --- |
| **pin** | A node held at a place in space. Created by clicking the cloth. | anchor (except in `tether`), nail |
| **pin flags** | `Uint8Array`, 1 per node that carries a pin (`pinFlags`). | pinned (array) |
| **pin nodes** | List of the node indices that carry a pin (`pinNodes`). | pinned (list), pins (list) |
| **clamp** | The patch of nodes a pin holds, including the pin node. `cloth.clamps`: pin node → clamp nodes. | held patch |
| **holding** | Clamp nodes pinned a moment ago (`holding`): the GPU keeps them where they are (`w` = 2) until the CPU has their position. | |
| **clamped** | Flag array for every node in any clamp (`clamped`); the CPU owns these nodes. | held |
| **pin targets** | GPU buffer (`pinTargets`): per node the target position (xyz) and mode (w): 1 = pinned, negative = grabbed with weight `-w`. | pins (buffer) |
| **tether** | A pin that limits how far a node may stray: no node may be farther from a tether than in the flat cloth. At most `MAX_TETHERS`. | anchor, stationary pin (use only in prose) |
| **reach** | The limit that tethers impose. | |
| **add pin / remove pin / release all pins** | The three ways pins change. | set pin, unpin, drop pins, `unpinAll` |
| **move / rotate** | The two ways pins are transformed (gizmo modes). | translate (only inside three.js calls), turn |
| **pin marker** | The small sphere drawn at a pin. UI: "Show pin markers". | pin sphere, pin visual, eye |
| **selected pins** | Pins currently selected for the gizmo. | selection (as a noun for pins) |
| **gizmo** | The three.js transform handle shown on selected pins. | |
| **grab** | Dragging the cloth surface with the pointer. A **grab target** (`GrabTarget`: `node`, `x`, `y`, `z`) is where the grabbed node should go; the **grab point** (`grabPoint`) is where the grab pulls to now and follows the target at a limited speed (`GRAB_SPEED`). | drag (for this), `Drag` |
| **grab area** | The round area of nodes around the grabbed node that is pulled along, with a soft fade-out (`grabRadiusCm`, `grabSoftnessPercent`). | grabbed (as noun), patch |
| **grab members** | The nodes of the grab area with their weight and offset from the target. | |
| **preset** | One of the starting setups: `four-pins`, `three-pins`, `two-pins`, `one-pin`, `drop` (no pins). | scene (for presets), drape, corners |
| **saved pin** | A pin independent of the resolution: place `(u, v)` on the cloth and position in space. | |

### Collision

| Term | Meaning | Avoid |
| --- | --- | --- |
| **collision distance** | Minimal distance between nodes and triangles of other layers: `thickness + clearance`. | distance, margin |
| **clearance** | Extra distance on top of the thickness, in percent of `spacing` (`clearancePercent`). UI: "Clearance". | safety |
| **collision stride** | Only every n-th node takes part in the collision mesh when the cloth is thick (`collisionStride`). | sample |
| **hash grid** | Spatial hash of quads used to find nearby triangles. | grid (alone) |
| **cell** | One cell of the hash grid; **bucket** is its hashed index; the grid is sorted by bucket (passes `insert`, `allocate`, `scatter`). | |
| **contact** | A remembered nearby triangle of another layer, per node (`CONTACTS` per node). | hit |
| **triangle** | A triangle of the collision mesh. Never "face". | face |
| **orientation** | Which side of a triangle a node stays on, from its previous position. | side (here) |
| **cloth friction** | Friction of the cloth on itself (`clothFriction`). UI: "Friction". | grip |
| **floor friction** | Friction of the cloth on the terrain (`floorFriction`). | friction (alone) |

### Settings and state

| Term | Meaning | Avoid |
| --- | --- | --- |
| **setting** | A value the user can change (slider, select). `SETTINGS` holds range and default, `Settings` the current values. | param, state |
| **range** | `min`, `max`, `default` of a setting. | |
| **uniforms** | The GPU uniform buffer / WGSL `Uniforms` struct, written from `Settings` each step. | params |
| **saved colors** | Sky and terrain color kept in `localStorage`. | |

### Rendering and look

| Term | Meaning | Avoid |
| --- | --- | --- |
| **render mesh** | The finer mesh that is drawn, built from the nodes by a smooth surface. Made of **vertices**. | fine mesh, visible mesh |
| **hit mesh** | The invisible simulation mesh used only for raycasting. | mesh (alone) |
| **smooth surface** | The cubic B-spline surface laid along the nodes. | |
| **subdivisions** | How many render mesh cells fit into one quad. | sub |
| **top side / bottom side** | The two sides of the cloth. Attribute `clothSide`: +1 top, -1 bottom. | face, side (for ±1) |
| **side wall** | The narrow strip around the cloth that gives it thickness. Matte material (`wallMaterial`). | rim, edge strip |
| **thickness** | Cloth thickness, millimeters in settings (`thicknessMm`). | |
| **hem** | The slightly darker, stitched outer edge of the cloth. | |
| **border** | The colored outline in color mode (`borderMm`, `borderColor`). | edge color |
| **edge distance** | Distance of a point from the cloth's outer edge in UV space. | edge (alone) |
| **color mode** | Shows top side green and bottom side red instead of the print, with a border. UI: "Color mode". | sides |
| **print** | The artwork on the cloth: the built-in default print or an image from `prints/` or an own upload. UI: "Print". | image, pattern, texture (for the artwork), map |
| **default print** | The generated ivory and sapphire print. | default pattern |
| **custom print** | A print loaded from the dropdown or an own file (flag `customPrint`). | own image |
| **warp / weft** | The two thread directions. `warpGloss` and `weftGloss` are the strengths of their highlights. | |
| **streaks / slubs** | Long uneven threads / thicker crossings. Strength: `irregularity`. | uneven |
| **sheen** | The soft velvet-like highlight of silk. | |
| **satin material** | `SatinNodeMaterial`: the base material with two anisotropic highlights. | |
| **studio** | The generated reflection environment (softboxes in a dark room). | environment (for the object we make) |
| **sky** | Background and fog color. | background |
| **terrain** | The ground heightfield the cloth falls on. Colored by the **terrain color**. | ground, floor (for the object) |
| **relief** | Height scale of the terrain (`terrainRelief`). UI: "Terrain relief". | |
| **world scale** | `WORLD_SCALE`: the scale at which the scene and terrain were designed. | SCALE, S |
| **key light / back light** | The two directional lights in the scene. | rim light |

### Interface

| Term | Meaning | Avoid |
| --- | --- | --- |
| **panel** | The whole UI created by `createPanel`. | ui, toolbar |
| **bar** | A row of buttons: main bar, **pin bar** (shown with selected pins), **export bar**. | |
| **settings panel** | The popup with sliders, opened by the gear button. | settings (alone, for the DOM) |
| **controls** | All pointer interaction with the 3D view: pins, grab, gizmo, camera. | input |
| **camera controls** | The orbit controls of the camera (`orbit`). | |
| **export mode** | Shows the **export crop** and the export bar. | |
| **export crop** | The centered square that is exported as PNG. | frame, export frame |
| **export scale** | Multiple of the crop's on-screen size. UI: "Export scale". | resolution (here), scale |
| **restart** | Drop the cloth again from the start, keeping pins and settings. UI: "Restart". | reset physics, reset (function) |
| **wipe** | Clear all saved data and reload. UI: "Wipe saved data". | reset everything |
| **freeze** | Stop the simulation; `frozen` is the state. | pause |

## Public names by module

This is the contract between the modules. Change it here first, then in the code.

### `src/settings.ts`

`Range`, `SETTINGS`, `SettingName`, `Settings`, `createSettings()`.
Settings (in this order): `thicknessMm`, `borderMm`, `grabRadiusCm`, `grabSoftnessPercent`, `resolution`, `clearancePercent`, `gravity`, `wind`, `clothFriction`, `airDrag`, `internalDamping`, `sheen`, `warpGloss`, `weftGloss`, `irregularity`, `terrainRelief`, `noisePercent`.

### `src/sim/cloth.ts`

`CLOTH_SIZE`, `WORLD_SCALE`, `MAX_STRETCH`, `Preset`, `Cloth { resolution, spacing, positions, pinFlags, clamps }`, `createCloth(resolution, preset)`, `clampRadiusInNodes(spacing)`, `addPin(cloth, node)`, `removePin(cloth, node)`, `releaseAllPins(cloth)`, `rotatePins(cloth, nodes, quaternion)`, `PinTarget { node, x, y, z }`, `movePins(cloth, targets)`, `limitGrab(cloth, target, members, tethers)` where `members: { node, offset }[]`.

### `src/sim/commands.ts`

`Command` = `{ type: 'addPin'; node }` | `{ type: 'removePin'; node }` | `{ type: 'move'; targets: PinTarget[] }` | `{ type: 'rotate'; nodes: number[]; quaternion: number[] }` | `{ type: 'releaseAll' }`.
`Snapshot { resolution, positions, pinNodes }`.

### `src/sim/grab.ts`

`GrabTarget { node, x, y, z }`, `approach(from, to, maxDistance)`.

### `src/sim/pins.ts`

`SavedPin { u, v, x, y, z }`, `savePins(cloth)`, `restorePins(resolution, savedPins)`.

### `src/sim/terrain.ts`

`terrainHeight(x, z, relief)`.

### `src/gpu/simulation.ts`

`createSimulation(renderer)` returns `{ build(resolution, preset), steps, cloth, pinNodes, apply(command), advance(elapsedSeconds, settings, grabTarget?) }`.
`build` returns `{ cloth, positionAttribute, normalAttribute, ... }`. `Uniforms` (WGSL struct and TS buffer) is written by `writeUniforms(settings)`.

### `src/gpu/cloth.wgsl`

Entry points: `integrate`, `solve`, `coarse`, `insert`, `find`, `collide`, `finalize`, `normals`. Struct `Uniforms`, binding `U`. Field order of the struct and all bindings stay unchanged (the TS side writes by offset).

### `src/render/*`

- `scene.ts`: `createScene(container)` → `{ scene, camera, renderer }`
- `studio.ts`: `createStudioEnvironment(renderer)`
- `terrain.ts`: `createTerrainMesh(relief, color)`
- `pipeline.ts`: `createPipeline(renderer, scene, camera)`
- `prints.ts`: `Print { name, url }`, `PRINTS`
- `defaultPrint.ts`: `createDefaultPrintTexture()`
- `satin.ts`: `SatinNodeMaterial(environment, weftGloss, parameters)`
- `silk.ts`: `BORDER_COLOR`, `createSilkMaterial(printTexture, sheen, environment)` → `{ material, wallMaterial, setSheen(sheen), setGloss(warpGloss, weftGloss, irregularity), setColorMode(on), setBorder(borderMm), setBorderColor(color), setPrint(texture, custom = true) }`
- `smoothSurface.ts`: `subdivisions(resolution)`, `smoothSurface(positionAttribute, resolution, subdivisions, vertex)`
- `clothView.ts`: `createClothView(scene, material, wallMaterial)` → `{ hitMesh, setPinMarkersVisible(on), pinMarkersVisible, setThickness(thicknessMm), snapshot, nodePosition(node, out?), build(resolution, positionAttribute), update(snapshot, selectedPins), syncHitMesh() }`, type `ClothView`

### `src/input/controls.ts`

`GizmoMode = 'move' | 'rotate'` (mapped to three.js `translate` / `rotate` only inside this file).
`createControls({ scene, camera, domElement, clothView, send, terrainRelief, onSelectionChange })` → `{ selectedPins, grabTarget, gizmoMode, setGizmoMode(mode), removeSelectedPins(), clear() }`.

### `src/ui/panel.ts`

`SKY_COLOR`, `TERRAIN_COLOR`, `SavedColors { sky?, terrain? }`, `Actions`, `createPanel(root, settings, actions, savedColors)` → `{ setExportCropSize(px), showPinBar(visible, gizmoMode) }`.
Actions: `selectPreset(preset)`, `setGizmoMode(mode)`, `removeSelectedPins()`, `releaseAllPins()`, `setFrozen(on)`, `setPinMarkersVisible(on)`, `restart()`, `wipe()`, `uploadPrint(file)`, `selectPrint(url)` (empty = default print), `setColorMode(on)`, `setBorderColor(color)`, `setSkyColor(color)`, `setTerrainColor(color)`, `setExportMode(on)`, `exportPng(exportScale)`, `changeSetting(name)`.
Button ids (`data-action`): `four-pins`, `three-pins`, `two-pins`, `one-pin`, `drop`, `move`, `rotate`, `remove`, `release`, `pinMarkers`, `freeze`, `restart`, `loadPrint`, `colorMode`, `export`, `download`, `settings`, `wipe`.
CSS classes: `.settings-panel`, `.bar`, `.pin-bar`, `.export-bar`, `.export-crop`, `.export-size`.

### Storage keys

`silk-cloth.pins`, `silk-cloth.colors` (value `{ sky?, terrain? }`).

## UI labels

Preset buttons: "4 pins", "3 pins", "2 pins", "1 pin", "Drop". Pin bar: "Move (G)", "Rotate (R)", "Remove pins (Del)". Main bar: "Release all pins", "Show pin markers", "Freeze", "Restart", "Print", "Load print", "Color mode", "Export mode", "Settings", "Wipe saved data".
Sliders: Thickness, Border, Grab size, Softness, Gravity, Wind, Air drag, Internal damping, Friction, Sheen, Warp gloss, Weft gloss, Irregularity, Terrain relief, Clearance, Start noise. Selects and colors: Resolution, Sky, Terrain color, Border color. Export bar: Export scale, Export PNG.
