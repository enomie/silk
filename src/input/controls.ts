import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { ClothView } from '../render/clothView';
import type { Command } from '../sim/commands';
import type { GrabTarget } from '../sim/grab';
import { WORLD_SCALE } from '../sim/cloth';
import { terrainHeight } from '../sim/terrain';

export type GizmoMode = 'move' | 'rotate';

/** Pointer movement in pixels beyond which a click counts as a grab. */
const CLICK_SLOP_PIXELS = 5;
const PIN_PICK_RADIUS_PIXELS = 16;

interface Options {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement;
  clothView: ClothView;
  send: (command: Command) => void;
  terrainRelief: () => number;
  onSelectionChange: () => void;
}

interface PointerPress {
  pointerId: number;
  x: number;
  y: number;
  /** Pin node under the pointer, if any. */
  pinNode?: number;
  /** Cloth node under the pointer (only looked up when no pin is hit). */
  node?: number;
  moved: boolean;
  onGizmo: boolean;
}

// three.js calls the move mode 'translate'; only this file knows.
const toThreeMode = (mode: GizmoMode) => (mode === 'move' ? 'translate' : 'rotate');

export function createControls({ scene, camera, domElement, clothView, send, terrainRelief, onSelectionChange }: Options) {
  const selectedPins = new Set<number>();
  const aimRaycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const grabPlane = new THREE.Plane();
  let grabTarget: GrabTarget | undefined;
  let pointerPress: PointerPress | undefined;
  /** Pins moved by the gizmo, with their offset from the gizmo center. */
  let gizmoPins: { node: number; offset: THREE.Vector3 }[] | undefined;
  const gizmoCenter = new THREE.Vector3();
  /** Gizmo rotation at the previous step, to pass on only the increment. */
  const previousRotation = new THREE.Quaternion();

  // Listener order: gizmo, then cloth, then camera.
  const gizmoProxy = new THREE.Object3D();
  scene.add(gizmoProxy);
  const gizmo = new TransformControls(camera, domElement);
  gizmo.setSize(0.8);
  scene.add(gizmo.getHelper());

  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', onPointerUp);
  domElement.addEventListener('pointercancel', onPointerUp);

  const cameraControls = new OrbitControls(camera, domElement);
  cameraControls.target.set(0, 1.4 * WORLD_SCALE, 0);
  cameraControls.minDistance = 0.25;
  cameraControls.maxDistance = 20 * WORLD_SCALE;
  cameraControls.maxPolarAngle = Math.PI * 0.49;
  cameraControls.update();

  function attachGizmo(): void {
    const pins = [...selectedPins];
    if (!pins.length || !clothView.snapshot) {
      gizmo.detach();
      return;
    }
    gizmoProxy.position.set(0, 0, 0);
    for (const node of pins) gizmoProxy.position.add(clothView.nodePosition(node));
    gizmoProxy.position.divideScalar(pins.length);
    gizmoProxy.quaternion.identity();
    gizmo.attach(gizmoProxy);
  }

  function selectionChanged(): void {
    attachGizmo();
    onSelectionChange();
  }

  gizmo.addEventListener('dragging-changed', (event) => {
    cameraControls.enabled = !event.value;
    if (event.value) {
      gizmoCenter.copy(gizmoProxy.position);
      previousRotation.identity();
      gizmoPins = [...selectedPins].map((node) => ({ node, offset: clothView.nodePosition(node).sub(gizmoCenter) }));
    } else {
      gizmoPins = undefined;
      // The commands already moved the nodes on the CPU, so the gizmo can center on the pins right away.
      attachGizmo();
    }
  });
  gizmo.addEventListener('objectChange', () => {
    if (!gizmoPins) return;
    if (gizmo.mode === 'rotate') {
      // Each clamp rotates around its own pin and the cloth follows.
      const increment = gizmoProxy.quaternion.clone().multiply(previousRotation.invert());
      previousRotation.copy(gizmoProxy.quaternion);
      send({ type: 'rotate', nodes: gizmoPins.map(({ node }) => node), quaternion: increment.toArray() });
      return;
    }
    send({
      type: 'move',
      targets: gizmoPins.map(({ node, offset }) => {
        const target = offset.clone().add(gizmoProxy.position);
        target.y = Math.max(target.y, terrainHeight(target.x, target.z, terrainRelief()) + 0.01);
        return { node, x: target.x, y: target.y, z: target.z };
      }),
    });
  });

  function aim(event: PointerEvent): THREE.Vector2 {
    const rect = domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    );
    aimRaycaster.setFromCamera(pointer, camera);
    return pointer;
  }

  function pinNodeAt(event: PointerEvent): number | undefined {
    const rect = domElement.getBoundingClientRect();
    let best: number | undefined;
    if (!clothView.pinMarkersVisible) return best;
    let bestDistance = PIN_PICK_RADIUS_PIXELS;
    for (const node of clothView.snapshot?.pinNodes ?? []) {
      const projected = clothView.nodePosition(node).project(camera);
      const distance = Math.hypot(
        ((projected.x + 1) / 2) * rect.width + rect.left - event.clientX,
        ((1 - projected.y) / 2) * rect.height + rect.top - event.clientY,
      );
      if (distance < bestDistance) [best, bestDistance] = [node, distance];
    }
    return best;
  }

  /** Node nearest to the hit point on the hit mesh. */
  function nodeAt(event: PointerEvent): number | undefined {
    if (!clothView.snapshot) return;
    aim(event);
    clothView.syncHitMesh();
    const hit = aimRaycaster.intersectObject(clothView.hitMesh, false)[0];
    if (!hit?.face) return;
    const { a, b, c } = hit.face;
    return [a, b, c].sort(
      (first, second) =>
        clothView.nodePosition(first).distanceToSquared(hit.point) -
        clothView.nodePosition(second).distanceToSquared(hit.point),
    )[0];
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !event.isPrimary) return;
    // The gizmo's hit areas reach far across the cloth. Only movement decides:
    // a drag belongs to the gizmo, a click to the cloth.
    const onGizmo = gizmo.axis !== null;
    const pinNode = pinNodeAt(event);
    const node = pinNode === undefined ? nodeAt(event) : undefined;
    pointerPress = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, pinNode, node, moved: false, onGizmo };
    if (pinNode !== undefined || node !== undefined) cameraControls.enabled = false;
  }

  function onPointerMove(event: PointerEvent): void {
    if (!pointerPress || event.pointerId !== pointerPress.pointerId) return;
    if (!pointerPress.moved && Math.hypot(event.clientX - pointerPress.x, event.clientY - pointerPress.y) < CLICK_SLOP_PIXELS) return;
    pointerPress.moved = true;
    if (pointerPress.onGizmo || pointerPress.node === undefined) return;
    if (!grabTarget) {
      const start = clothView.nodePosition(pointerPress.node);
      grabPlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), start);
      grabTarget = { node: pointerPress.node, x: start.x, y: start.y, z: start.z };
    }
    aim(event);
    const hit = aimRaycaster.ray.intersectPlane(grabPlane, new THREE.Vector3());
    if (hit) grabTarget = { node: grabTarget.node, x: hit.x, y: hit.y, z: hit.z };
  }

  function onPointerUp(event: PointerEvent): void {
    if (!pointerPress || event.pointerId !== pointerPress.pointerId) return;
    const { pinNode, node, moved } = pointerPress;
    pointerPress = undefined;
    grabTarget = undefined;
    cameraControls.enabled = true;
    if (moved || event.type === 'pointercancel') return;

    if (pinNode !== undefined) {
      if (!event.shiftKey) selectedPins.clear();
      else if (selectedPins.delete(pinNode)) return selectionChanged();
      selectedPins.add(pinNode);
    } else if (node !== undefined) {
      send({ type: 'addPin', node });
      // Hidden pins are set but not selected, so no gizmo appears for them.
      if (!clothView.pinMarkersVisible) return;
      if (!event.shiftKey) selectedPins.clear();
      selectedPins.add(node);
    } else {
      selectedPins.clear();
    }
    selectionChanged();
  }

  return {
    selectedPins: selectedPins as ReadonlySet<number>,
    get grabTarget() {
      return grabTarget;
    },
    get gizmoMode(): GizmoMode {
      return gizmo.mode === 'translate' ? 'move' : 'rotate';
    },
    setGizmoMode(mode: GizmoMode) {
      gizmo.setMode(toThreeMode(mode));
      selectionChanged();
    },
    removeSelectedPins() {
      for (const node of selectedPins) send({ type: 'removePin', node });
      selectedPins.clear();
      selectionChanged();
    },
    clear() {
      selectedPins.clear();
      grabTarget = undefined;
      selectionChanged();
    },
  };
}
