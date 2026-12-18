// Convierte el modelo 3D del logo (GLB) en los datos que usa el hero:
//   logo.json   dimensiones de la rejilla y de la caja contenedora
//   logo.bin    por columna (x, y) de la rejilla: profundidad delantera y trasera
//               (uint16, vóxeles × 256; 0xFFFF = vacía) y color RGB (uint8)
// El campo de distancias 3D lo construye después el módulo Rust en el navegador.
// Uso: node generate-logo.mjs <logo.glb> <carpeta-salida>
import { NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const [, , input, outDir] = process.argv;
if (!input || !outDir) {
  console.error('uso: node generate-logo.mjs <logo.glb> <carpeta-salida>');
  process.exit(1);
}

// Caja contenedora (unidades del modelo, centrada en el logo) y resolución.
const BOX = [1.32, 0.92, 0.5];
const NX = 176;
const VOXEL = BOX[0] / NX;
const NY = Math.round(BOX[1] / VOXEL);
const NZ = Math.round(BOX[2] / VOXEL);
const EMPTY = 0xffff;

const io = new NodeIO();
const doc = await io.read(input);
const root = doc.getRoot();

// Geometría en coordenadas de mundo (el nodo trae una rotación de 90° en X).
const positions = [];
const uvs = [];
const indices = [];
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION').getArray();
    const uv = prim.getAttribute('TEXCOORD_0')?.getArray();
    const idx = prim.getIndices()?.getArray();
    const base = positions.length / 3;
    for (let i = 0; i < pos.length; i += 3) {
      const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
      positions.push(
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
      );
    }
    if (uv) for (let i = 0; i < uv.length; i++) uvs.push(uv[i]);
    if (idx) for (let i = 0; i < idx.length; i++) indices.push(base + idx[i]);
    else for (let i = 0; i < pos.length / 3; i++) indices.push(base + i);
  }
}
console.log('triángulos', indices.length / 3);

// Centra el logo en la caja.
const min = [Infinity, Infinity, Infinity];
const max = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < positions.length; i += 3) {
  for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a], positions[i + a]);
    max[a] = Math.max(max[a], positions[i + a]);
  }
}
const center = min.map((v, a) => (v + max[a]) / 2);
console.log('tamaño del logo', max.map((v, a) => +(v - min[a]).toFixed(3)), 'caja', BOX, 'rejilla', [NX, NY, NZ]);

// Rasteriza cada triángulo sobre los centros de columna: guarda la Z más
// cercana a la cámara (con su UV) y la más lejana.
const front = new Float32Array(NX * NY).fill(-Infinity);
const back = new Float32Array(NX * NY).fill(Infinity);
const frontUv = new Float32Array(NX * NY * 2);
const gx = (x) => (x - center[0] + BOX[0] / 2) / VOXEL - 0.5;
const gy = (y) => (y - center[1] + BOX[1] / 2) / VOXEL - 0.5;
const gz = (z) => (z - center[2] + BOX[2] / 2) / VOXEL;

for (let t = 0; t < indices.length; t += 3) {
  const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
  const ax = gx(positions[a * 3]), ay = gy(positions[a * 3 + 1]), az = gz(positions[a * 3 + 2]);
  const bx = gx(positions[b * 3]), by = gy(positions[b * 3 + 1]), bz = gz(positions[b * 3 + 2]);
  const cx = gx(positions[c * 3]), cy = gy(positions[c * 3 + 1]), cz = gz(positions[c * 3 + 2]);
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area) < 1e-12) continue;
  const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx)));
  const x1 = Math.min(NX - 1, Math.floor(Math.max(ax, bx, cx)));
  const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy)));
  const y1 = Math.min(NY - 1, Math.floor(Math.max(ay, by, cy)));
  for (let j = y0; j <= y1; j++) {
    for (let i = x0; i <= x1; i++) {
      const w0 = ((bx - i) * (cy - j) - (by - j) * (cx - i)) / area;
      const w1 = ((cx - i) * (ay - j) - (cy - j) * (ax - i)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * az + w1 * bz + w2 * cz;
      const k = i + NX * j;
      if (z > front[k]) {
        front[k] = z;
        frontUv[k * 2] = w0 * uvs[a * 2] + w1 * uvs[b * 2] + w2 * uvs[c * 2];
        frontUv[k * 2 + 1] = w0 * uvs[a * 2 + 1] + w1 * uvs[b * 2 + 1] + w2 * uvs[c * 2 + 1];
      }
      if (z < back[k]) back[k] = z;
    }
  }
}

// Color de la textura base en el punto delantero de cada columna.
const baseTexture = root.listMaterials()[0]?.getBaseColorTexture();
const { data: texel, info } = await sharp(Buffer.from(baseTexture.getImage()))
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const color = new Uint8Array(NX * NY * 3);
const filled = new Uint8Array(NX * NY);
let columns = 0;
for (let k = 0; k < NX * NY; k++) {
  if (front[k] === -Infinity) continue;
  columns++;
  const u = frontUv[k * 2] - Math.floor(frontUv[k * 2]);
  const v = frontUv[k * 2 + 1] - Math.floor(frontUv[k * 2 + 1]);
  const px = Math.min(info.width - 1, (u * info.width) | 0);
  const py = Math.min(info.height - 1, (v * info.height) | 0);
  const o = (py * info.width + px) * 3;
  color.set([texel[o], texel[o + 1], texel[o + 2]], k * 3);
  filled[k] = 1;
}
// Extiende el color unas columnas fuera del logo, para que las partículas del
// borde no cojan negro al leerlo.
for (let pass = 0; pass < 4; pass++) {
  const next = filled.slice();
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const k = i + NX * j;
      if (filled[k]) continue;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= NX || nj >= NY) continue;
        const n = ni + NX * nj;
        if (!filled[n]) continue;
        color.set(color.subarray(n * 3, n * 3 + 3), k * 3);
        next[k] = 1;
        break;
      }
    }
  }
  filled.set(next);
}

const z16 = new Uint16Array(NX * NY * 2);
for (let k = 0; k < NX * NY; k++) {
  const empty = front[k] === -Infinity;
  z16[k] = empty ? EMPTY : Math.round(front[k] * 256);
  z16[NX * NY + k] = empty ? EMPTY : Math.round(back[k] * 256);
}

await fs.mkdir(outDir, { recursive: true });
await fs.writeFile(
  path.join(outDir, 'logo.bin'),
  Buffer.concat([Buffer.from(z16.buffer), Buffer.from(color.buffer)]),
);
// Versión comprimida (gzip) que descarga la web; logo.bin queda de respaldo.
await fs.writeFile(
  path.join(outDir, 'logo.gzbin'),
  zlib.gzipSync(Buffer.concat([Buffer.from(z16.buffer), Buffer.from(color.buffer)]), { level: 9 }),
);
await fs.writeFile(
  path.join(outDir, 'logo.json'),
  JSON.stringify({ nx: NX, ny: NY, nz: NZ, voxel: VOXEL, box: BOX, zScale: 256, empty: EMPTY }, null, 2),
);
// Vistas previas: color y profundidad delantera (la fila 0 es la de abajo).
await sharp(Buffer.from(color), { raw: { width: NX, height: NY, channels: 3 } })
  .flip()
  .resize(NX * 4, NY * 4, { kernel: 'nearest' })
  .png()
  .toFile(path.join(outDir, '.preview-color.png'));
const depthPreview = new Uint8Array(NX * NY);
for (let k = 0; k < NX * NY; k++) depthPreview[k] = front[k] === -Infinity ? 0 : Math.round((front[k] / NZ) * 255);
await sharp(Buffer.from(depthPreview), { raw: { width: NX, height: NY, channels: 1 } })
  .flip()
  .resize(NX * 4, NY * 4, { kernel: 'nearest' })
  .png()
  .toFile(path.join(outDir, '.preview-depth.png'));
console.log('ok', { columnas: columns, bytes: z16.byteLength + color.byteLength });
