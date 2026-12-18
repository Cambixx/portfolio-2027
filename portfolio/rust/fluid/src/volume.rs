//! Campo de distancias con signo (SDF) de un volumen hecho de columnas.
//!
//! Cada columna (x, y) del volumen está ocupada entre `z_back` y `z_front`
//! (en vóxeles; negativo = columna vacía). A partir de esa ocupación se calcula
//! la distancia euclídea exacta al borde con la transformada de Felzenszwalb y
//! Huttenlocher ("Distance Transforms of Sampled Functions", 2012), separable en
//! los tres ejes. El resultado se codifica en un byte por vóxel:
//!   valor = 0.5 + distancia / (2 · range), con distancia > 0 fuera del volumen.

use wasm_bindgen::prelude::*;

const INF: f32 = 1e20;

/// Transformada 1D de la distancia al cuadrado sobre `f` (0 en los vóxeles
/// objetivo, INF en el resto). Escribe el resultado en `d`.
fn edt_1d(f: &[f32], d: &mut [f32], v: &mut [usize], z: &mut [f32]) {
    let n = f.len();
    let mut k = 0usize;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for q in 1..n {
        loop {
            let p = v[k];
            let s = ((f[q] + (q * q) as f32) - (f[p] + (p * p) as f32)) / (2.0 * (q as f32 - p as f32));
            if s <= z[k] && k > 0 {
                k -= 1;
                continue;
            }
            if s <= z[k] {
                // k == 0: el nuevo punto sustituye al primero.
                v[0] = q;
                z[0] = -INF;
                z[1] = INF;
                break;
            }
            k += 1;
            v[k] = q;
            z[k] = s;
            z[k + 1] = INF;
            break;
        }
    }
    k = 0;
    for q in 0..n {
        while z[k + 1] < q as f32 {
            k += 1;
        }
        let p = v[k];
        let dq = q as f32 - p as f32;
        d[q] = dq * dq + f[p];
    }
}

/// Distancia al cuadrado (en vóxeles) a la celda objetivo más cercana, en 3D.
fn edt_3d(grid: &mut [f32], nx: usize, ny: usize, nz: usize) {
    let longest = nx.max(ny).max(nz);
    let mut f = vec![0.0f32; longest];
    let mut d = vec![0.0f32; longest];
    let mut v = vec![0usize; longest];
    let mut z = vec![0.0f32; longest + 1];
    let at = |x: usize, y: usize, zz: usize| x + nx * (y + ny * zz);

    for zz in 0..nz {
        for y in 0..ny {
            for x in 0..nx {
                f[x] = grid[at(x, y, zz)];
            }
            edt_1d(&f[..nx], &mut d[..nx], &mut v, &mut z);
            for x in 0..nx {
                grid[at(x, y, zz)] = d[x];
            }
        }
    }
    for zz in 0..nz {
        for x in 0..nx {
            for y in 0..ny {
                f[y] = grid[at(x, y, zz)];
            }
            edt_1d(&f[..ny], &mut d[..ny], &mut v, &mut z);
            for y in 0..ny {
                grid[at(x, y, zz)] = d[y];
            }
        }
    }
    for y in 0..ny {
        for x in 0..nx {
            for zz in 0..nz {
                f[zz] = grid[at(x, y, zz)];
            }
            edt_1d(&f[..nz], &mut d[..nz], &mut v, &mut z);
            for zz in 0..nz {
                grid[at(x, y, zz)] = d[zz];
            }
        }
    }
}

/// Construye el SDF codificado (un byte por vóxel, orden x → y → z).
#[wasm_bindgen]
pub fn bake_sdf(nx: usize, ny: usize, nz: usize, z_front: &[f32], z_back: &[f32], range: f32) -> Vec<u8> {
    let cells = nx * ny * nz;
    let inside = |x: usize, y: usize, zz: usize| {
        let c = x + nx * y;
        let zf = z_front[c];
        let zb = z_back[c];
        let zc = zz as f32 + 0.5;
        zf >= 0.0 && zc >= zb && zc <= zf
    };

    // Distancia desde fuera hasta el volumen y desde dentro hasta el exterior.
    let mut to_inside = vec![INF; cells];
    let mut to_outside = vec![INF; cells];
    for zz in 0..nz {
        for y in 0..ny {
            for x in 0..nx {
                let i = x + nx * (y + ny * zz);
                if inside(x, y, zz) {
                    to_inside[i] = 0.0;
                } else {
                    to_outside[i] = 0.0;
                }
            }
        }
    }
    edt_3d(&mut to_inside, nx, ny, nz);
    edt_3d(&mut to_outside, nx, ny, nz);

    let mut out = vec![0u8; cells];
    for i in 0..cells {
        let signed = if to_inside[i] > 0.0 {
            to_inside[i].sqrt() - 0.5
        } else {
            -(to_outside[i].sqrt() - 0.5)
        };
        let encoded = (0.5 + signed / (2.0 * range)).clamp(0.0, 1.0);
        out[i] = (encoded * 255.0).round() as u8;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn column_sdf_has_correct_sign_and_distance() {
        // Un bloque de 4×4 columnas en el centro, ocupado en z ∈ [4, 12).
        let (nx, ny, nz) = (16, 16, 16);
        let mut zf = vec![-1.0f32; nx * ny];
        let mut zb = vec![-1.0f32; nx * ny];
        for y in 6..10 {
            for x in 6..10 {
                zf[x + nx * y] = 12.0;
                zb[x + nx * y] = 4.0;
            }
        }
        let range = 8.0;
        let sdf = bake_sdf(nx, ny, nz, &zf, &zb, range);
        let decode = |x: usize, y: usize, z: usize| {
            (sdf[x + nx * (y + ny * z)] as f32 / 255.0 - 0.5) * 2.0 * range
        };
        assert!(decode(8, 8, 8) < 0.0, "el centro está dentro");
        assert!(decode(0, 8, 8) > 0.0, "el borde está fuera");
        // Desde x = 2 hasta la primera columna ocupada (x = 6) hay 4 vóxeles.
        assert!((decode(2, 8, 8) - 3.5).abs() < 0.2, "{}", decode(2, 8, 8));
    }
}

#[cfg(test)]
mod bench {
    use super::*;

    #[test]
    #[ignore]
    fn bake_time_logo_size() {
        let (nx, ny, nz) = (176, 123, 67);
        let mut zf = vec![-1.0f32; nx * ny];
        let mut zb = vec![-1.0f32; nx * ny];
        for y in 20..100 {
            for x in 30..150 {
                if (x / 12 + y / 12) % 2 == 0 {
                    zf[x + nx * y] = 41.0;
                    zb[x + nx * y] = 25.0;
                }
            }
        }
        let t = std::time::Instant::now();
        let out = bake_sdf(nx, ny, nz, &zf, &zb, 48.0);
        eprintln!("bake: {:.1} ms ({} vóxeles)", t.elapsed().as_secs_f64() * 1000.0, out.len());
    }
}
