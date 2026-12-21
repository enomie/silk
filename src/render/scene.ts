import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { WORLD_SCALE } from '../sim/cloth';
import { createStudioEnvironment } from './studio';

export async function createScene(container: HTMLElement) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090d16);
  scene.fog = new THREE.FogExp2(0x090d16, 0.032 / WORLD_SCALE);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.02, 120 * WORLD_SCALE);
  const target = new THREE.Vector3(0, 1.4 * WORLD_SCALE, 0);
  camera.position.setFromSphericalCoords(8.6 * WORLD_SCALE, 1.08, 0.52).add(target);
  camera.lookAt(target);

  const renderer = new WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
  await renderer.init();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  scene.environment = createStudioEnvironment(renderer);
  // Little flat ambient light; the studio provides most of it.
  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.1));

  const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.6);
  keyLight.position.set(6.5, 11.5, 7).multiplyScalar(WORLD_SCALE);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  Object.assign(keyLight.shadow.camera, {
    near: 2 * WORLD_SCALE,
    far: 32 * WORLD_SCALE,
    left: -7.5 * WORLD_SCALE,
    right: 7.5 * WORLD_SCALE,
    top: 7.5 * WORLD_SCALE,
    bottom: -7.5 * WORLD_SCALE,
  });
  // Soft edge, in shadow map texels.
  keyLight.shadow.radius = 4;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02 * WORLD_SCALE;
  scene.add(keyLight);

  const backLight = new THREE.DirectionalLight(0xdbeafe, 0.35);
  backLight.position.set(-7, 5, -6.5);
  scene.add(backLight);

  function resize(): void {
    const { clientWidth: width, clientHeight: height } = container;
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  }
  window.addEventListener('resize', resize);
  resize();

  return { scene, camera, renderer };
}
