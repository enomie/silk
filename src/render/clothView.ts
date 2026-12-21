import * as THREE from 'three';
import { MeshStandardNodeMaterial, type Material, type StorageBufferAttribute } from 'three/webgpu';
import { float, select, transformNormalToView, uniform, uint, varying, vertexIndex } from 'three/tsl';
import { WORLD_SCALE } from '../sim/cloth';
import type { Snapshot } from '../sim/commands';
import { smoothSurface, subdivisions } from './smoothSurface';

type ClothMaterial = THREE.Material & { positionNode: unknown };

export function createClothView(
  scene: THREE.Scene,
  material: ClothMaterial & { normalNode: unknown },
  wallMaterial: ClothMaterial,
) {
  let current: Snapshot | undefined;
  let built: { resolution: number; positionAttribute: StorageBufferAttribute } | undefined;
  let baked = false;
  // Drawn straight from the GPU buffers.
  const renderMesh = new THREE.Mesh(new THREE.BufferGeometry(), [material, wallMaterial] as unknown as Material[]);
  renderMesh.castShadow = true;
  renderMesh.receiveShadow = true;
  renderMesh.frustumCulled = false;
  scene.add(renderMesh);
  // Only for hit tests, using the CPU copy of the positions.
  // Double-sided, so that the back can be grabbed and pinned too.
  const hitMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));

  const pinMarkerGeometry = new THREE.SphereGeometry(0.048 * WORLD_SCALE, 14, 14);
  const markerIdle = new MeshStandardNodeMaterial({ color: 0x38bdf8, emissive: 0x0284c7 });
  const markerSelected = new MeshStandardNodeMaterial({ color: 0xffffff, emissive: 0xf59e0b });
  const pinMarkers = new THREE.Group();
  scene.add(pinMarkers);

  const thickness = uniform(0.0003);

  return {
    hitMesh,
    setPinMarkersVisible(on: boolean): void {
      pinMarkers.visible = on;
    },
    get pinMarkersVisible() {
      return pinMarkers.visible;
    },
    setThickness(thicknessMm: number): void {
      thickness.value = thicknessMm / 1000;
    },
    get snapshot() {
      return current;
    },
    nodePosition(node: number, out = new THREE.Vector3()) {
      return out.fromArray(current!.positions, node * 3);
    },
    /** Draws a much finer render mesh while frozen, so that no mesh grid shows. */
    setBaked(on: boolean): void {
      if (on === baked) return;
      baked = on;
      if (built) this.build(built.resolution, built.positionAttribute);
    },
    get baked() {
      return baked;
    },
    build(resolution: number, positionAttribute: StorageBufferAttribute): void {
      built = { resolution, positionAttribute };
      // The render mesh is finer than the simulation mesh.
      const subdivisionCount = subdivisions(resolution, baked);
      const renderResolution = (resolution - 1) * subdivisionCount + 1;
      const gridMesh = (size: number) => {
        const uv = new Float32Array(size * size * 2);
        const index: number[] = [];
        for (let row = 0; row < size; row++) {
          for (let column = 0; column < size; column++) {
            const vertex = row * size + column;
            uv.set([column / (size - 1), 1 - row / (size - 1)], vertex * 2);
            if (row < size - 1 && column < size - 1) {
              index.push(vertex, vertex + size, vertex + 1, vertex + 1, vertex + size, vertex + size + 1);
            }
          }
        }
        return { uv, index };
      };
      const simulationGrid = gridMesh(resolution);
      const { uv, index } = gridMesh(renderResolution);
      const vertexCount = renderResolution * renderResolution;
      // Render mesh: top and bottom side (vertices doubled) and a surrounding side wall.
      const renderIndex = [...index];
      for (let i = 0; i < index.length; i += 3) {
        renderIndex.push(index[i]! + vertexCount, index[i + 2]! + vertexCount, index[i + 1]! + vertexCount);
      }
      const sideIndexCount = renderIndex.length;
      const last = renderResolution - 1;
      for (let n = 0; n < last; n++) {
        for (const [a, b] of [
          [n + 1, n],
          [last * renderResolution + n, last * renderResolution + n + 1],
          [n * renderResolution, (n + 1) * renderResolution],
          [(n + 1) * renderResolution + last, n * renderResolution + last],
        ] as const) {
          renderIndex.push(a, b, a + vertexCount, b, b + vertexCount, a + vertexCount);
        }
      }
      const renderUv = new Float32Array(vertexCount * 4);
      renderUv.set(uv);
      renderUv.set(uv, vertexCount * 2);

      // +1 on the top side, -1 on the bottom side.
      const clothSide = new Float32Array(vertexCount * 2).fill(1).fill(-1, vertexCount);

      for (const [target, vertices, uvs, indices] of [
        [renderMesh, vertexCount * 2, renderUv, renderIndex],
        [hitMesh, resolution * resolution, simulationGrid.uv, simulationGrid.index],
      ] as const) {
        target.geometry.dispose();
        target.geometry = new THREE.BufferGeometry();
        target.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
        target.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        target.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
        if (target === renderMesh) {
          target.geometry.setAttribute('clothSide', new THREE.BufferAttribute(clothSide, 1));
          target.geometry.addGroup(0, sideIndexCount, 0);
          target.geometry.addGroup(sideIndexCount, renderIndex.length - sideIndexCount, 1);
        }
      }
      const sideSign = select(vertexIndex.lessThan(uint(vertexCount)), float(1), float(-1));
      const surface = smoothSurface(positionAttribute, resolution, subdivisionCount, vertexIndex.mod(uint(vertexCount)));
      material.positionNode = surface.position.add(surface.normal.mul(sideSign).mul(thickness).mul(0.5));
      material.normalNode = transformNormalToView(varying(surface.normal.mul(sideSign))).normalize();
      material.needsUpdate = true;
      wallMaterial.positionNode = material.positionNode;
      wallMaterial.needsUpdate = true;
      current = undefined;
    },
    update(snapshot: Snapshot, selectedPins: ReadonlySet<number>): void {
      current = snapshot;
      while (pinMarkers.children.length < snapshot.pinNodes.length) {
        pinMarkers.add(new THREE.Mesh(pinMarkerGeometry, markerIdle));
      }
      pinMarkers.children.forEach((child, index) => {
        const marker = child as THREE.Mesh;
        const node = snapshot.pinNodes[index];
        marker.visible = node !== undefined;
        if (node === undefined) return;
        marker.position.fromArray(snapshot.positions, node * 3);
        marker.material = selectedPins.has(node) ? markerSelected : markerIdle;
        marker.scale.setScalar(selectedPins.has(node) ? 1.4 : 1);
      });
    },
    /** Copies the positions into the hit mesh before a hit test. */
    syncHitMesh(): void {
      const position = hitMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      position.copyArray(current!.positions);
      hitMesh.geometry.boundingSphere = null;
    },
  };
}

export type ClothView = ReturnType<typeof createClothView>;
