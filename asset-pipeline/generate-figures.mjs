// Convierte los modelos animados de ../modelos en los datos que usa el hero:
// puntos de su superficie (con normal, tono y huesos) y las matrices de los
// huesos en cada fotograma. La GPU recalcula la pose en el navegador, así que
// no se descargan mallas ni texturas.  Uso:  node generate-figures.mjs
//
// Salida (portfolio/public/figures): <nombre>.json y <nombre>.gzbin con
//   posiciones Int16[K*3] · normal+tono [K*4] · huesos [K*4] · pesos [K*4]
//   · paleta Int16[F*H*12] (filas de la matriz 3×4 de cada hueso)
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { Euler, Matrix4, Vector3 } from '../portfolio/node_modules/three/build/three.core.js';
import { duration, loadModel, pose, readDocument, random, sampleSurface, skin, skinNormal } from './figures-lib.mjs';
import { basketScene, isCrown } from './scene-basket.mjs';

const OUT = '../portfolio/public/figures';
const SAMPLES = 16384; // textura de 128×128
const FPS = 20;
const PALETTE_SCALE = 8192; // Int16: rango ±4 unidades de la caja
// Hueco para las figuras dentro de la caja de cristal (1,32 × 0,92 × 0,5).
const FIT = [1.08, 0.74, 0.42];
// Si la profundidad es la que no cabe, se aplana (bajorrelieve) hasta este
// límite antes que encoger toda la figura.
const MIN_DEPTH = 0.6;

/** Cáscara negra de una sola cara: el contorno de estilo dibujo animado. */
function isOutline(material) {
  return !material.getDoubleSided() && material.getBaseColorFactor().slice(0, 3).every((c) => c === 0);
}

const FIGURES = [
  // El mate: su encuadre y sus retoques están en scene-basket.mjs.
  { name: 'baloncesto', file: 'basket.glb', scene: basketScene, skipMaterial: isCrown, hold: 6.2, carry: 1 },
  // El perro se sienta y da la pata.
  { name: 'perro', file: 'dog.glb', clip: /shake/, yaw: 32, pitch: 4, hold: 5.4 },
  // Mini teclado visto desde arriba, con sus teclas pulsándose. Sin el contorno
  // negro de dibujo animado, que es una cáscara que tapa las teclas.
  { name: 'teclado', file: 'keyboard.glb', skipMaterial: isOutline, yaw: -18, pitch: 50, hold: 4.5 },
  // Salsa: desde el segundo 4 (juego de pies y giro), a petición del usuario.
  { name: 'salsa', file: 'salsa-2.glb', skip: /Eyelashes/i, yaw: 18, pitch: 6, hold: 7, start: 4, seconds: 8 },
];

/** Luminancia (0–1) del color de cada triángulo: factor del material × textura. */
async function toneSampler(path, skip, skipMaterial) {
  const doc = await readDocument(path);
  const images = new Map();
  const decode = async (texture) => {
    if (!images.has(texture)) {
      const { data, info } = await sharp(texture.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      images.set(texture, { data, ...info });
    }
    return images.get(texture);
  };
  // Mismo orden de recorrido que loadModel (nodos → primitivas → triángulos).
  const triangles = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || (skip && skip.test(mesh.getName() || node.getName() || ''))) continue;
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial();
      if (skipMaterial?.(material)) continue;
      const factor = material?.getBaseColorFactor() ?? [1, 1, 1, 1];
      const texture = material?.getBaseColorTexture();
      const image = texture ? await decode(texture) : null;
      const uv = prim.getAttribute('TEXCOORD_0');
      const indices = prim.getIndices();
      const count = indices ? indices.getCount() : prim.getAttribute('POSITION').getCount();
      for (let i = 0; i < count; i += 3) {
        const corners = [0, 1, 2].map((k) => (indices ? indices.getScalar(i + k) : i + k));
        triangles.push({ factor, image, uvs: image && uv ? corners.map((c) => uv.getElement(c, [])) : null });
      }
    }
  }
  const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  return (triangle, bary) => {
    const { factor, image, uvs } = triangles[triangle];
    let rgb = [srgb(factor[0]), srgb(factor[1]), srgb(factor[2])];
    if (image && uvs) {
      const wrap = (x) => x - Math.floor(x);
      const u = wrap(uvs[0][0] * bary[0] + uvs[1][0] * bary[1] + uvs[2][0] * bary[2]);
      const v = wrap(uvs[0][1] * bary[0] + uvs[1][1] * bary[1] + uvs[2][1] * bary[2]);
      const x = Math.min(image.width - 1, Math.floor(u * image.width));
      const y = Math.min(image.height - 1, Math.floor(v * image.height));
      const k = (y * image.width + x) * image.channels;
      rgb = rgb.map((c, i) => c * (image.data[k + i] / 255));
    }
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
}

/** Oclusión ambiental aproximada: rayos cortos por una rejilla de la superficie. */
function occlusion(points, dense, size) {
  const cell = size / 90;
  const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const solid = new Set(dense.map((p) => key(p.x, p.y, p.z)));
  const rnd = random(23);
  const directions = Array.from({ length: 24 }, () => {
    const d = new Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
    return d.normalize();
  });
  return points.map(({ p, n }) => {
    let hits = 0;
    let total = 0;
    for (const d of directions) {
      const facing = d.dot(n);
      const ray = facing < 0 ? d.clone().addScaledVector(n, -2 * facing) : d;
      const weight = Math.abs(facing);
      total += weight;
      for (let step = 2; step <= 9; step++) {
        const t = step * cell;
        if (solid.has(key(p.x + ray.x * t, p.y + ray.y * t, p.z + ray.z * t))) {
          hits += weight * (1 - (step - 2) / 9);
          break;
        }
      }
    }
    return hits / (total || 1);
  });
}

/** Un clip tal cual, visto desde un ángulo fijo. */
async function clipScene(config) {
  const path = `../modelos/${config.file}`;
  const model = await loadModel(path, {
    skipMesh: config.skip ? (name) => config.skip.test(name) : undefined,
    skipMaterial: config.skipMaterial,
  });
  const animation = config.clip ? model.animations.find((a) => config.clip.test(a.name)) : model.animations[0];
  const start = config.start ?? 0; // segundo del clip en el que empieza la figura
  const seconds = Math.min(config.seconds ?? Infinity, duration(animation) - start);
  const frames = Math.max(2, Math.round(seconds * FPS));
  const palettes = Array.from({ length: frames }, (_, f) => pose(model, animation, start + (f / frames) * seconds));
  const rest = palettes[0];

  // Puntos de la superficie (guardando triángulo y baricéntricas para el tono).
  const rnd = random(11);
  const samples = sampleSurface(model, rest, SAMPLES, rnd);
  const dense = sampleSurface(model, rest, 90_000, random(5)).map((s) => skin(rest, s.p, s.j, s.w));
  const posed = samples.map((s) => ({ p: skin(rest, s.p, s.j, s.w), n: skinNormal(rest, s.n, s.j, s.w) }));
  // Encuadre: girar a la vista elegida y ajustar el recorrido completo a FIT.
  const view = new Matrix4().makeRotationFromEuler(
    new Euler((config.pitch * Math.PI) / 180, (config.yaw * Math.PI) / 180, 0, 'XYZ'),
  );
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (let f = 0; f < frames; f += 3) {
    for (let i = 0; i < samples.length; i += 4) {
      const s = samples[i];
      const p = skin(palettes[f], s.p, s.j, s.w).applyMatrix4(view);
      min.min(p);
      max.max(p);
    }
  }
  const size = new Vector3().subVectors(max, min);
  const scale = Math.min(FIT[0] / size.x, FIT[1] / size.y, FIT[2] / (size.z * MIN_DEPTH));
  const depthScale = Math.min(scale, FIT[2] / size.z);
  const middle = new Vector3().addVectors(min, max).multiplyScalar(0.5);
  const fit = new Matrix4()
    .makeScale(scale, scale, depthScale)
    .multiply(new Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z))
    .multiply(view);

  return { samples, palettes, fits: palettes.map(() => fit), seconds, posed, dense, label: `clip ${animation.name}` };
}

/** Tono de cada punto: color del modelo (0–1) y sombra de contacto. */
async function shade(config, scene) {
  const { samples, posed, dense } = scene;
  const lo = new Vector3(Infinity, Infinity, Infinity);
  const hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const p of dense) {
    lo.min(p);
    hi.max(p);
  }
  const bounds = new Vector3().subVectors(hi, lo);
  const ao = occlusion(posed, dense, Math.max(bounds.x, bounds.y, bounds.z));
  const tone = await toneSampler(`../modelos/${config.file}`, config.skip, config.skipMaterial);
  const luminance = samples.map((s) => tone(s.triangle, s.bary));
  const sorted = [...luminance].sort((a, b) => a - b);
  const dark = sorted[Math.floor(sorted.length * 0.03)];
  const light = sorted[Math.floor(sorted.length * 0.97)];
  return luminance.map((value, i) => {
    let albedo = light - dark > 0.06 ? Math.min(1, Math.max(0, (value - dark) / (light - dark))) : 1;
    if (scene.tone) albedo = scene.tone(i, albedo);
    return albedo * (1 - 0.75 * Math.min(1, ao[i] * 1.4));
  });
}

async function bake(config) {
  const scene = config.scene
    ? await config.scene(`../modelos/${config.file}`, { samples: SAMPLES, fit: FIT })
    : await clipScene(config);
  const { samples, palettes, fits, seconds } = scene;
  const frames = palettes.length;
  const tones = await shade(config, scene);

  // Posiciones en [-1, 1] (escala uniforme), que la paleta deshace.
  const pLo = new Vector3(Infinity, Infinity, Infinity);
  const pHi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const s of samples) {
    pLo.min(s.p);
    pHi.max(s.p);
  }
  const center = new Vector3().addVectors(pLo, pHi).multiplyScalar(0.5);
  const half = Math.max(pHi.x - pLo.x, pHi.y - pLo.y, pHi.z - pLo.z) / 2;
  const denormalize = new Matrix4().makeTranslation(center.x, center.y, center.z).multiply(new Matrix4().makeScale(half, half, half));

  // Solo los huesos que mueven algún punto.
  const used = [...new Set(samples.flatMap((s) => s.j.filter((_, k) => s.w[k] > 0)))].sort((a, b) => a - b);
  if (used.length > 255) throw new Error(`${config.name}: demasiados huesos (${used.length})`);
  const slot = new Map(used.map((bone, i) => [bone, i]));

  const positions = new Int16Array(SAMPLES * 3);
  const normals = new Uint8Array(SAMPLES * 4);
  const joints = new Uint8Array(SAMPLES * 4);
  const weights = new Uint8Array(SAMPLES * 4);
  samples.forEach((s, i) => {
    const p = s.p.clone().sub(center).divideScalar(half);
    positions.set([p.x, p.y, p.z].map((v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)), i * 3);
    const n = new Int8Array(normals.buffer, i * 4, 3);
    n.set([s.n.x, s.n.y, s.n.z].map((v) => Math.round(v * 127)));
    normals[i * 4 + 3] = Math.round(tones[i] * 255);
    s.j.forEach((bone, k) => {
      joints[i * 4 + k] = s.w[k] > 0 ? slot.get(bone) : 0;
      weights[i * 4 + k] = Math.round(s.w[k] * 255);
    });
  });

  const palette = new Int16Array(frames * used.length * 12);
  const m = new Matrix4();
  palettes.forEach((matrices, f) => {
    used.forEach((bone, b) => {
      m.multiplyMatrices(fits[f], matrices[bone]).multiply(denormalize);
      const e = m.elements; // por columnas
      const rows = [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]];
      rows.forEach((value, k) => {
        const q = Math.round(value * PALETTE_SCALE);
        if (Math.abs(q) > 32767) throw new Error(`${config.name}: matriz fuera de rango (${value})`);
        palette[(f * used.length + b) * 12 + k] = q;
      });
    });
  });

  const data = Buffer.concat([positions, normals, joints, weights, palette].map((a) => Buffer.from(a.buffer)));
  const packed = gzipSync(data, { level: 9 });
  writeFileSync(`${OUT}/${config.name}.gzbin`, packed);
  const meta = {
    samples: SAMPLES,
    bones: used.length,
    frames,
    fps: frames / seconds,
    hold: config.hold,
    ...(config.carry ? { carry: config.carry } : {}),
    paletteScale: PALETTE_SCALE,
  };
  writeFileSync(`${OUT}/${config.name}.json`, JSON.stringify(meta));
  console.log(
    config.name,
    `· ${scene.label} ${seconds.toFixed(1)}s · ${frames} fotogramas · ${used.length} huesos`,
    `· ${(data.length / 1024).toFixed(0)} KB → ${(statSync(`${OUT}/${config.name}.gzbin`).size / 1024).toFixed(0)} KB gzip`,
  );
}

mkdirSync(OUT, { recursive: true });
for (const figure of FIGURES) await bake(figure);
