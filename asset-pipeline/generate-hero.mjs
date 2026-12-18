// Genera las texturas del hero a partir de una foto:
//   portrait.webp  color, fondo recortado (alfa)
//   depth.webp     profundidad (blanco = cerca), fondo a negro
//   blur.webp      versión en gris desenfocada para la capa exterior
// Uso: node generate-hero.mjs <foto> <carpeta-salida>
import { pipeline, RawImage } from '@huggingface/transformers';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

const [, , input, outDir] = process.argv;
if (!input || !outDir) {
  console.error('uso: node generate-hero.mjs <foto> <carpeta-salida>');
  process.exit(1);
}

const SIZE = 1024; // lado de las texturas finales (cuadradas)

await fs.mkdir(outDir, { recursive: true });

// Recorte cuadrado centrado en la parte superior (la cabeza manda).
const meta = await sharp(input).metadata();
const side = Math.min(meta.width, meta.height);
const left = Math.round((meta.width - side) / 2);
const square = await sharp(input)
  .extract({ left, top: 0, width: side, height: side })
  .resize(SIZE, SIZE)
  .removeAlpha()
  .png()
  .toBuffer();
const squarePath = path.join(outDir, '.square.png');
await fs.writeFile(squarePath, square);

const image = await RawImage.read(squarePath);

console.time('matte');
const segmenter = await pipeline('background-removal', 'Xenova/modnet', { dtype: 'fp32' });
const out = await segmenter(image);
const cutout = Array.isArray(out) ? out[0] : out;
console.timeEnd('matte');
const rgba = cutout.data; // Uint8 RGBA, SIZE x SIZE
const mask = new Uint8Array(SIZE * SIZE);
for (let i = 0; i < mask.length; i++) mask[i] = rgba[i * 4 + 3];

console.time('depth');
const estimator = await pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', { dtype: 'fp32' });
const { depth } = await estimator(image);
console.timeEnd('depth');
const depthImg = depth.width === SIZE ? depth : await depth.resize(SIZE, SIZE);

// Normaliza la profundidad solo dentro de la figura y lleva el fondo a 0.
let lo = 255, hi = 0;
for (let i = 0; i < mask.length; i++) {
  if (mask[i] > 128) {
    const d = depthImg.data[i * depthImg.channels];
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
}
const depthOut = new Uint8Array(SIZE * SIZE);
for (let i = 0; i < mask.length; i++) {
  const d = (depthImg.data[i * depthImg.channels] - lo) / Math.max(hi - lo, 1);
  depthOut[i] = Math.round(Math.min(Math.max(0.15 + d * 0.85, 0), 1) * (mask[i] / 255) * 255);
}

const raw = { width: SIZE, height: SIZE };
await sharp(Buffer.from(rgba), { raw: { ...raw, channels: 4 } })
  .webp({ quality: 88, alphaQuality: 90 })
  .toFile(path.join(outDir, 'portrait.webp'));
await sharp(Buffer.from(depthOut), { raw: { ...raw, channels: 1 } })
  .blur(1.2)
  .webp({ quality: 92 })
  .toFile(path.join(outDir, 'depth.webp'));
await sharp(Buffer.from(rgba), { raw: { ...raw, channels: 4 } })
  .resize(512, 512)
  .blur(14)
  .grayscale()
  .webp({ quality: 80, alphaQuality: 80 })
  .toFile(path.join(outDir, 'blur.webp'));
// Vista previa para revisar el recorte y la profundidad lado a lado.
await sharp({ create: { width: SIZE * 2, height: SIZE, channels: 3, background: '#f2f1ee' } })
  .composite([
    { input: path.join(outDir, 'portrait.webp'), left: 0, top: 0 },
    { input: path.join(outDir, 'depth.webp'), left: SIZE, top: 0 },
  ])
  .jpeg({ quality: 70 })
  .toFile(path.join(outDir, '.preview.jpg'));
await fs.rm(squarePath);
console.log('ok', { depthRange: [lo, hi] });
