import * as THREE from 'three';
import { MeshLambertNodeMaterial } from 'three/webgpu';
import {
  abs, attribute, cos, materialRoughness, mx_noise_float, float, fwidth, max, min, mix, sin, vec2, smoothstep, texture, uniform, uv, vec3,
} from 'three/tsl';
import { CLOTH_SIZE } from '../sim/cloth';
import { SETTINGS } from '../settings';
import { SatinNodeMaterial } from './satin';

/** Color of the border in color mode until another one is chosen. */
export const BORDER_COLOR = '#1d4ed8';

/** Silk: anisotropic gloss along the threads, sheen, streaks and hem. */
export function createSilkMaterial(printTexture: THREE.Texture, sheen: number, environment: THREE.Texture) {
  const weftGlossUniform = uniform(SETTINGS.weftGloss.default);
  const material = new SatinNodeMaterial(environment, weftGlossUniform, {
    side: THREE.DoubleSide,
    roughness: 0.34,
    // Not a metal: this tints the highlights with the print and deepens the darks,
    // which is what satin does.
    metalness: 0.4,
    // Its strength and direction come from anisotropyNode below.
    anisotropy: 0.75,
    sheenRoughness: 0.35,
  });
  const printNode = texture(printTexture);

  // 1 while live, 0 while baked (frozen): then the streaks fade out too, so that no lines are left.
  const streakStrength = uniform(1);

  // Streaks and slubs: long uneven threads in both directions, and some thicker crossings.
  // They shift the gloss, and fade out before they would flicker.
  const irregularityUniform = uniform(SETTINGS.irregularity.default);
  const warpGlossUniform = uniform(SETTINGS.warpGloss.default);
  const streaks = (uFrequency: number, vFrequency: number) => {
    const streakUv = uv().mul(vec2(uFrequency, vFrequency));
    const streakVisibility = float(1).sub(smoothstep(0.5, 1.5, max(fwidth(streakUv.x), fwidth(streakUv.y))));
    return mx_noise_float(streakUv).mul(streakVisibility).mul(irregularityUniform).mul(streakStrength);
  };
  const warpStreaks = streaks(1.5, 600);
  const weftStreaks = streaks(600, 1.5);
  const slubs = smoothstep(0.15, 0.55, warpStreaks.mul(weftStreaks).abs().sqrt()).mul(streaks(300, 2).abs().max(streaks(2, 300).abs()));
  material.roughnessNode = materialRoughness.add(warpStreaks.add(weftStreaks).mul(0.07)).add(slubs.mul(0.3)).clamp(0.08, 1);
  // Turns the thread direction a little (angle in radians).
  const angle = warpStreaks.sub(weftStreaks).mul(0.22).add(slubs.mul(0.6));
  material.anisotropyNode = vec2(cos(angle), sin(angle)).mul(warpGlossUniform);

  const edgeDistance = min(float(0.5).sub(abs(uv().x.sub(0.5))), float(0.5).sub(abs(uv().y.sub(0.5))));
  const hem = float(1).sub(smoothstep(0.008, 0.024, edgeDistance));
  const base = printNode.rgb;
  const printed = mix(base, base.mul(0.7).add(vec3(0.02, 0.015, 0.01)), hem.mul(0.75));

  // Color mode: top side green, bottom side red. A custom print replaces both
  // and is darkened underneath. The border always has its own color.
  const colorMode = uniform(0);
  const customPrint = uniform(0);
  const borderColor = uniform(new THREE.Color(BORDER_COLOR));
  const topSide = attribute<'float'>('clothSide', 'float').greaterThan(0).toFloat();
  const plain = mix(uniform(new THREE.Color('#c62828')), uniform(new THREE.Color('#1f8a3b')), topSide);
  const shaded = base.mul(mix(float(0.35), float(1), topSide));
  // Width in UV units; the border stays soft over about one pixel.
  const borderWidth = uniform(SETTINGS.borderMm.default / 1000 / CLOTH_SIZE);
  const borderSoftness = fwidth(edgeDistance).mul(0.5);
  const border = float(1)
    .sub(smoothstep(borderWidth.sub(borderSoftness), borderWidth.add(borderSoftness), edgeDistance))
    .mul(borderWidth.greaterThan(0).toFloat());
  material.colorNode = mix(printed, mix(mix(plain, shaded, customPrint), borderColor, border), colorMode);

  // Sheen in the color of the cloth; a bluish one would gray out the shadows.
  const sheenAmount = uniform(0);
  material.sheenNode = material.colorNode.mul(sheenAmount);

  // The side wall is only as high as the cloth is thick, and its UVs have no extent
  // there. The silk gloss would turn that into white seams,
  // so it is matte.
  const wallMaterial = new MeshLambertNodeMaterial({ side: THREE.DoubleSide, flatShading: true });
  wallMaterial.colorNode = material.colorNode;

  const setSheen = (value: number) => {
    sheenAmount.value = Math.min(1, value * 0.3);
    material.specularIntensity = value * 0.75;
  };
  setSheen(sheen);

  return {
    material,
    wallMaterial,
    setSheen,
    /** Hides the streaks while the cloth is baked. */
    setBaked(on: boolean): void {
      streakStrength.value = on ? 0 : 1;
    },
    setGloss(warpGloss: number, weftGloss: number, irregularity: number): void {
      warpGlossUniform.value = warpGloss;
      weftGlossUniform.value = weftGloss;
      irregularityUniform.value = irregularity;
    },
    setColorMode(on: boolean): void {
      colorMode.value = on ? 1 : 0;
    },
    setBorder(borderMm: number): void {
      borderWidth.value = borderMm / 1000 / CLOTH_SIZE;
    },
    setBorderColor(color: string): void {
      borderColor.value.set(color);
    },
    /** `custom` is false for the default print. */
    setPrint(texture: THREE.Texture, custom = true): void {
      customPrint.value = custom ? 1 : 0;
      printNode.value.dispose();
      printNode.value = texture;
    },
  };
}
