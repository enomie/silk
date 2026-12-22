# Usage

A bar at the bottom holds presets, the print and colors. The settings panel (gear button) only appears on request. Terms follow the [vocabulary](vocabulary.md).

## Gestures and keys

| Input | Effect |
| --- | --- |
| Drag the cloth | grab a round area (grab area); it only goes as far as the cloth reaches from the pins, and it trails a fast pointer, so that the rest of the cloth can keep up |
| Click the cloth | set a pin (as many as you like) and select it |
| Click a pin | select it |
| Shift + click | select or deselect several pins |
| `G` / `R` | switch the gizmo to move / rotate |
| `Del` or Backspace | remove selected pins |
| `Esc` | clear the selection (selected pins) |
| Drag empty space, right-click, mouse wheel | rotate, pan, zoom the camera |

Grabbing and pinning work on both sides of the cloth.

If the computer cannot keep up, a note at the top shows how fast the simulation runs compared with real time.

With a pin selected, the gizmo appears along with the pin bar ("Move (G)", "Rotate (R)", "Remove pins (Del)"). Dragging the gizmo moves the pins; a click without movement goes to the cloth.

## Pins

Every pin holds a clamp: a small patch of nodes around it (`CLAMP_RADIUS` in [`src/sim/cloth.ts`](../src/sim/cloth.ts)).

- **Rotate:** each selected pin turns around itself and the cloth twists along. It twists when a second pin holds against it, but only close to the clamp, since the clamp is small.
- **Move:** a pin cannot be pulled farther from the others than the cloth reaches (tether).

## Presets

"4 pins", "3 pins", "2 pins", "1 pin", or "Drop" with no pin. A single pin sits in the center, otherwise pins sit at the corners. "Release all pins" lets the cloth fall.

- **Show pin markers** shows or hides the pin markers (hidden at start). While hidden, pins cannot be selected, but clicking the cloth still sets pins and they hold it.
- **Freeze** stops the simulation and resumes it on the next click. While frozen, the cloth is baked: it is redrawn with a much finer render mesh (about 960 vertices per side) so that no mesh grid shows. Unfreezing returns to the live mesh. Pin edits made while frozen show once it runs again.
- **Restart** drops the cloth again from the start, keeping your current pins and settings.
- **Wipe saved data** (far right) clears the saved pins and colors and reloads the app with its defaults.

## Prints

The **Print** dropdown offers the default print and all images in [`prints/`](../prints/) (formats: see [`src/render/prints.ts`](../src/render/prints.ts)). New files appear automatically, if necessary after a reload. The name in the list is the file name without `seidentuch-`, `-nb` and extension.

**Load print** loads a file of your own. The cloth is square; other formats get distorted.

## Color mode

"Color mode" shows:

| | default print | custom print |
| --- | --- | --- |
| Top side | green | print |
| Bottom side | red | print, darkened |
| Border | chosen color | chosen color |

Pick the "Border color" next to the button and the width ("Border") under "Settings".

## Settings

Opened with the gear button. Ranges, defaults and units are defined in [`src/settings.ts`](../src/settings.ts).

| Setting | Meaning |
| --- | --- |
| Thickness | cloth thickness: rendering, collision distance, bending |
| Border | width of the border in color mode; the minimum hides it |
| Grab size | radius of the grab area |
| Softness | soft fade-out of the grab area |
| Gravity | gravity |
| Wind | speed of the air in m/s, with gusts |
| Air drag | strength of the air resistance across the cloth; 1 = silk in still air (a flat cloth falls at about 0.9 m/s), 0 = almost none |
| Internal damping | lets the speed of a node follow its neighbors, which calms ripples but not the motion of the cloth as a whole; 0 = off |
| Friction | friction of the cloth on itself and between the threads; higher values make pushed-together folds stop sooner |
| Sheen | silk gloss |
| Warp gloss | stretched highlight along the warp threads |
| Weft gloss | second highlight at right angles; the minimum turns it off |
| Start noise | random start height of every node, plus or minus this many percent of the spacing; breaks the symmetry of the mesh. 0 = perfectly regular. Applies when the cloth is built (Restart) |
| Irregularity | streaks and uneven crossings in the silk (hidden while frozen) |
| Terrain relief | height of the terrain |
| Clearance | collision distance relative to the spacing of the nodes |
| Resolution | nodes per side (the surface is drawn smooth); rebuilds the cloth |
