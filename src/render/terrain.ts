import * as THREE from 'three';
import { WORLD_SCALE } from '../sim/cloth';
import { terrainHeight } from '../sim/terrain';

export function createTerrainMesh(relief: number, color: THREE.ColorRepresentation = '#1e293b'): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(18 * WORLD_SCALE, 18 * WORLD_SCALE, 128, 128).rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    position.setY(i, terrainHeight(position.getX(i), position.getZ(i), relief));
  }
  geometry.computeVertexNormals();
  const terrainMesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.88 }));
  terrainMesh.receiveShadow = true;
  return terrainMesh;
}
