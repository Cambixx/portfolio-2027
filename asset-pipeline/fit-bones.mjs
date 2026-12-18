// Convierte una animación guardada vértice a vértice (morph targets) en huesos:
// pocas transformaciones rígidas por fotograma y 4 pesos por vértice, que la
// web ya sabe animar. Alterna resolver transformaciones y pesos (método SSDR,
// Le y Deng 2012).

/** Autovector mayor de una matriz simétrica 4×4 (rotaciones de Jacobi). */
function topEigenvector(a) {
  const v = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 12; sweep++) {
    let off = 0;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += a[p * 4 + q] ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < 4; p++) {
      for (let q = p + 1; q < 4; q++) {
        if (Math.abs(a[p * 4 + q]) < 1e-15) continue;
        const theta = (a[q * 4 + q] - a[p * 4 + p]) / (2 * a[p * 4 + q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.hypot(theta, 1));
        const c = 1 / Math.hypot(t, 1);
        const s = t * c;
        for (let k = 0; k < 4; k++) {
          const kp = a[k * 4 + p];
          const kq = a[k * 4 + q];
          a[k * 4 + p] = c * kp - s * kq;
          a[k * 4 + q] = s * kp + c * kq;
        }
        for (let k = 0; k < 4; k++) {
          const pk = a[p * 4 + k];
          const qk = a[q * 4 + k];
          a[p * 4 + k] = c * pk - s * qk;
          a[q * 4 + k] = s * pk + c * qk;
          const vp = v[k * 4 + p];
          const vq = v[k * 4 + q];
          v[k * 4 + p] = c * vp - s * vq;
          v[k * 4 + q] = s * vp + c * vq;
        }
      }
    }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (a[i * 4 + i] > a[best * 4 + best]) best = i;
  return [v[best], v[4 + best], v[8 + best], v[12 + best]];
}

/** Rotación que mejor lleva x sobre y, dada H = Σ x·yᵀ (método de Horn). */
function rotationFrom([xx, xy, xz, yx, yy, yz, zx, zy, zz]) {
  const [w, x, y, z] = topEigenvector([
    xx + yy + zz, yz - zy, zx - xz, xy - yx,
    yz - zy, xx - yy - zz, xy + yx, zx + xz,
    zx - xz, xy + yx, -xx + yy - zz, yz + zy,
    xy - yx, zx + xz, yz + zy, -xx - yy + zz,
  ]);
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

/** Proyección sobre el símplex (pesos ≥ 0 que suman 1). */
function toSimplex(values) {
  const sorted = [...values].sort((a, b) => b - a);
  let sum = 0;
  let shift = 0;
  for (let i = 0; i < sorted.length; i++) {
    sum += sorted[i];
    const candidate = (sum - 1) / (i + 1);
    if (sorted[i] - candidate > 0) shift = candidate;
  }
  return values.map((v) => Math.max(0, v - shift));
}

function solveWeights(G, h, size) {
  let trace = 0;
  for (let i = 0; i < size; i++) trace += G[i * size + i];
  const step = 1 / (trace || 1);
  let w = new Array(size).fill(1 / size);
  for (let iteration = 0; iteration < 400; iteration++) {
    const next = w.map((value, i) => {
      let gradient = -h[i];
      for (let j = 0; j < size; j++) gradient += G[i * size + j] * w[j];
      return value - step * gradient;
    });
    w = toSimplex(next);
  }
  return w;
}

/**
 * rest: Float64Array V·3; frames: F × Float64Array V·3 (mismos vértices).
 * Devuelve por vértice 4 huesos y pesos, y por fotograma las matrices 3×4
 * (por filas) que llevan el reposo a ese instante.
 */
export function fitBones(rest, frames, { count, iterations = 10, rnd }) {
  const V = rest.length / 3;
  const F = frames.length;

  // Arranque: k-medias sobre la trayectoria de cada vértice (juntos en el
  // espacio y en el movimiento).
  const picks = Array.from({ length: 12 }, (_, i) => Math.round((i * (F - 1)) / 11));
  const features = Array.from({ length: V }, (_, v) => picks.flatMap((f) => [frames[f][v * 3], frames[f][v * 3 + 1], frames[f][v * 3 + 2]]));
  const distance = (a, b) => a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0);
  const centers = [features[Math.floor(rnd() * V)].slice()];
  const nearest = features.map((f) => distance(f, centers[0]));
  while (centers.length < count) {
    let target = rnd() * nearest.reduce((a, b) => a + b, 0);
    let v = 0;
    while (v < V - 1 && (target -= nearest[v]) > 0) v++;
    centers.push(features[v].slice());
    features.forEach((f, i) => (nearest[i] = Math.min(nearest[i], distance(f, centers.at(-1)))));
  }
  const owner = new Int32Array(V);
  for (let pass = 0; pass < 12; pass++) {
    features.forEach((f, v) => {
      let best = Infinity;
      centers.forEach((c, b) => {
        const d = distance(f, c);
        if (d < best) [best, owner[v]] = [d, b];
      });
    });
    centers.forEach((c, b) => {
      const members = features.filter((_, v) => owner[v] === b);
      if (members.length) c.forEach((_, i) => (c[i] = members.reduce((s, m) => s + m[i], 0) / members.length));
    });
  }

  const joints = Array.from({ length: V }, (_, v) => [owner[v]]);
  const weights = Array.from({ length: V }, () => [1]);
  const transforms = new Float64Array(F * count * 12);
  for (let f = 0; f < F; f++) for (let b = 0; b < count; b++) transforms.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], (f * count + b) * 12);

  const apply = (f, b, v, out) => {
    const o = (f * count + b) * 12;
    const x = rest[v * 3];
    const y = rest[v * 3 + 1];
    const z = rest[v * 3 + 2];
    for (let r = 0; r < 3; r++) out[r] = transforms[o + r * 4] * x + transforms[o + r * 4 + 1] * y + transforms[o + r * 4 + 2] * z + transforms[o + r * 4 + 3];
    return out;
  };

  const solveTransforms = () => {
    const predicted = frames.map((_, f) => {
      const p = new Float64Array(V * 3);
      const out = [0, 0, 0];
      for (let v = 0; v < V; v++) {
        joints[v].forEach((b, k) => {
          apply(f, b, v, out);
          for (let r = 0; r < 3; r++) p[v * 3 + r] += weights[v][k] * out[r];
        });
      }
      return p;
    });
    for (let b = 0; b < count; b++) {
      const members = [];
      for (let v = 0; v < V; v++) {
        const k = joints[v].indexOf(b);
        if (k >= 0 && weights[v][k] > 0) members.push([v, weights[v][k]]);
      }
      if (members.length < 3) continue;
      let w2 = 0;
      const center = [0, 0, 0];
      for (const [v, w] of members) {
        w2 += w * w;
        for (let r = 0; r < 3; r++) center[r] += w * w * rest[v * 3 + r];
      }
      for (let r = 0; r < 3; r++) center[r] /= w2;
      const out = [0, 0, 0];
      for (let f = 0; f < F; f++) {
        // Lo que le queda por explicar a este hueso.
        const residual = members.map(([v, w]) => {
          apply(f, b, v, out);
          return [0, 1, 2].map((r) => frames[f][v * 3 + r] - (predicted[f][v * 3 + r] - w * out[r]));
        });
        const target = [0, 0, 0];
        members.forEach(([, w], i) => {
          for (let r = 0; r < 3; r++) target[r] += w * residual[i][r];
        });
        for (let r = 0; r < 3; r++) target[r] /= w2;
        const H = new Array(9).fill(0);
        members.forEach(([v, w], i) => {
          for (let r = 0; r < 3; r++) {
            const x = rest[v * 3 + r] - center[r];
            for (let c = 0; c < 3; c++) H[r * 3 + c] += w * x * (residual[i][c] - w * target[c]);
          }
        });
        const R = rotationFrom(H);
        const o = (f * count + b) * 12;
        const before = members.map(([v]) => apply(f, b, v, [0, 0, 0]));
        for (let r = 0; r < 3; r++) {
          transforms[o + r * 4] = R[r * 3];
          transforms[o + r * 4 + 1] = R[r * 3 + 1];
          transforms[o + r * 4 + 2] = R[r * 3 + 2];
          transforms[o + r * 4 + 3] = target[r] - (R[r * 3] * center[0] + R[r * 3 + 1] * center[1] + R[r * 3 + 2] * center[2]);
        }
        members.forEach(([v, w], i) => {
          apply(f, b, v, out);
          for (let r = 0; r < 3; r++) predicted[f][v * 3 + r] += w * (out[r] - before[i][r]);
        });
      }
    }
  };

  const solveAllWeights = () => {
    const out = [0, 0, 0];
    for (let v = 0; v < V; v++) {
      // Candidatos: los huesos que solos explican mejor el vértice.
      const errors = Array.from({ length: count }, (_, b) => {
        let error = 0;
        for (let f = 0; f < F; f++) {
          apply(f, b, v, out);
          for (let r = 0; r < 3; r++) error += (frames[f][v * 3 + r] - out[r]) ** 2;
        }
        return [b, error];
      }).sort((a, b) => a[1] - b[1]);
      const solve = (bones) => {
        const size = bones.length;
        const columns = bones.map((b) => {
          const column = new Float64Array(F * 3);
          for (let f = 0; f < F; f++) column.set(apply(f, b, v, out), f * 3);
          return column;
        });
        const G = new Array(size * size).fill(0);
        const h = new Array(size).fill(0);
        for (let i = 0; i < size; i++) {
          for (let f = 0; f < F; f++) for (let r = 0; r < 3; r++) h[i] += columns[i][f * 3 + r] * frames[f][v * 3 + r];
          for (let j = i; j < size; j++) {
            let dot = 0;
            for (let k = 0; k < F * 3; k++) dot += columns[i][k] * columns[j][k];
            G[i * size + j] = G[j * size + i] = dot;
          }
        }
        // Con pesos que suman 1, restar la media no cambia el resultado y hace
        // converger mucho antes.
        const mean = new Float64Array(F * 3);
        for (const column of columns) for (let k = 0; k < F * 3; k++) mean[k] += column[k] / size;
        const Gc = new Array(size * size).fill(0);
        const hc = new Array(size).fill(0);
        for (let i = 0; i < size; i++) {
          for (let k = 0; k < F * 3; k++) {
            const a = columns[i][k] - mean[k];
            const target = frames[(k / 3) | 0][v * 3 + (k % 3)] - mean[k];
            hc[i] += a * target;
            for (let j = 0; j < size; j++) Gc[i * size + j] += a * (columns[j][k] - mean[k]);
          }
        }
        return solveWeights(Gc, hc, size);
      };
      const candidates = errors.slice(0, 7).map(([b]) => b);
      const first = solve(candidates);
      const top = candidates.map((b, i) => [b, first[i]]).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([b]) => b);
      const final = solve(top);
      joints[v] = top;
      weights[v] = final;
    }
  };

  for (let iteration = 0; iteration < iterations; iteration++) {
    solveTransforms();
    solveAllWeights();
  }
  solveTransforms();

  // Error medio y máximo (en las unidades del modelo).
  let sum = 0;
  let worst = 0;
  const out = [0, 0, 0];
  for (let f = 0; f < F; f++) {
    for (let v = 0; v < V; v++) {
      const p = [0, 0, 0];
      joints[v].forEach((b, k) => {
        apply(f, b, v, out);
        for (let r = 0; r < 3; r++) p[r] += weights[v][k] * out[r];
      });
      const d = Math.hypot(p[0] - frames[f][v * 3], p[1] - frames[f][v * 3 + 1], p[2] - frames[f][v * 3 + 2]);
      sum += d * d;
      worst = Math.max(worst, d);
    }
  }
  return { joints, weights, transforms, error: { rms: Math.sqrt(sum / (F * V)), max: worst } };
}
