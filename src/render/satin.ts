import type * as THREE from 'three';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import {
  alphaT, anisotropy, anisotropyB, anisotropyT, cameraWorldMatrix, float, mix, normalView, pmremTexture,
  positionViewDirection, roughness, specularColorBlended, vec3, vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';

/** The weft highlight is a little wider than the warp one. */
const WEFT_ROUGHNESS = 1.25;

/** The parts of three's lighting model that get the second highlight added. */
interface LightingModel {
  direct(data: { lightDirection: Node<'vec3'>; lightColor: Node<'vec3'>; reflectedLight: ReflectedLight }, builder: unknown): void;
  indirectSpecular(builder: { context: { reflectedLight: ReflectedLight } }): void;
}
interface ReflectedLight {
  directSpecular: Node<'vec3'>;
  indirectSpecular: Node<'vec3'>;
}

/**
 * Satin has threads in two directions, so it gets two brushed highlights at right
 * angles. Three's anisotropy provides the warp one, this adds the weft one.
 */
export class SatinNodeMaterial extends MeshPhysicalNodeMaterial {
  constructor(
    private readonly environment: THREE.Texture,
    /** Strength of the highlight along the weft, relative to the main one along the warp. */
    private readonly weftGloss: Node<'float'>,
    parameters: ConstructorParameters<typeof MeshPhysicalNodeMaterial>[0],
  ) {
    super(parameters);
  }

  override setupLightingModel(): ReturnType<MeshPhysicalNodeMaterial['setupLightingModel']> {
    const base = super.setupLightingModel();
    const model = base as unknown as LightingModel;
    const direct = model.direct.bind(model);
    const indirectSpecular = model.indirectSpecular.bind(model);

    // Tangent and bitangent swap roles for the weft.
    const rough = roughness.mul(WEFT_ROUGHNESS).clamp(0.05, 1);

    model.direct = (data, builder) => {
      direct(data, builder);
      const { lightDirection: l, lightColor, reflectedLight } = data;
      const v = positionViewDirection;
      const h = l.add(v).normalize();
      const nl = normalView.dot(l).clamp();
      const nv = normalView.dot(v).clamp();
      const ab = rough.pow2();
      const at = alphaT.max(ab);
      // GGX distribution and visibility, as for the warp highlight.
      const a2 = at.mul(ab);
      const f = vec3(ab.mul(anisotropyB.dot(h)), at.mul(anisotropyT.dot(h)), a2.mul(normalView.dot(h).clamp()));
      const d = a2.mul(a2.div(f.dot(f)).pow2()).div(Math.PI);
      const gv = nl.mul(vec3(at.mul(anisotropyB.dot(v)), ab.mul(anisotropyT.dot(v)), nv).length());
      const gl = nv.mul(vec3(at.mul(anisotropyB.dot(l)), ab.mul(anisotropyT.dot(l)), nl).length());
      const visibility = float(0.5).div(gv.add(gl).max(1e-5));
      const fresnel = mix(specularColorBlended, vec3(1), v.dot(h).clamp().oneMinus().pow(5));
      const weftSpecular = fresnel.mul(d).mul(visibility).mul(nl).mul(lightColor).mul(this.weftGloss);
      reflectedLight.directSpecular.addAssign(weftSpecular);
    };

    model.indirectSpecular = (builder) => {
      indirectSpecular(builder);
      // Reflection of the studio, bent along the weft threads.
      const bent = anisotropyT.cross(positionViewDirection).cross(anisotropyT).normalize();
      const strength = anisotropy.mul(rough.oneMinus()).oneMinus().pow2().pow2();
      const normal = mix(bent, normalView, strength).normalize();
      const reflected = positionViewDirection.negate().reflect(normal);
      const direction = cameraWorldMatrix.mul(vec4(reflected, 0)).xyz.normalize();
      const radiance = pmremTexture(this.environment, direction, rough) as unknown as Node<'vec3'>;
      builder.context.reflectedLight.indirectSpecular.addAssign(radiance.mul(specularColorBlended).mul(this.weftGloss));
    };

    return base;
  }
}
