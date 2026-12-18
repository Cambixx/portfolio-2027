// El mate (basket.glb) como figura del hero. A diferencia de las demás, aquí se
// monta la escena: se quita la corona, se acorta la pausa en el aire, la vista
// sigue al jugador y el aro está en el suelo hasta que salta hacia él.
import { Euler, Matrix3, Matrix4, Vector3 } from '../portfolio/node_modules/three/build/three.core.js';
import { fitBones } from './fit-bones.mjs';
import { deform, loadModel, pose, random, sampleSurface, skin } from './figures-lib.mjs';

/** La corona (aparece sobre el aro y luego en la cabeza): fuera. */
export const isCrown = (material) => material.getName() === 'material_1';

const FPS = 20;
const SECONDS = 7.6;
// Segundo en pantalla → segundo de la animación original: la pausa en el aire
// (4,6 a 8,2) pasa en 1,1 s y el mate, que empieza en 8,3, va a cámara lenta.
const TIMELINE = [[0, 2.0], [1.2, 3.2], [2.4, 4.6], [3.5, 8.2], [4.7, 8.72], [5.2, 9.7], [5.6, 10.2], [7.6, 12.2]];
// Segundo (del original) en que el balón ya ha pasado por el aro.
const THROUGH = 8.58;
// 0 = el aro está en el suelo y el plano es del jugador; 1 = aro en su sitio.
const HOOP = [[0, 0], [0.9, 0], [1.8, 1], [5.2, 1], [5.8, 0], [7.6, 0]];
// La vista se adelanta un poco al aro, para no dejarlo cortado.
const HOOP_VIEW = [[0, 0], [0.8, 0], [1.7, 1], [5.0, 1], [5.6, 0], [7.6, 0]];
// Giro de la vista (grados): perfil en el salto, algo más en el aire, y de
// frente en la celebración.
const YAW = [[0, 55], [1.2, 60], [2.4, 62], [3.5, 80], [5.0, 68], [5.8, 45], [6.8, 16], [7.6, 10]];
const PITCH = 7;
// Media caja de cristal (con un margen): ancho, alto y fondo.
const BOUNDS = [0.62, 0.43, 0.23];
// Reparto de los puntos: por área, el tablero se llevaría casi todos.
const SHARE = { material_6: 0.6, material: 0.1, material_5: 0.08, material_2: 0.1, material_4: 0.11, material_3: 0.01 };
// Claridad de cada pieza (el jugador usa la de su textura).
const TONE = { material: 1, material_5: 0.9, material_2: 0.55, material_4: 0.9, material_3: 0.6 };

const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
function track(keys, x, smooth = false) {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] < x) i++;
  const [x0, y0] = keys[i];
  const [x1, y1] = keys[i + 1];
  const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  return lerp(y0, y1, smooth ? ease(t) : t);
}

/** Suaviza una serie por fotogramas (gaussiana). */
function smooth(values, sigma) {
  const radius = Math.ceil(sigma * 2.5);
  return values.map((_, i) => {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const w = Math.exp(-(k * k) / (2 * sigma * sigma));
      sum += w * values[Math.min(values.length - 1, Math.max(0, i + k))];
      weight += w;
    }
    return sum / weight;
  });
}

const boundsOf = (points) => {
  const lo = new Vector3(Infinity, Infinity, Infinity);
  const hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const p of points) {
    lo.min(p);
    hi.max(p);
  }
  return { lo, hi, center: new Vector3().addVectors(lo, hi).multiplyScalar(0.5) };
};

export async function basketScene(path, { samples: SAMPLES, fit: FIT, bodyBones = 52, rimBones = 4 }) {
  const model = await loadModel(path, { skipMaterial: isCrown });
  const animation = model.animations[0];
  const partOf = new Map(model.parts.map((part) => [part.material.getName(), part]));
  const frames = Math.round(SECONDS * FPS);
  const times = Array.from({ length: frames }, (_, f) => f / FPS);

  // Cada vértice en el mundo en cada fotograma.
  const worldAt = (source) => {
    const palette = pose(model, animation, source);
    const { p, n } = deform(model, animation, source);
    const points = model.vertices.map((v, i) => skin(palette, p[i], v.j, v.w));
    return { palette, points, normals: n };
  };
  const timeline = times.map((t) => worldAt(track(TIMELINE, t)));

  // Reposo: el primer fotograma (todo visible y a su tamaño).
  const first = timeline[0];
  const normalMatrix = new Matrix3();
  const restVertices = model.vertices.map((v, i) => ({
    p: first.points[i],
    n: first.normals[i].clone().applyMatrix3(normalMatrix.getNormalMatrix(first.palette[v.j[0]])).normalize(),
    j: [...v.j],
    w: [...v.w],
  }));

  // Huesos: las mallas con morph targets se ajustan; las rígidas usan su nodo.
  const bones = []; // { part, at(f): Matrix4 reposo → fotograma f }
  const rnd = random(5);
  for (const part of model.parts) {
    const name = part.material.getName();
    const range = Array.from({ length: part.count }, (_, i) => part.start + i);
    if (part.morph) {
      const rest = new Float64Array(range.flatMap((i) => restVertices[i].p.toArray()));
      const moving = timeline.map((frame) => new Float64Array(range.flatMap((i) => frame.points[i].toArray())));
      const count = name === 'material_6' ? bodyBones : rimBones;
      const fitted = fitBones(rest, moving, { count, rnd });
      console.log(`  ${name}: ${count} huesos, error medio ${fitted.error.rms.toFixed(3)} (máx. ${fitted.error.max.toFixed(2)}; el jugador mide ~1,4)`);
      const offset = bones.length;
      for (let b = 0; b < count; b++) {
        bones.push({
          part: name,
          at: (f) => {
            const o = (f * count + b) * 12;
            const t = fitted.transforms;
            return new Matrix4().set(t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4], t[o + 5], t[o + 6], t[o + 7], t[o + 8], t[o + 9], t[o + 10], t[o + 11], 0, 0, 0, 1);
          },
        });
      }
      range.forEach((i, v) => {
        const j = fitted.joints[v].map((b) => offset + b);
        const w = [...fitted.weights[v]];
        while (j.length < 4) {
          j.push(j[0]);
          w.push(0);
        }
        Object.assign(restVertices[i], { j, w });
      });
    } else {
      const node = model.vertices[part.start].j[0];
      const inverse = first.palette[node].clone().invert();
      const index = bones.length;
      bones.push({ part: name, at: (f) => new Matrix4().multiplyMatrices(timeline[f].palette[node], inverse) });
      range.forEach((i) => Object.assign(restVertices[i], { j: [index, index, index, index], w: [1, 0, 0, 0] }));
    }
  }

  // Puntos de la superficie, pieza a pieza.
  const rest = { ...model, vertices: restVertices };
  const identity = bones.map(() => new Matrix4());
  const names = Object.keys(SHARE).filter((name) => partOf.has(name));
  let taken = 0;
  const samples = names.flatMap((name, k) => {
    const part = partOf.get(name);
    const count = k === names.length - 1 ? SAMPLES - taken : Math.round(SHARE[name] * SAMPLES);
    taken += count;
    const own = { ...rest, triangles: model.triangles.slice(part.firstTriangle, part.firstTriangle + part.triangles) };
    return sampleSurface(own, identity, count, random(11 + k)).map((s) => ({ ...s, part: name, triangle: s.triangle + part.firstTriangle }));
  });
  const dense = sampleSurface(rest, identity, 90_000, random(5)).map((s) => skin(identity, s.p, s.j, s.w));

  // --- Retoques a la animación -------------------------------------------
  const player = samples.filter((s) => s.part === 'material_6');
  const matrices = times.map((_, f) => bones.map((bone) => bone.at(f)));
  const skinned = (list, f) => list.map((s) => skin(matrices[f], s.p, s.j, s.w));
  const feet = times.map((_, f) => boundsOf(skinned(player.filter((_, i) => i % 6 === 0), f)));
  const floorX = smooth(feet.map((b) => b.center.x), 3);
  const floorZ = smooth(feet.map((b) => b.center.z), 3);
  const restCenter = (name) => boundsOf(samples.filter((s) => s.part === name).map((s) => s.p)).center;

  // El balón hace su recorrido original hasta atravesar el aro. Después, en vez
  // de irse de la escena, cae y bota junto a donde acaba el jugador.
  const rim = restCenter('material');
  const ballCenter = restCenter('material_5');
  const ballBone = bones.findIndex((b) => b.part === 'material_5');
  const ballAt = (f) => ballCenter.clone().applyMatrix4(matrices[f][ballBone]);
  const through = track(TIMELINE.map(([screen, source]) => [source, screen]), THROUGH);
  const released = times.findIndex((t) => t >= through);
  const from = ballAt(released);
  const landing = new Vector3(floorX[frames - 1] + 0.5, 0.14, floorZ[frames - 1] + 0.15);
  const FALL = 0.8; // segundos hasta el primer bote
  const route = times.map((t, f) => {
    if (f <= released) return ballAt(f);
    const s = Math.min(1, (t - times[released]) / FALL);
    const at = new Vector3().lerpVectors(from, landing, ease(s));
    // La red lo frena y la gravedad lo vuelve a acelerar.
    const speed = -1.5 * FALL;
    at.y = from.y + speed * s + (landing.y - from.y - speed) * s * s;
    const bounce = t - times[released] - FALL;
    if (bounce > 0) at.y += Math.abs(Math.sin(bounce * 7)) * 0.35 * Math.exp(-bounce * 2.2);
    return at;
  });
  const [bx, by, bz] = ['x', 'y', 'z'].map((axis) => smooth(route.map((p) => p[axis]), 0.8));
  // Conserva el giro que llevaba al soltarse: solo se desplaza.
  const spin = matrices[released][ballBone].clone();
  for (let f = released - 1; f < frames; f++) {
    const base = f > released ? spin : matrices[f][ballBone];
    const now = ballCenter.clone().applyMatrix4(base);
    matrices[f][ballBone] = new Matrix4().makeTranslation(bx[f] - now.x, by[f] - now.y, bz[f] - now.z).multiply(base);
  }

  // El aro, aplastado en el suelo hasta que hace falta: un corro de sombra a
  // sus pies (el aro) con el tablero dentro.
  const board = restCenter('material_2');
  times.forEach((t, f) => {
    const up = track(HOOP, t, true);
    if (up >= 1) return;
    // Entre el suelo y su sitio pasa por detrás y a un lado, sin atravesarlo.
    const around = new Vector3(0.6, 0, -0.7).applyEuler(new Euler(0, (-track(YAW, t, true) * Math.PI) / 180, 0)).multiplyScalar(Math.sin(Math.PI * up));
    bones.forEach((bone, b) => {
      if (bone.part === 'material_6' || bone.part === 'material_5') return;
      const flat = new Matrix4().makeTranslation(floorX[f], 0.01, floorZ[f]);
      if (bone.part === 'material') flat.multiply(new Matrix4().makeScale(2.6, 0.02, 1.9)).multiply(new Matrix4().makeTranslation(-rim.x, -rim.y, -rim.z));
      else
        flat
          .multiply(new Matrix4().makeScale(0.45, 0.01, 0.45))
          .multiply(new Matrix4().makeRotationX(Math.PI / 2))
          .multiply(new Matrix4().makeTranslation(-board.x, -board.y, -board.z));
      const real = matrices[f][b].elements;
      matrices[f][b] = new Matrix4().fromArray(flat.elements.map((value, i) => lerp(value, real[i], up)));
      matrices[f][b].premultiply(new Matrix4().makeTranslation(around.x, around.y, around.z));
    });
  });

  // --- Cámara --------------------------------------------------------------
  const thin = samples.filter((_, i) => i % 5 === 0);
  const hoopParts = thin.filter((s) => s.part !== 'material_6' && s.part !== 'material_5');
  const actors = thin.filter((s) => s.part === 'material_6' || s.part === 'material_5');
  const shots = times.map((t, f) => {
    const view = new Matrix4().makeRotationFromEuler(new Euler((PITCH * Math.PI) / 180, (track(YAW, t, true) * Math.PI) / 180, 0, 'XYZ'));
    const near = boundsOf(skinned(actors, f).map((p) => p.applyMatrix4(view)));
    const all = boundsOf([...skinned(actors, f), ...skinned(hoopParts, f)].map((p) => p.applyMatrix4(view)));
    const up = track(HOOP_VIEW, t, true);
    const lo = near.lo.clone().lerp(all.lo, up);
    const hi = near.hi.clone().lerp(all.hi, up);
    const size = new Vector3().subVectors(hi, lo);
    const scale = Math.min(FIT[0] / size.x, FIT[1] / size.y);
    return { view, center: lo.add(hi).multiplyScalar(0.5), scale, depth: Math.min(scale, FIT[2] / size.z) };
  });
  // El centro se suaviza en el mundo (el giro no lo desplaza).
  const world = shots.map((shot) => shot.center.clone().applyMatrix4(shot.view.clone().invert()));
  const [cx, cy, cz] = ['x', 'y', 'z'].map((axis) => smooth(world.map((c) => c[axis]), 3.5));
  // Suavizado, el plano no puede dejar que nada toque el cristal: se abre lo
  // que haga falta y se vuelve a suavizar.
  const room = shots.map((shot, f) => {
    const center = new Vector3(cx[f], cy[f], cz[f]);
    const visible = [...actors, ...hoopParts];
    const reach = new Vector3();
    for (const p of skinned(visible, f)) {
      p.sub(center).applyMatrix4(shot.view);
      reach.max(new Vector3(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)));
    }
    return { scale: Math.min(BOUNDS[0] / reach.x, BOUNDS[1] / reach.y), depth: BOUNDS[2] / reach.z };
  });
  const limit = (wanted, most) => {
    const clamped = wanted.map((value, f) => Math.min(value, most[f]));
    return smooth(clamped, 1.5).map((value, f) => Math.min(value, most[f]));
  };
  const scale = limit(smooth(shots.map((s) => s.scale), 3.5), room.map((r) => r.scale));
  const depth = limit(smooth(shots.map((s) => s.depth), 3.5), room.map((r, f) => Math.min(r.depth, scale[f])));
  const fits = shots.map((shot, f) =>
    new Matrix4()
      .makeScale(scale[f], scale[f], depth[f])
      .multiply(shot.view)
      .multiply(new Matrix4().makeTranslation(-cx[f], -cy[f], -cz[f])),
  );

  // Comprobación: cuánto se salen los puntos de la caja en el peor fotograma.
  const outside = times.map((_, f) => skinned(thin, f).filter((p) => {
    p.applyMatrix4(fits[f]);
    return Math.abs(p.x) > 0.66 || Math.abs(p.y) > 0.46 || Math.abs(p.z) > 0.25;
  }).length / thin.length);
  const worst = outside.indexOf(Math.max(...outside));
  console.log(`  fuera de la caja: ${(outside[worst] * 100).toFixed(1)} % de los puntos como máximo (segundo ${times[worst].toFixed(2)})`);

  return {
    samples,
    palettes: matrices,
    fits,
    seconds: SECONDS,
    // Para tono y sombra de contacto, en la pose de reposo sin retoques.
    posed: samples.map((s) => ({ p: s.p, n: s.n })),
    dense,
    tone: (i, textured) => TONE[samples[i].part] ?? textured,
    label: 'mate',
  };
}
