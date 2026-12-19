// Geometrías de la escena de proyectos: la tarjeta de cristal y las partículas
// de la columna.
import * as THREE from 'three';

export const CARD_W = 4.8;
export const CARD_H = 3;
export const CARD_RADIUS = 0.24;

/**
 * Losa de cristal de esquinas redondeadas, centrada; la cara delantera mira a
 * +z. Hecha a mano (sin ExtrudeGeometry) para no engordar el paquete de three.
 */
export function cardGeometry() {
  const half = 0.12; // medio grosor
  const bevel = 0.06;
  const steps = 10;
  // Contorno: cuatro arcos; (cx, cy) es el centro del arco y (nx, ny) la normal.
  const outline: [number, number, number, number][] = [];
  [[1, -1, -0.5], [1, 1, 0], [-1, 1, 0.5], [-1, -1, 1]].forEach(([sx, sy, from]) => {
    for (let i = 0; i <= steps; i++) {
      const angle = (from + (i / steps) * 0.5) * Math.PI;
      outline.push([sx * (CARD_W / 2 - CARD_RADIUS), sy * (CARD_H / 2 - CARD_RADIUS), Math.cos(angle), Math.sin(angle)]);
    }
  });
  const n = outline.length;
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const vertex = ([cx, cy, nx, ny]: number[], inset: number, z: number, radial: number, nz: number) => {
    position.push(cx + nx * (CARD_RADIUS - inset), cy + ny * (CARD_RADIUS - inset), z);
    normal.push(nx * radial, ny * radial, nz);
  };
  // Caras delantera y trasera (abanico: el contorno es convexo).
  for (const side of [1, -1]) {
    const center = position.length / 3;
    position.push(0, 0, side * half);
    normal.push(0, 0, side);
    for (const point of outline) vertex(point, bevel, side * half, 0, side);
    for (let i = 0; i < n; i++) {
      const a = center + 1 + i;
      const b = center + 1 + ((i + 1) % n);
      if (side > 0) index.push(center, a, b);
      else index.push(center, b, a);
    }
  }
  // Canto: bisel, pared y bisel.
  const profile = [
    [bevel, half, 0.38, 0.92],
    [bevel * 0.3, half - bevel * 0.3, 0.71, 0.71],
    [0, half - bevel, 1, 0],
    [0, bevel - half, 1, 0],
    [bevel * 0.3, bevel * 0.3 - half, 0.71, -0.71],
    [bevel, -half, 0.38, -0.92],
  ];
  const start = position.length / 3;
  for (const [inset, z, radial, nz] of profile) for (const point of outline) vertex(point, inset, z, radial, nz);
  for (let row = 0; row < profile.length - 1; row++) {
    for (let i = 0; i < n; i++) {
      const a = start + row * n + i;
      const b = start + row * n + ((i + 1) % n);
      index.push(a, a + n, b + n, a, b + n, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Alto de la columna; las partículas dan la vuelta al salirse. */
export const COLUMN = 24;

/**
 * Columna de partículas: tres hebras finas que se trenzan, con un halo suave y
 * algo de polvo suelto. `position` = desvío respecto a la hebra (o punto suelto),
 * `aSeed` = (altura 0..1, hebra, tamaño, suelta).
 */
export function columnGeometry(total: number) {
  const position = new Float32Array(total * 3);
  const seed = new Float32Array(total * 4);
  const rnd = Math.random;
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  for (let i = 0; i < total; i++) {
    const roll = rnd();
    let size = 0.55 + rnd() * rnd() * 0.9;
    let loose = 0;
    if (roll < 0.93) {
      // Núcleo apretado y halo.
      const spread = roll < 0.66 ? 0.15 : 0.46;
      position.set([gauss() * spread, gauss() * spread, gauss() * spread], i * 3);
    } else {
      const angle = rnd() * Math.PI * 2;
      const radius = 1.6 + Math.sqrt(rnd()) * 5;
      position.set([Math.cos(angle) * radius, 0, Math.sin(angle) * radius], i * 3);
      size *= 0.8;
      loose = 1;
    }
    seed.set([rnd(), i % 3, size, loose], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  return geometry;
}
