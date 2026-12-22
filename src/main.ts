import * as THREE from 'three';
import { createProbe } from './gpu/probe';
import { createSimulation } from './gpu/simulation';
import './style.css';
import { createControls } from './input/controls';
import { createClothView } from './render/clothView';
import { createDefaultPrintTexture } from './render/defaultPrint';
import { createPipeline } from './render/pipeline';
import { createScene } from './render/scene';
import { createSilkMaterial } from './render/silk';
import { createTerrainMesh } from './render/terrain';
import type { Preset } from './sim/cloth';
import type { Command, Snapshot } from './sim/commands';
import { restorePins, savePins, type SavedPin } from './sim/pins';
import { createSettings } from './settings';
import { createPanel, TERRAIN_COLOR, type SavedColors } from './ui/panel';

async function start(): Promise<void> {
  // Scene and settings
  const settings = createSettings();
  const { scene, camera, renderer } = await createScene(document.querySelector<HTMLDivElement>('#scene')!);
  const pipeline = createPipeline(renderer, scene, camera);

  // Saved colors
  const COLORS_KEY = 'silk-cloth.colors';
  const savedColors: SavedColors = (() => {
    try {
      return JSON.parse(localStorage.getItem(COLORS_KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  })();
  const storeSavedColors = () => localStorage.setItem(COLORS_KEY, JSON.stringify(savedColors));
  let terrainColor = savedColors.terrain ?? TERRAIN_COLOR;
  if (savedColors.sky) {
    (scene.background as THREE.Color).set(savedColors.sky);
    (scene.fog as THREE.FogExp2).color.set(savedColors.sky);
  }

  // Terrain and cloth
  let terrain = createTerrainMesh(settings.terrainRelief, terrainColor);
  scene.add(terrain);
  const silk = createSilkMaterial(createDefaultPrintTexture(), settings.sheen, scene.environment!);
  const clothView = createClothView(scene, silk.material, silk.wallMaterial);
  clothView.setThickness(settings.thicknessMm);
  clothView.setPinMarkersVisible(false);
  const simulation = await createSimulation(renderer);
  let preset: Preset = 'four-pins';
  let frozen = false;

  /** The pins survive a reload of the page. */
  const PINS_KEY = 'silk-cloth.pins';

  function loadSavedPins(): SavedPin[] | undefined {
    try {
      return JSON.parse(localStorage.getItem(PINS_KEY) ?? 'null') ?? undefined;
    } catch {
      return undefined;
    }
  }

  function storeSavedPins(): void {
    localStorage.setItem(PINS_KEY, JSON.stringify(savePins(simulation.cloth)));
  }

  /** Builds the cloth anew, with the pins of the preset or with the given saved ones. */
  function rebuild(next: Preset, savedPins?: readonly SavedPin[]): void {
    preset = next;
    const { positionAttribute } = simulation.build(settings.resolution, savedPins ? 'drop' : preset, settings.noisePercent / 100);
    clothView.build(settings.resolution, positionAttribute);
    if (savedPins) for (const command of restorePins(settings.resolution, savedPins)) simulation.apply(command);
    storeSavedPins();
    updateClothView();
    controls.clear();
  }

  function updateClothView(): void {
    const { resolution, positions } = simulation.cloth;
    const snapshot: Snapshot = { resolution, positions, pinNodes: simulation.pinNodes };
    clothView.update(snapshot, controls.selectedPins);
  }

  function send(command: Command): void {
    simulation.apply(command);
    storeSavedPins();
  }

  // Controls (rebuild reaches them through the closure; they reach the panel the same way)
  const controls = createControls({
    scene,
    camera,
    domElement: renderer.domElement,
    clothView,
    send,
    terrainRelief: () => settings.terrainRelief,
    onSelectionChange: () => panel.showPinBar(controls.selectedPins.size > 0, controls.gizmoMode),
  });

  // Print loading
  /** Counts print choices so that a slowly loading print never overwrites a newer one. */
  let printRequest = 0;

  async function showPrint(load: () => Promise<Blob>): Promise<void> {
    const request = ++printRequest;
    const bitmap = await load()
      .then((blob) => createImageBitmap(blob, { imageOrientation: 'flipY' }))
      .catch(() => undefined);
    if (!bitmap || request !== printRequest) return;
    const texture = new THREE.Texture(bitmap);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.flipY = false;
    texture.needsUpdate = true;
    silk.setPrint(texture, true);
  }

  // Export crop
  /** Square crop in the middle of the view, shown in export mode. */
  const exportCrop = document.createElement('div');
  exportCrop.className = 'export-crop';
  exportCrop.hidden = true;
  document.body.appendChild(exportCrop);
  let exporting = false;

  function cropRect(): { x: number; y: number; size: number } {
    const { clientWidth: width, clientHeight: height } = renderer.domElement;
    const size = Math.round(Math.min(width, height) * 0.8);
    return { x: Math.round((width - size) / 2), y: Math.round((height - size) / 2), size };
  }

  function layoutExportCrop(): void {
    const { x, y, size } = cropRect();
    Object.assign(exportCrop.style, { left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${size}px` });
    panel.setExportCropSize(size);
  }
  window.addEventListener('resize', () => exporting && layoutExportCrop());

  async function exportPng(exportScale: number): Promise<void> {
    const { x, y, size } = cropRect();
    const { clientWidth: width, clientHeight: height } = renderer.domElement;
    // Renders the whole view larger and cuts the crop out of it, so the crop matches the screen exactly.
    const renderScale = Math.min(exportScale, 6000 / Math.max(width, height));
    const pixelRatio = renderer.getPixelRatio();
    exportCrop.hidden = true;
    renderer.setPixelRatio(renderScale);
    renderer.setSize(width, height, false);
    pipeline.render();
    const pixels = Math.round(size * renderScale);
    const copy = document.createElement('canvas');
    copy.width = copy.height = pixels;
    copy
      .getContext('2d')!
      .drawImage(renderer.domElement, Math.round(x * renderScale), Math.round(y * renderScale), pixels, pixels, 0, 0, pixels, pixels);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    exportCrop.hidden = !exporting;
    const blob = await new Promise<Blob | null>((done) => copy.toBlob(done, 'image/png'));
    if (!blob) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `silk-${pixels}px.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }

  // Shown while the GPU cannot keep up with real time.
  const slowNote = document.createElement('div');
  slowNote.className = 'slow-note';
  slowNote.hidden = true;
  document.body.appendChild(slowNote);

  // Panel actions
  const panel = createPanel(
    document.querySelector<HTMLElement>('#ui')!,
    settings,
    {
      selectPreset: (next) => rebuild(next),
      setGizmoMode: (mode) => controls.setGizmoMode(mode),
      removeSelectedPins: () => controls.removeSelectedPins(),
      releaseAllPins: () => {
        send({ type: 'releaseAll' });
        controls.clear();
      },
      setPinMarkersVisible: (visible) => {
        clothView.setPinMarkersVisible(visible);
        if (!visible) controls.clear();
      },
      setFrozen: (on) => {
        frozen = on;
        clothView.setBaked(on);
        silk.setBaked(on);
      },
      restart: () => rebuild(preset, savePins(simulation.cloth)),
      wipe: () => {
        localStorage.clear();
        sessionStorage.clear();
        location.reload();
      },
      setExportMode: (on) => {
        exporting = on;
        exportCrop.hidden = !on;
        if (on) {
          controls.clear();
          layoutExportCrop();
        }
      },
      exportPng: (exportScale) => void exportPng(exportScale),
      setColorMode: (on) => silk.setColorMode(on),
      setBorderColor: (color) => silk.setBorderColor(color),
      setSkyColor: (color) => {
        (scene.background as THREE.Color).set(color);
        (scene.fog as THREE.FogExp2).color.set(color);
        savedColors.sky = color;
        storeSavedColors();
      },
      setTerrainColor: (color) => {
        terrainColor = color;
        savedColors.terrain = color;
        storeSavedColors();
        (terrain.material as THREE.MeshStandardMaterial).color.set(color);
      },
      uploadPrint: (file) => showPrint(async () => file),
      selectPrint: (url) => {
        if (url) return void showPrint(async () => (await fetch(url)).blob());
        printRequest++;
        silk.setPrint(createDefaultPrintTexture(), false);
      },
      changeSetting: (name) => {
        if (name === 'resolution') rebuild(preset, savePins(simulation.cloth));
        else if (name === 'thicknessMm') clothView.setThickness(settings.thicknessMm);
        else if (name === 'borderMm') silk.setBorder(settings.borderMm);
        else if (name === 'sheen') silk.setSheen(settings.sheen);
        else if (name === 'warpGloss' || name === 'weftGloss' || name === 'irregularity')
          silk.setGloss(settings.warpGloss, settings.weftGloss, settings.irregularity);
        else if (name === 'terrainRelief') {
          scene.remove(terrain);
          terrain.geometry.dispose();
          terrain = createTerrainMesh(settings.terrainRelief, terrainColor);
          scene.add(terrain);
        }
      },
    },
    savedColors,
  );

  // Keyboard
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'g') controls.setGizmoMode('move');
    else if (event.key === 'r') controls.setGizmoMode('rotate');
    else if (event.key === 'Delete' || event.key === 'Backspace') controls.removeSelectedPins();
    else if (event.key === 'Escape') controls.clear();
  });

  rebuild(preset, loadSavedPins());

  // Loop
  let last = performance.now();
  renderer.setAnimationLoop((now: number) => {
    if (!frozen) simulation.advance(Math.max(0, now - last) / 1000, settings, controls.grabTarget);
    last = now;
    slowNote.hidden = frozen || simulation.speed >= 0.9;
    if (!slowNote.hidden) slowNote.textContent = `Running slow: ${Math.round(simulation.speed * 100)} % of real time`;
    updateClothView();
    pipeline.render();
  });
  if (import.meta.env.DEV) {
    // Measures the simulation; see docs/development.md. `await probe.run()` in the console.
    const probe = createProbe({
      simulation,
      build: (resolution, nextPreset, noise) => {
        clothView.build(resolution, simulation.build(resolution, nextPreset, noise).positionAttribute);
        updateClothView();
        controls.clear();
      },
      restore: () => rebuild(preset, loadSavedPins()),
    });
    Object.assign(window, { simulation, probe });
  }
}

if ('gpu' in navigator) void start();
else document.body.textContent = 'This browser does not support WebGPU.';
