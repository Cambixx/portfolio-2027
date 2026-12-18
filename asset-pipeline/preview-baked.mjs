// Dibuja los datos ya generados (public/figures) con el mismo sombreado que el
// shader, para ajustar encuadre y tonos sin abrir el navegador:
//   node preview-baked.mjs salida.png nombre [nombre…]   (FRAMES=16 para más instantes;
//   FROM=4.8 TO=5.8 para un tramo, en segundos)
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';

const [out, ...names] = process.argv.slice(2);
const DIR = '../portfolio/public/figures';
const W = 440, H = 320, SCALE = 380; // px por unidad de la caja
const light = [-0.5, 0.75, 0.6].map((v) => v / Math.hypot(-0.5, 0.75, 0.6));
const COLS = 4;
const N = Number(process.env.FRAMES) || COLS;
const ROWS = Math.ceil(N / COLS);
const width = W * COLS, height = H * ROWS * names.length;
const pixels = Buffer.alloc(width * height * 3, 240);
names.forEach((name, row) => {
  const meta = JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8'));
  const raw = gunzipSync(readFileSync(`${DIR}/${name}.gzbin`));
  const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const K = meta.samples;
  const pos = new Int16Array(buffer, 0, K * 3);
  const normal = new Int8Array(buffer, K * 6, K * 4);
  const tone = new Uint8Array(buffer, K * 6, K * 4);
  const joint = new Uint8Array(buffer, K * 10, K * 4);
  const weight = new Uint8Array(buffer, K * 14, K * 4);
  const palette = new Int16Array(buffer, K * 18, meta.frames * meta.bones * 12);
  for (let n = 0; n < N; n++) {
    const col = n % COLS, line = row * ROWS + Math.floor(n / COLS);
    const from = Number(process.env.FROM || 0) * meta.fps, to = Number(process.env.TO) * meta.fps || meta.frames;
    const frame = Math.min(meta.frames - 1, Math.floor(from + ((to - from) * n) / N));
    const depth = new Float32Array(W * H).fill(-Infinity);
    for (let i = 0; i < K; i++) {
      const p = [0, 0, 0], n = [0, 0, 0];
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += weight[i * 4 + k];
      for (let k = 0; k < 4; k++) {
        const w = weight[i * 4 + k] / sum;
        if (!w) continue;
        const base = (frame * meta.bones + joint[i * 4 + k]) * 12;
        for (let r = 0; r < 3; r++) {
          const m = (c) => palette[base + r * 4 + c] / meta.paletteScale;
          p[r] += w * (m(0) * (pos[i * 3] / 32767) + m(1) * (pos[i * 3 + 1] / 32767) + m(2) * (pos[i * 3 + 2] / 32767) + m(3));
          n[r] += w * (m(0) * normal[i * 4] + m(1) * normal[i * 4 + 1] + m(2) * normal[i * 4 + 2]);
        }
      }
      const len = Math.hypot(...n) || 1;
      const facing = (n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) / len;
      const lit = Math.max(0, (facing + 0.35) / 1.35) + Math.max(0, -facing) * 0.15;
      const shade = lit * (0.18 + 1.0 * (tone[i * 4 + 3] / 255));
      const t = Math.min(1, Math.max(0, shade)) ** 0.8;
      const rgb = [0x9f, 0xc4, 0xc6].map((g, c) => Math.round([39, 40, 42][c] * (1 - t) + g * t));
      const x = Math.round(W / 2 + p[0] * SCALE), y = Math.round(H / 2 - p[1] * SCALE);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const px = x + dx, py = y + dy;
        if (px < 0 || py < 0 || px >= W || py >= H || p[2] <= depth[py * W + px]) continue;
        depth[py * W + px] = p[2];
        pixels.set(rgb, ((line * H + py) * width + col * W + px) * 3);
      }
    }
  }
});
await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toFile(out);
