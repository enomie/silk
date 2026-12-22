import { StorageBufferAttribute, type WebGPURenderer } from 'three/webgpu';
import { createCloth, limitGrab, movePins, addPin, removePin, releaseAllPins, rotatePins, type Cloth, type Preset, MAX_STRETCH, clampRadiusInNodes } from '../sim/cloth';
import type { Command } from '../sim/commands';
import { approach, type GrabTarget } from '../sim/grab';
import { SETTINGS, type Settings } from '../settings';
import shader from './cloth.wgsl?raw';

/** Seconds per simulation step (240 Hz), like STEP in the shader. */
const STEP_SECONDS = 1 / 240;
const MAX_STEPS = 8;
/**
 * Drag of air on the cloth per meter: 0.5 * air density (1.2 kg/m^3) * drag coefficient (1.2,
 * a flat plate) / areal density of silk (0.06 kg/m^2). A flat cloth falls at about
 * sqrt(gravity / AIR_DRAG) = 0.9 m/s. Node area and mass cancel, so it holds at every resolution.
 */
const AIR_DRAG = 12;
/**
 * Share of an edge's error that one pass corrects (before the relaxation of the shader).
 * These are fractions per iteration, not material constants: they depend on the number of
 * passes and, for bending, on the resolution, until the solver changes (see docs/physics-fix-plan.md).
 * The values are what the old viscosity slider gave at its default.
 */
const STRETCH_STIFFNESS = 0.93;
const SHEAR_STIFFNESS = 0.53;
const BEND_STIFFNESS = 0.0955;
/** Extra bend stiffness at the maximum thickness. */
const MAX_STIFFENING = 0.25;
/** Coulomb friction coefficient between the cloth and the terrain. */
const FLOOR_FRICTION = 0.5;
/**
 * How fast a grab may pull, in multiples of the travel cap of the other nodes (half the
 * collision distance per step, see integrate). Faster, and the cloth behind cannot keep up
 * and is torn long; slower, and the cloth trails the pointer more.
 */
const GRAB_SPEED = 2;
const MAX_TETHERS = 8;
/** Passes of the hard stretch limit per step; must be even. */
const LIMIT_PASSES = 8;
/** Triangles remembered per node, matches CONTACTS in the shader. */
const CONTACTS = 16;
const MAX_BUCKETS = 1 << 17;
const UNIFORMS_BYTES = 128;
/** Position of stepsLeft in the uniforms. */
const STEPS_LEFT_BYTES = 112;
const PASSES = ['integrate', 'solve', 'limit', 'insert', 'allocate', 'scatter', 'find', 'collide', 'finalize', 'damp', 'normals'] as const;
type Pass = (typeof PASSES)[number];

interface GrabMember {
  node: number;
  weight: number;
  /** Position of the member relative to the grabbed node, so the area keeps its shape. */
  offset: number[];
}

interface Buffers {
  cloth: Cloth;
  positionAttribute: StorageBufferAttribute;
  normalAttribute: StorageBufferAttribute;
  pinTargets: GPUBuffer;
  hashGrid: GPUBuffer;
  bucketCount: number;
  staging: GPUBuffer;
  ownedBuffers: GPUBuffer[];
  /** Created on the first `readPositions`; the probe reads positions fresh instead of through `staging`. */
  probeStaging?: GPUBuffer;
  /** Bind groups per direction: A to B, B to A, A to normals. */
  aToB: GPUBindGroup;
  bToA: GPUBindGroup;
  aToNormals: GPUBindGroup;
  /** Ping-pong buffer A: holds the positions after each step. */
  bufferA: GPUBuffer;
  /** Ping-pong buffer B and the positions of the previous step. */
  bufferB: GPUBuffer;
  previous: GPUBuffer;
  reading: boolean;
}

/** Cloth simulation in WebGPU compute. The CPU only keeps a copy for pins and hit tests. */
export async function createSimulation(renderer: WebGPURenderer) {
  // Share the renderer's device so that it can draw the buffers directly.
  const backend = renderer.backend as unknown as {
    device: GPUDevice;
    createStorageAttribute(attribute: StorageBufferAttribute): void;
    get(attribute: StorageBufferAttribute): { buffer: GPUBuffer };
  };
  const { device } = backend;
  const module = device.createShaderModule({ code: `const MAX_STRETCH: f32 = ${MAX_STRETCH};\n${shader}` });
  const types: GPUBufferBindingType[] = ['uniform', 'read-only-storage', 'storage', 'storage', 'read-only-storage', 'storage', 'storage'];
  const layout = device.createBindGroupLayout({
    entries: types.map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })),
  });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const pipelines = Object.fromEntries(
    await Promise.all(
      PASSES.map(async (entryPoint) => [
        entryPoint,
        await device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint } }),
      ]),
    ),
  ) as Record<Pass, GPUComputePipeline>;
  // Levels, from far to near. A level is used while its stride is at most resolution / 32,
  // so the largest resolution (512) needs stride 16 at most.
  const levels = await Promise.all(
    [16, 8, 4, 2].map(async (stride) => ({
      stride,
      pipeline: await device.createComputePipelineAsync({
        layout: pipelineLayout,
        compute: { module, entryPoint: 'coarse', constants: { STRIDE: stride } },
      }),
    })),
  );

  const uniforms = device.createBuffer({ size: UNIFORMS_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const floats = new Float32Array(UNIFORMS_BYTES / 4);
  const uints = new Uint32Array(floats.buffer);

  // 1 to MAX_STEPS, copied into the uniforms before each step.
  const stepCounts = device.createBuffer({ size: MAX_STEPS * 4, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(stepCounts, 0, new Float32Array(Array.from({ length: MAX_STEPS }, (_, n) => n + 1)));
  /**
   * Clamp nodes pinned since the last read back. The CPU copy lags behind, so the GPU holds them
   * where they are until their position has arrived.
   */
  const holding = new Set<number>();
  /** Simulated and elapsed seconds of the current measuring window, and the last result. */
  let measured = { simulated: 0, elapsed: 0 };
  let speed = 1;

  let current: Buffers | undefined;
  let tethers: number[] = [];
  let pinNodes: number[] = [];
  /** 1 for every node in a clamp; the CPU decides where it is. */
  let clamped = new Uint8Array(0);
  let pinTargetData = new Float32Array(0);
  let grabMembers: GrabMember[] = [];
  let grabbedNode = -1;
  /** Where the grab pulls to now; it follows the grab target at a limited speed. */
  let grabPoint: number[] = [];
  let time = 0;
  let accumulator = 0;
  let steps = 0;
  let busy = false;
  /** Resolves when the GPU has finished the last submitted work. */
  let lastWork: Promise<void> = Promise.resolve();
  /** While the probe measures, the render loop must not advance the simulation. */
  let exclusive = false;
  let probeCall = false;

  function uploadPinTargets(): void {
    const { cloth, pinTargets } = current!;
    pinTargetData = new Float32Array(cloth.pinFlags.length * 4);
    const data = pinTargetData;
    pinNodes = [...cloth.clamps.keys()];
    clamped = new Uint8Array(cloth.pinFlags.length);
    for (const node of [...cloth.clamps.values()].flat()) {
      clamped[node] = 1;
      data.set(cloth.positions.subarray(node * 3, node * 3 + 3), node * 4);
      data[node * 4 + 3] = holding.has(node) ? 2 : 1;
    }
    device.queue.writeBuffer(pinTargets, 0, data);
    // At most MAX_TETHERS pins limit the reach, spread evenly over all pins.
    const tetherStride = Math.max(1, Math.ceil(pinNodes.length / MAX_TETHERS));
    // A pin that is still held has no known position to measure from.
    tethers = pinNodes.filter((node, index) => index % tetherStride === 0 && !holding.has(node));
  }

  /** The grab area keeps its shape and fades out softly. Radius in meters, softness 0..1. */
  function buildGrabArea(centerNode: number, radius: number, softness: number): void {
    const { resolution, spacing, positions } = current!.cloth;
    const reach = Math.ceil(radius / spacing);
    const centerRow = Math.floor(centerNode / resolution);
    const centerColumn = centerNode % resolution;
    grabMembers = [];
    for (let row = Math.max(0, centerRow - reach); row <= Math.min(resolution - 1, centerRow + reach); row++) {
      for (let column = Math.max(0, centerColumn - reach); column <= Math.min(resolution - 1, centerColumn + reach); column++) {
        const distance = (Math.hypot(row - centerRow, column - centerColumn) * spacing) / radius;
        const node = row * resolution + column;
        if (distance >= 1 || clamped[node]) continue;
        const offset = [0, 1, 2].map((axis) => positions[node * 3 + axis]! - positions[centerNode * 3 + axis]!);
        // Full weight inside, the outer part fades out.
        const fade = softness > 0 ? Math.min(1, (1 - distance) / softness) : 1;
        grabMembers.push({ node, weight: fade * fade * (3 - 2 * fade), offset });
      }
    }
  }

  function applyGrab(settings: Settings, grabTarget: GrabTarget | undefined, dueSteps: number): void {
    if ((grabTarget?.node ?? -1) !== grabbedNode) {
      for (const { node } of grabMembers) if (!clamped[node]) pinTargetData.fill(0, node * 4, node * 4 + 4);
      grabMembers = [];
      grabbedNode = grabTarget?.node ?? -1;
      grabPoint = [...current!.cloth.positions.subarray(grabbedNode * 3, grabbedNode * 3 + 3)];
      // Settings are in centimeters and percent; the grab area works in meters and 0..1.
      if (grabTarget) buildGrabArea(grabTarget.node, settings.grabRadiusCm / 100, settings.grabSoftnessPercent / 100);
      else device.queue.writeBuffer(current!.pinTargets, 0, pinTargetData);
    }
    if (!grabTarget) return;
    const collisionDistance = settings.thicknessMm / 1000 + current!.cloth.spacing * (settings.clearancePercent / 100);
    grabPoint = approach(grabPoint, [grabTarget.x, grabTarget.y, grabTarget.z], GRAB_SPEED * 0.5 * collisionDistance * dueSteps);
    const target = limitGrab(current!.cloth, grabPoint, grabMembers, tethers);
    for (const { node, weight, offset } of grabMembers) {
      // A negative w marks a grabbed node; its magnitude is the weight.
      pinTargetData.set([...target.map((value, axis) => value + offset[axis]!), -weight], node * 4);
    }
    device.queue.writeBuffer(current!.pinTargets, 0, pinTargetData);
  }

  /** `noise` is the random start height of the nodes, a fraction of the spacing. */
  function build(resolution: number, preset: Preset, noise = 0): Buffers {
    const previousBuffers = current;
    previousBuffers?.ownedBuffers.forEach((buffer) => buffer.destroy());

    const cloth = createCloth(resolution, preset, noise);
    const nodeCount = resolution * resolution;
    const byteSize = nodeCount * 16;
    const start = new Float32Array(nodeCount * 4);
    for (let node = 0; node < nodeCount; node++) start.set(cloth.positions.subarray(node * 3, node * 3 + 3), node * 4);

    const positionAttribute = new StorageBufferAttribute(start, 4);
    const normalAttribute = new StorageBufferAttribute(new Float32Array(nodeCount * 4), 4);
    backend.createStorageAttribute(positionAttribute);
    backend.createStorageAttribute(normalAttribute);
    const bufferA = backend.get(positionAttribute).buffer;
    const normalsBuffer = backend.get(normalAttribute).buffer;

    const ownedBuffers: GPUBuffer[] = [];
    const createOwned = (bytes: number, usage: number) => {
      const created = device.createBuffer({ size: bytes, usage });
      ownedBuffers.push(created);
      return created;
    };
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const bufferB = createOwned(byteSize, storage | GPUBufferUsage.COPY_SRC);
    const previousBuffer = createOwned(byteSize, storage);
    const pinTargets = createOwned(byteSize, storage);
    let bucketCount = 1024;
    // Capped, otherwise the hash grid exceeds the GPU's buffer limit at 512².
    while (bucketCount < nodeCount * 2 && bucketCount < MAX_BUCKETS) bucketCount *= 2;
    // Count and start per bucket, one entry per quad (at most one per node), and the fill cursor.
    const hashGrid = createOwned((2 * bucketCount + nodeCount + 1) * 4, storage);
    const contacts = createOwned(nodeCount * (CONTACTS + 1) * 4, storage);
    const staging = createOwned(byteSize, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    device.queue.writeBuffer(previousBuffer, 0, start);

    // Binding order must match the @binding numbers in cloth.wgsl.
    const createBindGroup = (source: GPUBuffer, destination: GPUBuffer) =>
      device.createBindGroup({
        layout,
        entries: [uniforms, source, destination, previousBuffer, pinTargets, hashGrid, contacts].map((resource, binding) => ({
          binding,
          resource: { buffer: resource },
        })),
      });

    current = {
      cloth, positionAttribute, normalAttribute, pinTargets, hashGrid, bucketCount, staging, ownedBuffers, bufferA, bufferB, previous: previousBuffer,
      aToB: createBindGroup(bufferA, bufferB), bToA: createBindGroup(bufferB, bufferA), aToNormals: createBindGroup(bufferA, normalsBuffer),
      reading: false,
    };
    holding.clear();
    uploadPinTargets();
    accumulator = 0;
    grabMembers = [];
    grabbedNode = -1;
    return current;
  }

  function writeUniforms(settings: Settings): void {
    const { cloth } = current!;
    const nodeCount = cloth.resolution * cloth.resolution;
    floats.fill(0);
    // Settings are in UI units; the shader works in meters (one scene unit is one meter).
    const thickness = settings.thicknessMm / 1000;
    const clearance = cloth.spacing * (settings.clearancePercent / 100);
    // Thicker cloth is harder to bend: 0 at the minimum thickness, MAX_STIFFENING at the maximum.
    const { min, max } = SETTINGS.thicknessMm;
    const stiffening = MAX_STIFFENING * ((settings.thicknessMm - min) / (max - min));
    uints[0] = cloth.resolution;
    uints[1] = nodeCount;
    // Thick cloth at a high resolution: a collision mesh of every n-th node is enough as an obstacle.
    const collisionDistance = thickness + clearance;
    // At most resolution - 1: a larger stride would leave no complete quad and disable collision.
    uints[2] = Math.min(cloth.resolution - 1, Math.max(1, Math.floor(collisionDistance / cloth.spacing / 1.5)));
    uints[3] = tethers.length;
    // Order matches spacing..floorFriction in the Uniforms struct.
    floats.set(
      [
        cloth.spacing,
        AIR_DRAG * settings.airDrag,
        settings.gravity,
        settings.wind,
        time,
        STRETCH_STIFFNESS,
        SHEAR_STIFFNESS,
        BEND_STIFFNESS + stiffening,
        settings.terrainRelief,
        (thickness + clearance) * 0.5,
        thickness + clearance,
        FLOOR_FRICTION,
      ],
      4,
    );
    floats[16] = settings.clothFriction;
    floats[17] = settings.internalDamping;
    floats[18] = clampRadiusInNodes(cloth.spacing);
    uints[19] = current!.bucketCount;
    uints.set(tethers, 20);
    device.queue.writeBuffer(uniforms, 0, floats);
  }

  /** `held` are the nodes that were already held when the positions were copied. */
  function readBack(buffers: Buffers, held: readonly number[]): void {
    void buffers.staging.mapAsync(GPUMapMode.READ).then(
      () => {
        // A rebuild replaced these buffers while the read was pending: `clamped` no longer fits them.
        if (buffers !== current) {
          buffers.reading = false;
          return;
        }
        const data = new Float32Array(buffers.staging.getMappedRange());
        const { positions } = buffers.cloth;
        let arrived = false;
        for (const node of held) {
          if (!holding.delete(node)) continue;
          positions.set(data.subarray(node * 4, node * 4 + 3), node * 3);
          arrived = true;
        }
        // Clamped nodes belong to the CPU, an older result must not reset them.
        for (let node = 0; node < clamped.length; node++) {
          if (clamped[node]) continue;
          positions[node * 3] = data[node * 4]!;
          positions[node * 3 + 1] = data[node * 4 + 1]!;
          positions[node * 3 + 2] = data[node * 4 + 2]!;
        }
        buffers.staging.unmap();
        buffers.reading = false;
        if (arrived) uploadPinTargets();
      },
      // The buffer was discarded during a rebuild.
      () => {},
    );
  }

  const api = {
    build,
    /** Steps since the start, for measuring. */
    get steps() {
      return steps;
    },
    get cloth() {
      return current!.cloth;
    },
    get pinNodes() {
      return pinNodes;
    },

    /** Simulated time per elapsed time over the last second, 1 when the GPU keeps up. */
    get speed() {
      return speed;
    },

    apply(command: Command): void {
      const { cloth } = current!;
      const before = new Set([...cloth.clamps.values()].flat());
      // Moved clamps are where the command puts them; there is nothing left to wait for.
      const moved = command.type === 'move' ? command.targets.map(({ node }) => node) : command.type === 'rotate' ? command.nodes : [];
      for (const pinNode of moved) for (const node of cloth.clamps.get(pinNode) ?? []) holding.delete(node);
      if (command.type === 'addPin') addPin(cloth, command.node);
      else if (command.type === 'removePin') removePin(cloth, command.node);
      else if (command.type === 'move') movePins(cloth, command.targets);
      else if (command.type === 'rotate') rotatePins(cloth, command.nodes, command.quaternion);
      else releaseAllPins(cloth);
      const after = new Set([...cloth.clamps.values()].flat());
      for (const node of holding) if (!after.has(node)) holding.delete(node);
      // Nothing has been simulated on a fresh cloth, its CPU copy is exact.
      if (steps > 0) for (const node of after) if (!before.has(node)) holding.add(node);
      uploadPinTargets();
      // The grab area is determined again on the next step.
      grabMembers = [];
      grabbedNode = -1;
    },

    /** Simulates the elapsed time in fixed steps, provided the GPU is free. */
    advance(elapsedSeconds: number, settings: Settings, grabTarget?: GrabTarget): void {
      if (exclusive && !probeCall) return;
      const buffers = current!;
      // A long pause (hidden tab) says nothing about the speed of the GPU.
      if (elapsedSeconds < 0.25) measured.elapsed += elapsedSeconds;
      if (measured.elapsed >= 1) {
        speed = Math.min(1, measured.simulated / measured.elapsed);
        measured = { simulated: 0, elapsed: 0 };
      }
      accumulator = Math.min(accumulator + elapsedSeconds, STEP_SECONDS * MAX_STEPS);
      const dueSteps = Math.floor(accumulator / STEP_SECONDS + 1e-6);
      if (busy || dueSteps === 0) return;
      accumulator -= dueSteps * STEP_SECONDS;
      time += dueSteps * STEP_SECONDS;
      measured.simulated += dueSteps * STEP_SECONDS;
      writeUniforms(settings);
      applyGrab(settings, grabTarget, dueSteps);

      const nodeCount = buffers.cloth.resolution * buffers.cloth.resolution;
      const groups = Math.ceil(nodeCount / 64);
      const encoder = device.createCommandEncoder();
      let pass = encoder.beginComputePass();
      const activeLevels = levels.filter(({ stride }) => stride <= buffers.cloth.resolution / 32);
      const run = (name: Pass | GPUComputePipeline, bindGroup: GPUBindGroup, workgroups = groups) => {
        pass.setPipeline(typeof name === 'string' ? pipelines[name] : name);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(workgroups);
      };

      for (let due = 0; due < dueSteps; due++) {
        // The contact search is expensive and only runs every fourth step (60 Hz).
        const search = steps++ % 4 === 0;
        pass.end();
        encoder.copyBufferToBuffer(stepCounts, (dueSteps - due - 1) * 4, uniforms, STEPS_LEFT_BYTES, 4);
        pass = encoder.beginComputePass();
        run('integrate', buffers.aToB);
        // One pass per level. With an odd number the finest runs twice,
        // so that the result ends up in B again.
        const sequence = activeLevels.length % 2 ? [...activeLevels, activeLevels.at(-1)!] : activeLevels;
        sequence.forEach(({ pipeline }, index) => run(pipeline, index % 2 ? buffers.aToB : buffers.bToA));
        // The direction alternates; the result must be in B before finalize.
        run('solve', buffers.bToA);
        run('solve', buffers.aToB);
        run('solve', buffers.bToA);
        // Hard stretch limit; an even number of passes keeps the result in A.
        for (let pass = 0; pass < LIMIT_PASSES / 2; pass += 2) {
          run('limit', buffers.aToB);
          run('limit', buffers.bToA);
        }
        if (search) {
          pass.end();
          // The bucket counts at the start and the cursor at the end.
          encoder.clearBuffer(buffers.hashGrid, 0, buffers.bucketCount * 4);
          encoder.clearBuffer(buffers.hashGrid, buffers.hashGrid.size - 4, 4);
          pass = encoder.beginComputePass();
          run('insert', buffers.aToB);
          run('allocate', buffers.aToB, Math.ceil(buffers.bucketCount / 64));
          run('scatter', buffers.aToB);
          run('find', buffers.aToB);
        }
        run('collide', buffers.aToB);
        run('finalize', buffers.bToA);
        // Hard stretch limit; an even number of passes keeps the result in A.
        for (let pass = 0; pass < LIMIT_PASSES / 2; pass += 2) {
          run('limit', buffers.aToB);
          run('limit', buffers.bToA);
        }
        if (settings.internalDamping > 0) {
          // B is free until the next step; it takes the damped previous positions.
          run('damp', buffers.aToB);
          pass.end();
          encoder.copyBufferToBuffer(buffers.bufferB, 0, buffers.previous, 0, nodeCount * 16);
          pass = encoder.beginComputePass();
        }
      }
      run('normals', buffers.aToNormals);
      pass.end();

      const read = !buffers.reading;
      if (read) {
        buffers.reading = true;
        encoder.copyBufferToBuffer(buffers.bufferA, 0, buffers.staging, 0, nodeCount * 16);
      }
      device.queue.submit([encoder.finish()]);
      if (read) readBack(buffers, [...holding]);
      busy = true;
      lastWork = device.queue.onSubmittedWorkDone().then(() => {
        busy = false;
      });
    },

    /** For the probe: hands the stepping to the caller (true) or back to the render loop (false). */
    set exclusive(on: boolean) {
      exclusive = on;
    },

    /** For the probe: starts the clock at zero so that every run takes the same steps. */
    resetClock(): void {
      steps = 0;
      time = 0;
      accumulator = 0;
    },

    /**
     * For the probe: runs exactly `count` steps and waits until the GPU is done. `grab` is asked
     * before every chunk of `chunk` steps (a frame) for the grab target, like the render loop does.
     */
    async runSteps(count: number, settings: Settings, grab?: (step: number) => GrabTarget | undefined, chunk = MAX_STEPS): Promise<void> {
      let done = 0;
      while (done < count) {
        await lastWork;
        const size = Math.min(chunk, count - done);
        probeCall = true;
        api.advance(size * STEP_SECONDS, settings, grab?.(done));
        probeCall = false;
        done += size;
      }
      await lastWork;
    },

    /** For the probe: puts the cloth into the given shape (xyz per node), at rest. */
    async writePositions(positions: Float32Array): Promise<void> {
      await lastWork;
      const buffers = current!;
      const data = new Float32Array((positions.length / 3) * 4);
      for (let node = 0; node < positions.length / 3; node++) data.set(positions.subarray(node * 3, node * 3 + 3), node * 4);
      device.queue.writeBuffer(buffers.bufferA, 0, data);
      device.queue.writeBuffer(buffers.previous, 0, data);
      buffers.cloth.positions.set(positions);
    },

    /** For the probe: the positions as they are now, xyz per node. */
    async readPositions(): Promise<Float32Array> {
      await lastWork;
      const buffers = current!;
      const nodeCount = buffers.cloth.resolution * buffers.cloth.resolution;
      if (!buffers.probeStaging) {
        buffers.probeStaging = device.createBuffer({ size: nodeCount * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        buffers.ownedBuffers.push(buffers.probeStaging);
      }
      const staging = buffers.probeStaging;
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(buffers.bufferA, 0, staging, 0, nodeCount * 16);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(staging.getMappedRange());
      const positions = new Float32Array(nodeCount * 3);
      for (let node = 0; node < nodeCount; node++) {
        positions[node * 3] = data[node * 4]!;
        positions[node * 3 + 1] = data[node * 4 + 1]!;
        positions[node * 3 + 2] = data[node * 4 + 2]!;
      }
      staging.unmap();
      return positions;
    },
  };
  return api;
}

export type Simulation = Awaited<ReturnType<typeof createSimulation>>;
