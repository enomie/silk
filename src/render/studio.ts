import * as THREE from 'three';
import { PMREMGenerator, type WebGPURenderer } from 'three/webgpu';

/**
 * A photo studio that exists only in reflections and ambient light: softboxes in a
 * dark room. The dark parts matter as much as the bright ones, they give silk its contrast.
 */
export function createStudioEnvironment(renderer: WebGPURenderer): THREE.Texture {
  const studio = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.MeshBasicMaterial({ color: 0x0b0e15, side: THREE.BackSide }),
  );
  studio.add(room);

  /** A glowing panel facing the center; intensities above 1 are kept (HDR). */
  function softbox(width: number, height: number, position: [number, number, number], color: number, intensity: number) {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    material.color.set(color).multiplyScalar(intensity);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    panel.position.set(...position);
    panel.lookAt(0, 0, 0);
    studio.add(panel);
  }

  softbox(7, 5, [5, 8.5, 5.5], 0xfff6e8, 4); // main box, same side as the key light
  softbox(10, 6, [-1, 10, -2], 0xffffff, 1.2); // ceiling
  softbox(1.2, 9, [-9, 3, -5], 0xcfe4ff, 5); // strip behind, for edge highlights
  softbox(5, 6, [-8, 2, 6], 0xdbe6f5, 0.7); // fill, opposite the key
  softbox(14, 1, [3, 0.5, -10], 0xffe9d0, 1.5); // low horizon line

  const generator = new PMREMGenerator(renderer);
  const { texture } = generator.fromScene(studio, 0.02);
  generator.dispose();
  studio.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    (object.material as THREE.Material).dispose();
  });
  return texture;
}
