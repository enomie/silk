import type { GizmoMode } from '../input/controls';
import type { Preset } from '../sim/cloth';
import { PRINTS } from '../render/prints';
import { BORDER_COLOR } from '../render/silk';
import { SETTINGS, type SettingName, type Settings } from '../settings';

const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;

const ICONS = {
  fourPins: icon('<path d="M5 6q7 4 14 0-3 6 0 12-7-4-14 0 3-6 0-12z"/><path class="dot" d="M5 6h.01M19 6h.01M5 18h.01M19 18h.01"/>'),
  'two-pins': icon('<path d="M5 6q7 3 14 0l-2 13q-5-3-10 0z"/><path class="dot" d="M5 6h.01M19 6h.01"/>'),
  'three-pins': icon('<path d="M5 6q7 4 14 0l-2 11q-6 0-12 1 2-6 0-12z"/><path class="dot" d="M5 6h.01M19 6h.01M5 18h.01"/>'),
  'one-pin': icon('<path d="M12 5q3 7 7 12-7 3-14 0 4-5 7-12z"/><path class="dot" d="M12 5h.01"/>'),
  drop: icon('<path d="M4 9q8-7 16 0M3 19q5-6 9-4t9 4M12 9v3"/>'),
  move: icon('<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>'),
  rotate: icon('<path d="M20 12a8 8 0 1 1-2.5-5.8M19 3v4h-4"/>'),
  remove: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  release: icon('<path d="M8 11V7a4 4 0 0 1 8-1M5 11h14v9H5z"/>'),
  freeze: icon('<path d="M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9M9 4l3 2 3-2M9 20l3-2 3 2"/>'),
  restart: icon('<path d="M4 12a8 8 0 1 0 2.5-5.8M5 3v4h4"/>'),
  wipe: icon('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/>'),
  pinMarkers: icon('<path d="M2 12q10-9 20 0-10 9-20 0zM12 9.5a2.5 2.5 0 1 0 .01 0"/>'),
  colorMode: icon('<path d="M4 4h16v16H4zM4 20L20 4"/>'),
  loadPrint: icon('<path d="M4 5h16v14H4zM4 17l5-5 4 4 3-3 4 4M15 9h.01"/>'),
  export: icon('<path d="M7 3v14h14M3 7h14v14"/>'),
  download: icon('<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'),
  settings: icon('<path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6"/>'),
};

const SLIDERS: [Exclude<SettingName, 'resolution'>, string, number][] = [
  ['thicknessMm', 'Thickness', 0.1],
  ['borderMm', 'Border', 1],
  ['grabRadiusCm', 'Grab size', 1],
  ['grabSoftnessPercent', 'Softness', 5],
  ['gravity', 'Gravity', 0.2],
  ['wind', 'Wind', 0.1],
  ['airDamping', 'Air damping', 0.05],
  ['internalDamping', 'Internal damping', 0.01],
  ['clothFriction', 'Friction', 0.1],
  ['sheen', 'Sheen', 0.05],
  ['warpGloss', 'Warp gloss', 0.05],
  ['weftGloss', 'Weft gloss', 0.05],
  ['irregularity', 'Irregularity', 0.1],
  ['terrainRelief', 'Terrain relief', 0.05],
  ['clearancePercent', 'Clearance', 1],
  ['noisePercent', 'Start noise', 0.1],
];

const UNITS: Partial<Record<SettingName, string>> = {
  thicknessMm: 'mm',
  borderMm: 'mm',
  grabRadiusCm: 'cm',
  grabSoftnessPercent: '%',
  noisePercent: '%',
  airDamping: '/s',
};

export const SKY_COLOR = '#090d16';
export const TERRAIN_COLOR = '#1e293b';

export interface SavedColors {
  sky?: string;
  terrain?: string;
}

const RESOLUTIONS = [32, 48, 64, 96, 128, 192, 256, 384, 512];

export interface Actions {
  selectPreset(preset: Preset): void;
  setGizmoMode(mode: GizmoMode): void;
  removeSelectedPins(): void;
  releaseAllPins(): void;
  /** Freezes or resumes the simulation. */
  setFrozen(on: boolean): void;
  /** Shows or hides the pin markers and their gizmo. */
  setPinMarkersVisible(on: boolean): void;
  /** Drops the cloth again with the current pins. */
  restart(): void;
  /** Clears all saved data and restarts the app from its defaults. */
  wipe(): void;
  uploadPrint(file: File): void;
  /** Print from the dropdown; empty for the default print. */
  selectPrint(url: string): void;
  setColorMode(on: boolean): void;
  setBorderColor(color: string): void;
  setSkyColor(color: string): void;
  setTerrainColor(color: string): void;
  /** Shows or hides the export crop. */
  setExportMode(on: boolean): void;
  /** Renders the export crop as PNG; `exportScale` is 1, 2 or 4. */
  exportPng(exportScale: number): void;
  /** A slider or select was changed; `settings` is already updated. */
  changeSetting(name: SettingName): void;
}

/** Flips `aria-pressed` on the clicked button and returns the new state. */
function toggleButton(event: Event): boolean {
  const button = (event.target as Element).closest('button')!;
  const on = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(on));
  return on;
}

export function createPanel(root: HTMLElement, settings: Settings, actions: Actions, savedColors: SavedColors = {}) {
  const button = (id: string, label: string, content: string) =>
    `<button type="button" data-action="${id}" title="${label}" aria-label="${label}">${content}</button>`;

  root.innerHTML = `
    <div class="settings-panel" hidden>
      ${SLIDERS.map(([name, label, step]) => {
        const { min, max } = SETTINGS[name];
        return `<label><span>${label}</span>
          <input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${settings[name]}">${UNITS[name] ? `<output>${settings[name]} ${UNITS[name]}</output>` : ''}</label>`;
      }).join('')}
      <label><span>Sky</span><input type="color" name="sky" value="${savedColors.sky ?? SKY_COLOR}" aria-label="Background and sky color"></label>
      <label><span>Terrain color</span><input type="color" name="terrainColor" value="${savedColors.terrain ?? TERRAIN_COLOR}" aria-label="Terrain color"></label>
      <label><span>Resolution</span><select name="resolution">
        ${RESOLUTIONS.map((resolution) => `<option value="${resolution}"${resolution === settings.resolution ? ' selected' : ''}>${resolution}</option>`).join('')}
      </select></label>
    </div>
    <div class="bar export-bar" hidden>
      <select name="exportScale" title="Export scale" aria-label="Export scale">
        <option value="1">1x</option><option value="2">2x</option><option value="4">4x</option>
      </select>
      <output class="export-size"></output>
      ${button('download', 'Export PNG', ICONS.download)}
    </div>
    <div class="bar pin-bar" hidden>
      ${button('move', 'Move (G)', ICONS.move)}
      ${button('rotate', 'Rotate (R)', ICONS.rotate)}
      ${button('remove', 'Remove pins (Del)', ICONS.remove)}
    </div>
    <div class="bar">
      ${button('four-pins', '4 pins', ICONS.fourPins)}
      ${button('three-pins', '3 pins', ICONS['three-pins'])}
      ${button('two-pins', '2 pins', ICONS['two-pins'])}
      ${button('one-pin', '1 pin', ICONS['one-pin'])}
      ${button('drop', 'Drop', ICONS.drop)}
      <hr>
      ${button('release', 'Release all pins', ICONS.release)}
      ${button('pinMarkers', 'Show pin markers', ICONS.pinMarkers)}
      ${button('freeze', 'Freeze', ICONS.freeze)}
      ${button('restart', 'Restart', ICONS.restart)}
      <select name="print" title="Print" aria-label="Print">
        <option value="">Default print</option>
        ${PRINTS.map(({ name, url }) => `<option value="${url}">${name}</option>`).join('')}
        <option value="upload" hidden>Own print</option>
      </select>
      ${button('loadPrint', 'Load print', ICONS.loadPrint)}
      ${button('colorMode', 'Color mode', ICONS.colorMode)}
      <input type="color" name="borderColor" value="${BORDER_COLOR}" title="Border color" aria-label="Border color" hidden>
      ${button('export', 'Export mode', ICONS.export)}
      ${button('settings', 'Settings', ICONS.settings)}
      ${button('wipe', 'Wipe saved data', ICONS.wipe)}
      <input type="file" accept="image/*" hidden>
    </div>`;

  const exportBar = root.querySelector<HTMLElement>('.export-bar')!;
  const exportScaleSelect = root.querySelector<HTMLSelectElement>('select[name=exportScale]')!;
  const exportSize = root.querySelector<HTMLOutputElement>('.export-size')!;
  let exportCropSize = 0;
  const showExportSize = () => {
    const px = Math.round(exportCropSize * Number(exportScaleSelect.value));
    exportSize.textContent = `${px} × ${px} px`;
  };
  const settingsPanel = root.querySelector<HTMLElement>('.settings-panel')!;
  const pinBar = root.querySelector<HTMLElement>('.pin-bar')!;
  const fileInput = root.querySelector<HTMLInputElement>('input[type=file]')!;
  const borderColorInput = root.querySelector<HTMLInputElement>('input[name=borderColor]')!;
  const printSelect = root.querySelector<HTMLSelectElement>('select[name=print]')!;
  root.querySelector('[data-action=colorMode]')!.setAttribute('aria-pressed', 'false');
  root.querySelector('[data-action=pinMarkers]')!.setAttribute('aria-pressed', 'false');

  root.addEventListener('click', (event) => {
    const id = (event.target as Element).closest('button')?.dataset.action;
    if (id === 'four-pins' || id === 'three-pins' || id === 'two-pins' || id === 'one-pin' || id === 'drop') actions.selectPreset(id);
    else if (id === 'move' || id === 'rotate') actions.setGizmoMode(id);
    else if (id === 'remove') actions.removeSelectedPins();
    else if (id === 'release') actions.releaseAllPins();
    else if (id === 'pinMarkers') actions.setPinMarkersVisible(toggleButton(event));
    else if (id === 'freeze') actions.setFrozen(toggleButton(event));
    else if (id === 'restart') actions.restart();
    else if (id === 'export') {
      const on = toggleButton(event);
      exportBar.hidden = !on;
      actions.setExportMode(on);
    } else if (id === 'download') actions.exportPng(Number(exportScaleSelect.value));
    else if (id === 'wipe') actions.wipe();
    else if (id === 'loadPrint') fileInput.click();
    else if (id === 'colorMode') {
      const on = toggleButton(event);
      borderColorInput.hidden = !on;
      actions.setColorMode(on);
    } else if (id === 'settings') settingsPanel.hidden = !settingsPanel.hidden;
  });

  // The settings panel also closes with a click outside of it or with Escape.
  const gear = root.querySelector('[data-action=settings]')!;
  window.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as Node;
      if (!settingsPanel.contains(target) && !gear.contains(target)) settingsPanel.hidden = true;
    },
    true,
  );
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') settingsPanel.hidden = true;
  });

  root.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    if (input === borderColorInput) return actions.setBorderColor(borderColorInput.value);
    if (input.name === 'sky') return actions.setSkyColor(input.value);
    if (input.name === 'terrainColor') return actions.setTerrainColor(input.value);
    if (input === fileInput) return;
    // Compared by name: the select is an HTMLSelectElement, not an HTMLInputElement.
    if (input.name === 'exportScale') return showExportSize();
    if (input.name === 'print') return actions.selectPrint(input.value);
    const name = input.name as SettingName;
    settings[name] = Number(input.value);
    const output = input.parentElement!.querySelector('output');
    if (output) output.textContent = `${settings[name]} ${UNITS[name]}`;
    actions.changeSetting(name);
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files?.[0]) {
      printSelect.value = 'upload';
      actions.uploadPrint(fileInput.files[0]);
    }
    fileInput.value = '';
  });

  return {
    /** Edge length of the export crop on screen, in pixels (the size at 1x). */
    setExportCropSize(px: number): void {
      exportCropSize = px;
      showExportSize();
    },
    showPinBar(visible: boolean, gizmoMode: GizmoMode): void {
      pinBar.hidden = !visible;
      for (const button of pinBar.querySelectorAll('button')) {
        if (button.dataset.action !== 'remove') button.setAttribute('aria-pressed', String(button.dataset.action === gizmoMode));
      }
    },
  };
}
