import type * as THREE from 'three';
import { RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { builtinAOContext, mrt, normalView, packNormalToRGB, pass, sample, renderOutput, screenUV, unpackRGBToNormal } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { WORLD_SCALE } from '../sim/cloth';

/**
 * Renders the scene with ambient occlusion (folds and contact areas get less ambient
 * light) and anti-aliasing: multisampling, supersampling and SMAA.
 */
export function createPipeline(renderer: WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  // Depth and normals first. Without multisampling, the occlusion can read them.
  const prepass = pass(scene, camera, { samples: 0 });
  prepass.transparent = false;
  prepass.setMRT(mrt({ output: packNormalToRGB(normalView) }));
  const normals = sample((uv) => unpackRGBToNormal(prepass.getTextureNode().sample(uv).rgb));

  const occlusion = ao(prepass.getTextureNode('depth'), normals, camera);
  occlusion.resolutionScale = 0.5;
  occlusion.radius.value = 0.5 * WORLD_SCALE;
  occlusion.thickness.value = 0.5 * WORLD_SCALE;
  occlusion.scale.value = 1.5;

  // The color pass applies it to ambient and reflected light only, not to the lamps.
  const color = pass(scene, camera);
  color.contextNode = builtinAOContext(occlusion.getTextureNode().sample(screenUV).r);

  // Supersampling: multisampling only smooths outlines, this also calms the gloss and
  // fine details. Screens with few pixels get more of it.
  color.setResolutionScale(Math.max(1.25, 2 / renderer.getPixelRatio()));

  // SMAA smooths what is left; it works on the finished, tone mapped image.
  const pipeline = new RenderPipeline(renderer, smaa(renderOutput(color)));
  pipeline.outputColorTransform = false;
  return pipeline;
}
