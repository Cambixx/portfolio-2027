// Túnel detrás de la caja del hero: al hacer scroll la cámara entra en la caja
// y recorre una sucesión de marcos (con cajas vecinas en cuadrícula) y palabras
// en suelo, techo y paredes. Idea estudiada en la sección de cubos de
// santalarch.com. Vive en el espacio local de la caja (unidades del modelo).
import * as THREE from 'three';
import type { TunnelWords } from './protocol';

const SEGMENTS = 14; // marcos detrás de la caja
const NEIGHBOURS = 1; // cajas vecinas a cada lado

const wordVertex = /* glsl */ `
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const wordFragment = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec4 uCrop;   // u máx., v inicio, alto de fila (en UV del atlas), sin uso
uniform vec3 uInk;
uniform float uOpacity;
uniform vec2 uFog;
varying vec2 vUv;
varying float vDepth;
void main() {
  vec2 uv = vec2(vUv.x * uCrop.x, uCrop.y + (1.0 - vUv.y) * uCrop.z);
  float a = texture2D(uAtlas, uv).a;
  a *= uOpacity * (1.0 - smoothstep(uFog.x, uFog.y, vDepth));
  if (a < 0.003) discard;
  gl_FragColor = vec4(uInk, a);
}
`;

/** Un cuadrilátero de p0 a p3 (sentido antihorario), con u a lo largo de p0→p1. */
function quad(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([...p0.toArray(), ...p1.toArray(), ...p2.toArray(), ...p3.toArray()]), 3),
  );
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}

export function createTunnel(box: THREE.Vector3, ink: THREE.Color) {
  const group = new THREE.Group();
  const step = box.z;
  const front = -box.z / 2; // el túnel empieza en la cara trasera de la caja
  const end = front - SEGMENTS * step;

  // --- Líneas: rectángulos en cada marco y aristas a lo largo del túnel ------
  const centre: number[] = [];
  const around: number[] = [];
  for (let cy = -NEIGHBOURS; cy <= NEIGHBOURS; cy++) {
    for (let cx = -NEIGHBOURS; cx <= NEIGHBOURS; cx++) {
      const target = cx === 0 && cy === 0 ? centre : around;
      const x0 = cx * box.x - box.x / 2;
      const x1 = x0 + box.x;
      const y0 = cy * box.y - box.y / 2;
      const y1 = y0 + box.y;
      for (let i = 0; i <= SEGMENTS; i++) {
        const z = front - i * step;
        target.push(x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z);
      }
      for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
        target.push(x, y, box.z / 2, x, y, end);
      }
    }
  }
  const lineMaterial = (opacity: number) =>
    new THREE.LineBasicMaterial({ color: ink, transparent: true, opacity: 0, depthWrite: false, userData: { opacity } });
  const lines = [
    new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(centre, 3)), lineMaterial(0.32)),
    new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(around, 3)), lineMaterial(0.14)),
  ];
  for (const l of lines) {
    l.frustumCulled = false;
    group.add(l);
  }

  // --- Palabras -------------------------------------------------------------
  const words: THREE.Mesh[] = [];
  const fog = new THREE.Vector2(0.4, 4);

  function setWords(atlas: TunnelWords) {
    const texture = new THREE.Texture(atlas.bitmap as unknown as HTMLImageElement);
    texture.flipY = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    const atlasW = atlas.bitmap.width;
    const atlasH = atlas.bitmap.height;
    const rowV = atlas.rowHeight / atlasH;
    const floors = atlas.entries.map((e, row) => ({ ...e, row })).filter((e) => e.wall === 'floor');
    const sides = atlas.entries.map((e, row) => ({ ...e, row })).filter((e) => e.wall === 'side');
    const textH = step * 0.32; // alto de la letra en el suelo/techo
    const inset = 0.004;

    const add = (entry: (typeof floors)[number], corners: (len: number) => THREE.Vector3[], opacity: number) => {
      const aspect = entry.width / atlas.rowHeight;
      const len = aspect * textH;
      const [a, b, c, d] = corners(len);
      const mesh = new THREE.Mesh(
        quad(a, b, c, d),
        new THREE.ShaderMaterial({
          vertexShader: wordVertex,
          fragmentShader: wordFragment,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: {
            uAtlas: { value: texture },
            uCrop: { value: new THREE.Vector4(entry.width / atlasW, entry.row * rowV, rowV, 0) },
            uInk: { value: ink },
            uOpacity: { value: 0 },
            uFog: { value: fog },
          },
          userData: { opacity },
        }),
      );
      mesh.frustumCulled = false;
      words.push(mesh);
      group.add(mesh);
    };

    const halfW = box.x / 2 - inset;
    const halfH = box.y / 2 - inset;
    for (let i = 1; i < SEGMENTS; i++) {
      const zMid = front - (i - 0.5) * step;
      const zNear = zMid + textH / 2;
      const zFar = zMid - textH / 2;
      const top = floors[(i * 2) % floors.length];
      const bottom = floors[(i * 2 + 1) % floors.length];
      const left = sides[(i * 2) % sides.length];
      const right = sides[(i * 2 + 1) % sides.length];
      // Techo: se lee mirando hacia delante (el "arriba" de la letra hacia el espectador).
      add(top, (len) => [
        new THREE.Vector3(-len / 2, halfH, zFar), new THREE.Vector3(len / 2, halfH, zFar),
        new THREE.Vector3(len / 2, halfH, zNear), new THREE.Vector3(-len / 2, halfH, zNear),
      ], 0.85);
      // Suelo.
      add(bottom, (len) => [
        new THREE.Vector3(-len / 2, -halfH, zNear), new THREE.Vector3(len / 2, -halfH, zNear),
        new THREE.Vector3(len / 2, -halfH, zFar), new THREE.Vector3(-len / 2, -halfH, zFar),
      ], 0.85);
      // Pared izquierda: de abajo arriba.
      add(left, (len) => [
        new THREE.Vector3(-halfW, -len / 2, zFar), new THREE.Vector3(-halfW, len / 2, zFar),
        new THREE.Vector3(-halfW, len / 2, zNear), new THREE.Vector3(-halfW, -len / 2, zNear),
      ], 0.7);
      // Pared derecha: de arriba abajo.
      add(right, (len) => [
        new THREE.Vector3(halfW, len / 2, zFar), new THREE.Vector3(halfW, -len / 2, zFar),
        new THREE.Vector3(halfW, -len / 2, zNear), new THREE.Vector3(halfW, len / 2, zNear),
      ], 0.7);
    }
  }

  /** `visibility` 0..1; `fogNear/fogFar` en unidades de mundo desde la cámara. */
  function update(visibility: number, fogNear: number, fogFar: number) {
    group.visible = visibility > 0.001;
    fog.set(fogNear, fogFar);
    for (const l of lines) {
      const m = l.material as THREE.LineBasicMaterial;
      m.opacity = m.userData.opacity * visibility;
    }
    for (const w of words) {
      const m = w.material as THREE.ShaderMaterial;
      m.uniforms.uOpacity.value = m.userData.opacity * visibility;
    }
  }

  return { group, setWords, update, length: SEGMENTS * step + box.z };
}
