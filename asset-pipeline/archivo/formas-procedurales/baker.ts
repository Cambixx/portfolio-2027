// Worker que cocina en Rust (bake_sdf) el volumen de cada forma del hero, en
// paralelo a la escena para no frenar su animación. Recibe máscaras 2D y
// devuelve el SDF 3D de cada una, en la misma rejilla que el logo.
import initWasm, { bake_sdf } from '../../wasm/fluid/fluid.js';

export type BakeRequest = {
  nx: number;
  ny: number;
  nz: number;
  range: number;
  /** Grosor y centro (en vóxeles) de la extrusión, como el logo. */
  thickness: number;
  center: number;
  shapes: { name: string; mask: Uint8Array }[];
};

export type BakeResult = { name: string; sdf: Uint8Array; ms: number };

/** Distancia (chaflán 3-4, en vóxeles) de cada celda interior al borde. */
function insideDistance(mask: Uint8Array, nx: number, ny: number) {
  const INF = 1e6;
  const d = new Float32Array(nx * ny);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= nx || y >= ny ? 0 : d[x + nx * y]);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const i = x + nx * y;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  }
  for (let y = ny - 1; y >= 0; y--) {
    for (let x = nx - 1; x >= 0; x--) {
      const i = x + nx * y;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  }
  for (let i = 0; i < d.length; i++) d[i] /= 3;
  return d;
}

const ready = initWasm();

self.onmessage = async (event: MessageEvent<BakeRequest>) => {
  await ready;
  const { nx, ny, nz, range, thickness, center, shapes } = event.data;
  for (const { name, mask } of shapes) {
    const t0 = performance.now();
    // Extrusión con el canto redondeado: el grosor baja cerca del borde.
    const dist = insideDistance(mask, nx, ny);
    const front = new Float32Array(nx * ny);
    const back = new Float32Array(nx * ny);
    for (let i = 0; i < front.length; i++) {
      if (!mask[i]) {
        front[i] = -1;
        back[i] = -1;
        continue;
      }
      const bevel = Math.sqrt(Math.min(1, dist[i] / 2.5));
      front[i] = center + (thickness / 2) * bevel;
      back[i] = center - (thickness / 2) * bevel;
    }
    const sdf = bake_sdf(nx, ny, nz, front, back, range);
    const result: BakeResult = { name, sdf, ms: performance.now() - t0 };
    (self as unknown as Worker).postMessage(result, [sdf.buffer]);
  }
};
