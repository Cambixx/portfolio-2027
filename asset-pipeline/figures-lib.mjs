// Lee un GLB animado y permite preguntar dónde está cada punto de su superficie
// en cualquier instante. Lo usan generate-figures.mjs (datos de la web) y las
// vistas previas. Las texturas se ignoran: las figuras son partículas.
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { Matrix3, Matrix4, Quaternion, Vector3 } from '../portfolio/node_modules/three/build/three.core.js';

/**
 * Lee un GLB. Los materiales antiguos de specular-glossiness (lo exporta así
 * Sketchfab en algunos modelos de Mixamo) se pasan a metallic-roughness: su
 * color difuso pasa a ser el color base, que es lo único que usamos.
 */
export async function readDocument(path) {
  const glb = readFileSync(path);
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
  const NAME = 'KHR_materials_pbrSpecularGlossiness';
  if (!json.extensionsUsed?.includes(NAME)) return new NodeIO().readBinary(new Uint8Array(glb));
  for (const material of json.materials ?? []) {
    const old = material.extensions?.[NAME];
    if (!old) continue;
    material.pbrMetallicRoughness = {
      baseColorFactor: old.diffuseFactor ?? [1, 1, 1, 1],
      ...(old.diffuseTexture && { baseColorTexture: old.diffuseTexture }),
      metallicFactor: 0,
      roughnessFactor: 1,
    };
    delete material.extensions[NAME];
  }
  const drop = (list) => list?.filter((name) => name !== NAME);
  json.extensionsUsed = drop(json.extensionsUsed);
  json.extensionsRequired = drop(json.extensionsRequired);
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + jsonLength);
  const header = Buffer.alloc(20);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + text.length + rest.length, 8);
  header.writeUInt32LE(text.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16); // JSON
  return new NodeIO().readBinary(new Uint8Array(Buffer.concat([header, text, rest])));
}

export async function loadModel(path, { skipMesh, skipMaterial } = {}) {
  const doc = await readDocument(path);
  const root = doc.getRoot();
  const nodes = root.listNodes();
  const parent = new Map();
  for (const node of nodes) for (const child of node.listChildren()) parent.set(child, node);

  // "Huesos" de la paleta: las articulaciones de cada piel y, para las mallas
  // rígidas (sin piel), su propio nodo.
  const bones = [];
  const boneIndex = new Map();
  const addBone = (node, inverseBind, key) => {
    if (!boneIndex.has(key)) {
      boneIndex.set(key, bones.length);
      bones.push({ node, inverseBind });
    }
    return boneIndex.get(key);
  };

  const triangles = [];
  const vertices = [];
  const parts = []; // una por primitiva: qué vértices y triángulos son suyos
  for (const node of nodes) {
    const mesh = node.getMesh();
    if (!mesh || skipMesh?.(mesh.getName() || node.getName() || '')) continue;
    const skin = node.getSkin();
    let jointBones = null;
    if (skin) {
      const ibm = skin.getInverseBindMatrices();
      jointBones = skin.listJoints().map((joint, i) => {
        const matrix = new Matrix4();
        if (ibm) matrix.fromArray(ibm.getElement(i, []));
        return addBone(joint, matrix, `${root.listSkins().indexOf(skin)}:${i}`);
      });
    }
    const rigidBone = skin ? -1 : addBone(node, new Matrix4(), `n:${nodes.indexOf(node)}`);

    for (const prim of mesh.listPrimitives()) {
      if (skipMaterial?.(prim.getMaterial())) continue;
      const position = prim.getAttribute('POSITION');
      const normal = prim.getAttribute('NORMAL');
      const joints = prim.getAttribute('JOINTS_0');
      const weights = prim.getAttribute('WEIGHTS_0');
      const base = vertices.length;
      const part = { node, material: prim.getMaterial(), start: base, count: position.getCount(), firstTriangle: triangles.length };
      // Animación por "morph targets": desplazamientos de cada vértice.
      const targets = prim.listTargets();
      part.morph = targets.length
        ? {
            positions: targets.map((target) => target.getAttribute('POSITION')?.getArray()),
            normals: targets.map((target) => target.getAttribute('NORMAL')?.getArray()),
          }
        : null;
      parts.push(part);
      for (let i = 0; i < position.getCount(); i++) {
        const v = {
          p: new Vector3().fromArray(position.getElement(i, [])),
          n: normal ? new Vector3().fromArray(normal.getElement(i, [])) : new Vector3(0, 0, 1),
          j: [rigidBone, rigidBone, rigidBone, rigidBone],
          w: [1, 0, 0, 0],
        };
        if (skin) {
          const j = joints.getElement(i, []);
          const w = weights.getElement(i, []);
          const sum = w[0] + w[1] + w[2] + w[3] || 1;
          v.j = j.map((index) => jointBones[index]);
          v.w = w.map((value) => value / sum);
        }
        vertices.push(v);
      }
      const indices = prim.getIndices();
      const count = indices ? indices.getCount() : position.getCount();
      for (let i = 0; i < count; i += 3) {
        triangles.push([0, 1, 2].map((k) => base + (indices ? indices.getScalar(i + k) : i + k)));
      }
      part.triangles = triangles.length - part.firstTriangle;
    }
  }

  const animations = root.listAnimations().map((animation) => ({
    name: animation.getName(),
    channels: animation.listChannels().map((channel) => {
      const sampler = channel.getSampler();
      const input = sampler.getInput();
      const output = sampler.getOutput();
      return {
        node: channel.getTargetNode(),
        path: channel.getTargetPath(),
        interpolation: sampler.getInterpolation(),
        times: Array.from({ length: input.getCount() }, (_, i) => input.getScalar(i)),
        values: Array.from({ length: output.getCount() }, (_, i) => output.getElement(i, [])),
      };
    }),
  }));

  return { nodes, parent, bones, vertices, triangles, animations, parts };
}

/** Pesos de los morph targets de un nodo en el instante `t`. */
function morphWeights(animation, node, targets, t) {
  const channel = animation.channels.find((c) => c.node === node && c.path === 'weights');
  if (!channel) return new Array(targets).fill(0);
  const { times, values } = channel;
  const last = times.length - 1;
  let i = 0;
  while (i < last && times[i + 1] < t) i++;
  const next = Math.min(i + 1, last);
  const a = next === i ? 0 : Math.min(1, Math.max(0, (t - times[i]) / (times[next] - times[i])));
  return Array.from({ length: targets }, (_, k) => values[i * targets + k][0] * (1 - a) + values[next * targets + k][0] * a);
}

/** Posición y normal (en el espacio de su malla) de cada vértice en `t`. */
export function deform(model, animation, t) {
  const p = model.vertices.map((v) => v.p);
  const n = model.vertices.map((v) => v.n);
  for (const part of model.parts) {
    if (!part.morph) continue;
    const { positions, normals } = part.morph;
    const active = morphWeights(animation, part.node, positions.length, t)
      .map((weight, target) => ({ weight, target }))
      .filter((m) => Math.abs(m.weight) > 1e-5);
    for (let i = 0; i < part.count; i++) {
      const at = part.start + i;
      const position = model.vertices[at].p.clone();
      const normal = model.vertices[at].n.clone();
      for (const { weight, target } of active) {
        const d = positions[target];
        if (d) position.set(position.x + d[i * 3] * weight, position.y + d[i * 3 + 1] * weight, position.z + d[i * 3 + 2] * weight);
        const e = normals[target];
        if (e) normal.set(normal.x + e[i * 3] * weight, normal.y + e[i * 3 + 1] * weight, normal.z + e[i * 3 + 2] * weight);
      }
      p[at] = position;
      n[at] = normal.normalize();
    }
  }
  return { p, n };
}

export const duration = (animation) => Math.max(...animation.channels.map((c) => c.times[c.times.length - 1]));

function sample(channel, t) {
  const { times, values, interpolation } = channel;
  const cubic = interpolation === 'CUBICSPLINE';
  const value = (i) => (cubic ? values[i * 3 + 1] : values[i]);
  if (t <= times[0]) return value(0);
  const last = times.length - 1;
  if (t >= times[last]) return value(last);
  let i = 0;
  while (times[i + 1] < t) i++;
  if (interpolation === 'STEP') return value(i);
  const a = (t - times[i]) / (times[i + 1] - times[i]);
  const from = value(i);
  const to = value(i + 1);
  if (channel.path === 'rotation') {
    return new Quaternion().fromArray(from).slerp(new Quaternion().fromArray(to), a).toArray();
  }
  return from.map((v, k) => v + (to[k] - v) * a);
}

/** Matriz de cada hueso (mundo × inversa de enlace) en el instante `t`. */
export function pose(model, animation, t) {
  const local = new Map();
  if (animation) {
    for (const channel of animation.channels) {
      if (!channel.node || channel.path === 'weights') continue;
      if (!local.has(channel.node)) local.set(channel.node, {});
      local.get(channel.node)[channel.path] = sample(channel, t);
    }
  }
  const world = new Map();
  const worldOf = (node) => {
    if (world.has(node)) return world.get(node);
    const o = local.get(node) ?? {};
    const matrix = new Matrix4().compose(
      new Vector3().fromArray(o.translation ?? node.getTranslation()),
      new Quaternion().fromArray(o.rotation ?? node.getRotation()).normalize(),
      new Vector3().fromArray(o.scale ?? node.getScale()),
    );
    const up = model.parent.get(node);
    if (up) matrix.premultiply(worldOf(up));
    world.set(node, matrix);
    return matrix;
  };
  return model.bones.map((bone) => new Matrix4().multiplyMatrices(worldOf(bone.node), bone.inverseBind));
}

/** Generador pseudoaleatorio fijo, para que cada ejecución dé los mismos datos. */
export function random(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `count` puntos repartidos por igual sobre la superficie (según el área en la
 * pose de reposo dada), cada uno con su posición, normal, huesos y pesos.
 */
export function sampleSurface(model, restPalette, count, rnd = random(7)) {
  const rest = model.vertices.map((v) => skin(restPalette, v.p, v.j, v.w));
  const areas = [];
  let total = 0;
  const ab = new Vector3();
  const ac = new Vector3();
  for (const [a, b, c] of model.triangles) {
    ab.subVectors(rest[b], rest[a]);
    ac.subVectors(rest[c], rest[a]);
    total += ab.cross(ac).length() * 0.5;
    areas.push(total);
  }
  const samples = [];
  for (let s = 0; s < count; s++) {
    // Estratificado: reparte los puntos sin grumos.
    const target = ((s + rnd()) / count) * total;
    let lo = 0;
    let hi = areas.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (areas[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const tri = model.triangles[lo];
    let u = rnd();
    let v = rnd();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const bary = [1 - u - v, u, v];
    const corners = tri.map((i) => model.vertices[i]);
    const p = new Vector3();
    const n = new Vector3();
    corners.forEach((c, i) => {
      p.addScaledVector(c.p, bary[i]);
      n.addScaledVector(c.n, bary[i]);
    });
    // Pesos del punto: los de sus tres vértices, quedándose con los 4 mayores.
    const influence = new Map();
    corners.forEach((c, i) => c.j.forEach((j, k) => influence.set(j, (influence.get(j) ?? 0) + c.w[k] * bary[i])));
    const top = [...influence].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((acc, [, w]) => acc + w, 0) || 1;
    while (top.length < 4) top.push([top[0][0], 0]);
    samples.push({ p, n: n.normalize(), j: top.map(([j]) => j), w: top.map(([, w]) => w / sum), triangle: lo, bary });
  }
  return samples;
}

const tmp = new Vector3();

export function skin(palette, p, j, w) {
  const out = new Vector3();
  for (let i = 0; i < 4; i++) {
    if (!w[i]) continue;
    out.addScaledVector(tmp.copy(p).applyMatrix4(palette[j[i]]), w[i]);
  }
  return out;
}

export function skinNormal(palette, n, j, w) {
  const out = new Vector3();
  const m = new Matrix3();
  for (let i = 0; i < 4; i++) {
    if (!w[i]) continue;
    out.addScaledVector(tmp.copy(n).applyMatrix3(m.setFromMatrix4(palette[j[i]])), w[i]);
  }
  return out.normalize();
}
