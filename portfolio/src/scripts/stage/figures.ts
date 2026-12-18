// Figuras animadas del hero (datos de asset-pipeline/generate-figures.mjs): de
// cada modelo, 16 384 puntos de su superficie y las matrices de sus huesos por
// fotograma. En cada fotograma se interpolan las matrices (unas decenas, en la
// CPU) y un pase de GPU coloca los puntos; la simulación solo tiene que
// seguirlos. Sin DOM: corre en el worker.
import * as THREE from 'three';
import { poseFragment, simVertex } from './shaders';

type Meta = {
  samples: number;
  bones: number;
  frames: number;
  fps: number;
  hold: number;
  paletteScale: number;
  /** 0–1: cuánto viajan las partículas con su punto (movimientos rápidos). */
  carry?: number;
};

export type Figure = {
  meta: Meta;
  rest: THREE.DataTexture;
  normals: THREE.DataTexture;
  joints: THREE.DataTexture;
  weights: THREE.DataTexture;
  /** Int16, fotogramas × huesos × 12. */
  frames: Int16Array;
  /** Matrices del instante actual (textura de 3 × huesos). */
  palette: THREE.DataTexture;
};

function dataTexture(data: Float32Array, width: number, height: number) {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export async function loadFigure(url: string): Promise<Figure> {
  const [metaResponse, dataResponse] = await Promise.all([fetch(`${url}.json`), fetch(`${url}.gzbin`)]);
  if (!metaResponse.ok || !dataResponse.ok) throw new Error(`No se pudo cargar ${url}`);
  const meta = (await metaResponse.json()) as Meta;
  const stream = dataResponse.body!.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();

  const { samples, bones, frames, paletteScale } = meta;
  const side = Math.sqrt(samples);
  const positions = new Int16Array(buffer, 0, samples * 3);
  const normalTone = new Uint8Array(buffer, samples * 6, samples * 4);
  const normal = new Int8Array(buffer, samples * 6, samples * 4);
  const joint = new Uint8Array(buffer, samples * 10, samples * 4);
  const weight = new Uint8Array(buffer, samples * 14, samples * 4);

  const rest = new Float32Array(samples * 4);
  const normals = new Float32Array(samples * 4);
  const weights = new Float32Array(samples * 4);
  for (let i = 0; i < samples; i++) {
    for (let k = 0; k < 3; k++) {
      rest[i * 4 + k] = positions[i * 3 + k] / 32767;
      normals[i * 4 + k] = normal[i * 4 + k] / 127;
    }
    rest[i * 4 + 3] = normalTone[i * 4 + 3] / 255;
    const sum = weight[i * 4] + weight[i * 4 + 1] + weight[i * 4 + 2] + weight[i * 4 + 3] || 1;
    for (let k = 0; k < 4; k++) weights[i * 4 + k] = weight[i * 4 + k] / sum;
  }

  const stored = new Int16Array(buffer, samples * 18, frames * bones * 12);
  const current = new Float32Array(bones * 12);
  for (let i = 0; i < current.length; i++) current[i] = stored[i] / paletteScale;

  return {
    meta,
    rest: dataTexture(rest, side, side),
    normals: dataTexture(normals, side, side),
    joints: dataTexture(Float32Array.from(joint), side, side),
    weights: dataTexture(weights, side, side),
    frames: stored,
    palette: dataTexture(current, 3, bones),
  };
}

/** Pase que escribe los puntos (xyz + tono) y normales de la figura actual. */
export function createPoser(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: simVertex,
    fragmentShader: poseFragment,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tRest: { value: null },
      tRestNormal: { value: null },
      tJoints: { value: null },
      tWeights: { value: null },
      tPalette: { value: null },
    },
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  // Dos destinos que se alternan: así queda a mano la pose del fotograma anterior.
  const targets = [0, 1].map(
    () =>
      new THREE.WebGLRenderTarget(128, 128, {
        count: 2,
        type: THREE.FloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: false,
      }),
  );
  let current = 0;
  let last: { figure: Figure; time: number } | null = null;

  return {
    update(figure: Figure, time: number) {
      const { bones, frames, fps, paletteScale } = figure.meta;
      const at = (time * fps) % frames;
      const from = Math.floor(at);
      const blend = at - from;
      const to = (from + 1) % frames;
      const stride = bones * 12;
      const data = figure.palette.image.data as Float32Array;
      for (let i = 0; i < stride; i++) {
        const a = figure.frames[from * stride + i];
        data[i] = (a + (figure.frames[to * stride + i] - a) * blend) / paletteScale;
      }
      figure.palette.needsUpdate = true;

      const u = material.uniforms;
      u.tRest.value = figure.rest;
      u.tRestNormal.value = figure.normals;
      u.tJoints.value = figure.joints;
      u.tWeights.value = figure.weights;
      u.tPalette.value = figure.palette;
      const before = current;
      current = 1 - current;
      renderer.setRenderTarget(targets[current]);
      renderer.render(scene, camera);

      // Sin fotograma anterior (otra figura, o el clip ha vuelto a empezar) no
      // hay desplazamiento que arrastrar.
      const loop = (seconds: number) => Math.floor((seconds * fps) / frames);
      const continuous = last?.figure === figure && time >= last.time && loop(time) === loop(last.time);
      last = { figure, time };
      const [positions, normals] = targets[current].textures;
      return { positions, normals, previous: targets[continuous ? before : current].textures[0] };
    },
  };
}
