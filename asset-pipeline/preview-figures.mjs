// Vista previa de los modelos como nube de puntos, para elegir animación y
// ángulo:  node preview-figures.mjs modelo.glb salida.png yaw pitch [patrón a omitir]
import sharp from 'sharp';
import { Euler, Matrix4, Vector3 } from '../portfolio/node_modules/three/build/three.core.js';
import { duration, loadModel, pose, sampleSurface, skin, skinNormal } from './figures-lib.mjs';

const [file, out, yaw = '0', pitch = '0', skip] = process.argv.slice(2);
const model = await loadModel(file, { skipMesh: skip ? (name) => new RegExp(skip, 'i').test(name) : undefined });
const view = new Matrix4().makeRotationFromEuler(new Euler((+pitch * Math.PI) / 180, (+yaw * Math.PI) / 180, 0, 'XYZ'));
const COLS = 6;
const W = 260;
const H = 220;
const animations = model.animations.length ? model.animations : [null];
const samples = sampleSurface(model, pose(model, animations[0], 0), 24000);
const light = new Vector3(-0.5, 0.75, 0.6).normalize();

// Encuadre común a todas las animaciones.
const frames = animations.map((animation) =>
  Array.from({ length: COLS }, (_, i) => {
    const palette = pose(model, animation, animation ? (duration(animation) * i) / COLS : 0);
    return samples.map((s) => ({
      p: skin(palette, s.p, s.j, s.w).applyMatrix4(view),
      n: skinNormal(palette, s.n, s.j, s.w).transformDirection(view),
    }));
  }),
);
const min = new Vector3(Infinity, Infinity, Infinity);
const max = new Vector3(-Infinity, -Infinity, -Infinity);
for (const row of frames) for (const frame of row) for (const point of frame) {
  min.min(point.p);
  max.max(point.p);
}
const size = new Vector3().subVectors(max, min);
const scale = Math.min((W - 16) / size.x, (H - 16) / size.y);

const width = W * COLS;
const height = H * animations.length;
const pixels = Buffer.alloc(width * height * 3, 240);
const depth = new Float32Array(width * height).fill(-Infinity);
frames.forEach((row, r) =>
  row.forEach((frame, c) => {
    for (const { p, n } of frame) {
      const x = Math.round(c * W + W / 2 + (p.x - (min.x + max.x) / 2) * scale);
      const y = Math.round(r * H + H / 2 - (p.y - (min.y + max.y) / 2) * scale);
      const shade = Math.round(40 + Math.max(0, n.dot(light)) * 150);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const k = (y + dy) * width + x + dx;
        if (p.z > depth[k]) {
          depth[k] = p.z;
          pixels.fill(shade, k * 3, k * 3 + 3);
        }
      }
    }
  }),
);
await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toFile(out);
console.log('animaciones:', animations.map((a) => a && `${a.name} ${duration(a).toFixed(1)}s`).join(' | '));
console.log('tamaño (unidades del modelo):', size.toArray().map((v) => v.toFixed(2)).join(' × '), '· huesos', model.bones.length);
