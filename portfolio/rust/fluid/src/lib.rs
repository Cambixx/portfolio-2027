//! Simulación de fluido 2D en una rejilla cuadrada, según "Real-Time Fluid
//! Dynamics for Games" (Jos Stam, 2003): difusión implícita, advección
//! semilagrangiana y proyección para que el campo no tenga divergencia.
//!
//! Cada paso deja el estado codificado en un buffer RGBA8 de `n × n` que el
//! lado JS lee directamente de la memoria del módulo (sin copias) y sube como
//! textura:
//!   R, G → velocidad x, y en [-VEL_RANGE, VEL_RANGE] mapeada a 1..255 (128 = 0)
//!   B    → densidad (la "tinta" que deja el cursor), 0..1
//!   A    → magnitud de la vorticidad, para dar color a los remolinos

use wasm_bindgen::prelude::*;

mod volume;
pub use volume::bake_sdf;

/// Velocidad máxima representable en la textura, en unidades de UV por segundo.
pub const VEL_RANGE: f32 = 4.0;

#[wasm_bindgen]
pub struct Fluid {
    n: usize,
    u: Vec<f32>,
    v: Vec<f32>,
    u_prev: Vec<f32>,
    v_prev: Vec<f32>,
    dens: Vec<f32>,
    dens_prev: Vec<f32>,
    scratch: Vec<f32>,
    texture: Vec<u8>,
    viscosity: f32,
    diffusion: f32,
    velocity_damping: f32,
    density_fade: f32,
    solver_iterations: usize,
}

#[wasm_bindgen]
impl Fluid {
    #[wasm_bindgen(constructor)]
    pub fn new(n: usize) -> Fluid {
        let cells = (n + 2) * (n + 2);
        Fluid {
            n,
            u: vec![0.0; cells],
            v: vec![0.0; cells],
            u_prev: vec![0.0; cells],
            v_prev: vec![0.0; cells],
            dens: vec![0.0; cells],
            dens_prev: vec![0.0; cells],
            scratch: vec![0.0; cells],
            texture: vec![0; n * n * 4],
            viscosity: 0.0,
            diffusion: 0.0,
            velocity_damping: 1.6,
            density_fade: 1.1,
            // Pocas a propósito: el campo conserva algo de divergencia y las
            // partículas se abren en nube en vez de girar sin separarse.
            solver_iterations: 8,
        }
    }

    pub fn size(&self) -> usize {
        self.n
    }

    pub fn vel_range(&self) -> f32 {
        VEL_RANGE
    }

    /// Puntero al buffer RGBA8 dentro de la memoria lineal del módulo.
    pub fn texture_ptr(&self) -> *const u8 {
        self.texture.as_ptr()
    }

    /// Cuánto tardan en calmarse el movimiento y la tinta (por segundo).
    pub fn set_fade(&mut self, velocity_damping: f32, density_fade: f32) {
        self.velocity_damping = velocity_damping.max(0.0);
        self.density_fade = density_fade.max(0.0);
    }

    /// Empuja el fluido en `(x, y)` (UV, 0..1) con velocidad `(dx, dy)` en UV/s.
    /// El impulso y la tinta se reparten con una caída gaussiana de radio `radius`.
    pub fn splat(&mut self, x: f32, y: f32, dx: f32, dy: f32, radius: f32, ink: f32) {
        let n = self.n as f32;
        let r_cells = (radius * n).max(1.0);
        let reach = (r_cells * 2.5).ceil() as i32;
        let cx = x * n + 0.5;
        let cy = y * n + 0.5;
        let inv_r2 = 1.0 / (r_cells * r_cells);
        let (ci, cj) = (cx as i32, cy as i32);
        for j in (cj - reach).max(1)..=(cj + reach).min(self.n as i32) {
            for i in (ci - reach).max(1)..=(ci + reach).min(self.n as i32) {
                let ddx = i as f32 - cx;
                let ddy = j as f32 - cy;
                let w = (-(ddx * ddx + ddy * ddy) * inv_r2).exp();
                if w < 0.01 {
                    continue;
                }
                let k = self.ix(i as usize, j as usize);
                self.u[k] += dx * w;
                self.v[k] += dy * w;
                self.dens[k] = (self.dens[k] + ink * w).min(1.5);
            }
        }
    }

    /// Trazo del cursor: el fluido bajo el segmento `(x0, y0)`–`(x1, y1)` (UV)
    /// toma la velocidad `(dx, dy)`, con borde suave de radio `radius` medido en
    /// alturas de pantalla (`aspect` = ancho / alto, para que el pincel sea
    /// redondo). Como fija la velocidad en vez de sumarla, el resultado no
    /// depende de los FPS ni se dispara si el cursor insiste en un sitio.
    #[allow(clippy::too_many_arguments)]
    pub fn stroke(&mut self, x0: f32, y0: f32, x1: f32, y1: f32, dx: f32, dy: f32, radius: f32, aspect: f32, ink: f32) {
        let n = self.n as f32;
        let aspect = aspect.max(1e-3);
        let radius = radius.max(1.0 / n);
        let (ax, ay) = (x0 * aspect, y0);
        let (ex, ey) = (x1 * aspect - ax, y1 - ay);
        let len2 = ex * ex + ey * ey;
        let inv_len2 = if len2 > 1e-12 { 1.0 / len2 } else { 0.0 };
        let inv_r2 = 1.0 / (radius * radius);
        // Solo las celdas de la caja que envuelve el trazo.
        let first = |c: f32| ((c * n) as i32).clamp(1, self.n as i32) as usize;
        let last = |c: f32| ((c * n) as i32 + 2).clamp(1, self.n as i32) as usize;
        let rx = radius / aspect;
        let (i0, i1) = (first(x0.min(x1) - rx), last(x0.max(x1) + rx));
        let (j0, j1) = (first(y0.min(y1) - radius), last(y0.max(y1) + radius));
        for j in j0..=j1 {
            let py = (j as f32 - 0.5) / n - ay;
            for i in i0..=i1 {
                let px = (i as f32 - 0.5) / n * aspect - ax;
                let t = ((px * ex + py * ey) * inv_len2).clamp(0.0, 1.0);
                let (qx, qy) = (px - ex * t, py - ey * t);
                let q = 1.0 - (qx * qx + qy * qy) * inv_r2;
                if q <= 0.0 {
                    continue;
                }
                let w = q * q;
                let k = self.ix(i, j);
                self.u[k] += (dx - self.u[k]) * w;
                self.v[k] += (dy - self.v[k]) * w;
                self.dens[k] = self.dens[k].max(ink * w);
            }
        }
    }

    /// Avanza la simulación `dt` segundos y actualiza la textura.
    pub fn step(&mut self, dt: f32) {
        let dt = dt.clamp(0.0, 1.0 / 20.0);
        self.velocity_step(dt);
        self.density_step(dt);

        let vel_keep = (-self.velocity_damping * dt).exp();
        let dens_keep = (-self.density_fade * dt).exp();
        for k in 0..self.u.len() {
            self.u[k] *= vel_keep;
            self.v[k] *= vel_keep;
            self.dens[k] *= dens_keep;
        }

        self.write_texture();
    }

    /// Energía cinética media, útil para saber si el fluido está en reposo.
    pub fn energy(&self) -> f32 {
        let sum: f32 = self
            .u
            .iter()
            .zip(&self.v)
            .map(|(u, v)| u * u + v * v)
            .sum();
        sum / (self.n * self.n) as f32
    }
}

impl Fluid {
    #[inline(always)]
    fn ix(&self, i: usize, j: usize) -> usize {
        i + (self.n + 2) * j
    }

    fn velocity_step(&mut self, dt: f32) {
        let (n, iters) = (self.n, self.solver_iterations);

        std::mem::swap(&mut self.u, &mut self.u_prev);
        std::mem::swap(&mut self.v, &mut self.v_prev);
        diffuse(n, Boundary::U, &mut self.u, &self.u_prev, self.viscosity, dt, iters, &mut self.scratch);
        diffuse(n, Boundary::V, &mut self.v, &self.v_prev, self.viscosity, dt, iters, &mut self.scratch);
        project(n, &mut self.u, &mut self.v, &mut self.u_prev, &mut self.v_prev, iters, &mut self.scratch);

        std::mem::swap(&mut self.u, &mut self.u_prev);
        std::mem::swap(&mut self.v, &mut self.v_prev);
        advect(n, Boundary::U, &mut self.u, &self.u_prev, &self.u_prev, &self.v_prev, dt);
        advect(n, Boundary::V, &mut self.v, &self.v_prev, &self.u_prev, &self.v_prev, dt);
        project(n, &mut self.u, &mut self.v, &mut self.u_prev, &mut self.v_prev, iters, &mut self.scratch);
    }

    fn density_step(&mut self, dt: f32) {
        let (n, iters) = (self.n, self.solver_iterations / 2);
        std::mem::swap(&mut self.dens, &mut self.dens_prev);
        diffuse(n, Boundary::Scalar, &mut self.dens, &self.dens_prev, self.diffusion, dt, iters, &mut self.scratch);
        std::mem::swap(&mut self.dens, &mut self.dens_prev);
        advect(n, Boundary::Scalar, &mut self.dens, &self.dens_prev, &self.u, &self.v, dt);
    }

    fn write_texture(&mut self) {
        let n = self.n;
        // El reposo cae exacto en 128: sin deriva al descodificar en el shader.
        let encode = |x: f32| (x / VEL_RANGE * 127.0 + 128.5).clamp(1.0, 255.0) as u8;
        for j in 1..=n {
            for i in 1..=n {
                let k = self.ix(i, j);
                let curl = 0.5
                    * ((self.v[k + 1] - self.v[k - 1]) - (self.u[k + n + 2] - self.u[k - n - 2]))
                    * n as f32;
                let t = ((j - 1) * n + (i - 1)) * 4;
                self.texture[t] = encode(self.u[k]);
                self.texture[t + 1] = encode(self.v[k]);
                self.texture[t + 2] = (self.dens[k].clamp(0.0, 1.0) * 255.0) as u8;
                self.texture[t + 3] = ((curl.abs() * 0.02).clamp(0.0, 1.0) * 255.0) as u8;
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Boundary {
    Scalar,
    U,
    V,
}

#[inline(always)]
fn idx(n: usize, i: usize, j: usize) -> usize {
    i + (n + 2) * j
}

/// Paredes sólidas: la componente normal de la velocidad se refleja en el borde.
fn set_boundary(n: usize, b: Boundary, x: &mut [f32]) {
    for i in 1..=n {
        let flip_x = if b == Boundary::U { -1.0 } else { 1.0 };
        let flip_y = if b == Boundary::V { -1.0 } else { 1.0 };
        x[idx(n, 0, i)] = flip_x * x[idx(n, 1, i)];
        x[idx(n, n + 1, i)] = flip_x * x[idx(n, n, i)];
        x[idx(n, i, 0)] = flip_y * x[idx(n, i, 1)];
        x[idx(n, i, n + 1)] = flip_y * x[idx(n, i, n)];
    }
    x[idx(n, 0, 0)] = 0.5 * (x[idx(n, 1, 0)] + x[idx(n, 0, 1)]);
    x[idx(n, 0, n + 1)] = 0.5 * (x[idx(n, 1, n + 1)] + x[idx(n, 0, n)]);
    x[idx(n, n + 1, 0)] = 0.5 * (x[idx(n, n, 0)] + x[idx(n, n + 1, 1)]);
    x[idx(n, n + 1, n + 1)] = 0.5 * (x[idx(n, n, n + 1)] + x[idx(n, n + 1, n)]);
}

/// Jacobi con doble buffer para los sistemas de difusión y de presión. Cada
/// celda solo lee la iteración anterior, así que no hay dependencias dentro de
/// un barrido y el compilador lo vectoriza (SIMD de WebAssembly). Converge algo
/// más despacio que Gauss-Seidel, pero cada barrido es varias veces más barato.
fn linear_solve(
    n: usize,
    b: Boundary,
    x: &mut [f32],
    x0: &[f32],
    a: f32,
    c: f32,
    iters: usize,
    scratch: &mut [f32],
) {
    let inv_c = 1.0 / c;
    for _ in 0..iters.div_ceil(2) {
        jacobi_sweep(n, scratch, x, x0, a, inv_c);
        set_boundary(n, b, scratch);
        jacobi_sweep(n, x, scratch, x0, a, inv_c);
        set_boundary(n, b, x);
    }
}

fn jacobi_sweep(n: usize, out: &mut [f32], x: &[f32], x0: &[f32], a: f32, inv_c: f32) {
    let row = n + 2;
    for j in 1..=n {
        let r = j * row;
        let up = &x[r - row + 1..r - row + 1 + n];
        let down = &x[r + row + 1..r + row + 1 + n];
        let left = &x[r..r + n];
        let right = &x[r + 2..r + 2 + n];
        let src = &x0[r + 1..r + 1 + n];
        let dst = &mut out[r + 1..r + 1 + n];
        for (((((d, s), l), rt), u), dn) in dst.iter_mut().zip(src).zip(left).zip(right).zip(up).zip(down) {
            *d = (s + a * (l + rt + u + dn)) * inv_c;
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn diffuse(n: usize, b: Boundary, x: &mut [f32], x0: &[f32], rate: f32, dt: f32, iters: usize, scratch: &mut [f32]) {
    let a = dt * rate * (n * n) as f32;
    // Por debajo de este valor la difusión no se aprecia: mejor no pagarla.
    if a < 1e-3 {
        x.copy_from_slice(x0);
        return;
    }
    linear_solve(n, b, x, x0, a, 1.0 + 4.0 * a, iters, scratch);
}

/// Cada celda mira hacia atrás a lo largo de la velocidad e interpola bilinealmente.
fn advect(n: usize, b: Boundary, d: &mut [f32], d0: &[f32], u: &[f32], v: &[f32], dt: f32) {
    let dt0 = dt * n as f32;
    let max = n as f32 + 0.5;
    for j in 1..=n {
        for i in 1..=n {
            let k = idx(n, i, j);
            let x = (i as f32 - dt0 * u[k]).clamp(0.5, max);
            let y = (j as f32 - dt0 * v[k]).clamp(0.5, max);
            let (i0, j0) = (x as usize, y as usize);
            let (s1, t1) = (x - i0 as f32, y - j0 as f32);
            let (s0, t0) = (1.0 - s1, 1.0 - t1);
            d[k] = s0 * (t0 * d0[idx(n, i0, j0)] + t1 * d0[idx(n, i0, j0 + 1)])
                + s1 * (t0 * d0[idx(n, i0 + 1, j0)] + t1 * d0[idx(n, i0 + 1, j0 + 1)]);
        }
    }
    set_boundary(n, b, d);
}

/// Resta el gradiente de presión para dejar un campo sin divergencia (remolinos).
fn project(
    n: usize,
    u: &mut [f32],
    v: &mut [f32],
    p: &mut [f32],
    div: &mut [f32],
    iters: usize,
    scratch: &mut [f32],
) {
    let h = 1.0 / n as f32;
    let row = n + 2;
    for j in 1..=n {
        for i in 1..=n {
            let k = idx(n, i, j);
            div[k] = -0.5 * h * (u[k + 1] - u[k - 1] + v[k + row] - v[k - row]);
            p[k] = 0.0;
        }
    }
    set_boundary(n, Boundary::Scalar, div);
    set_boundary(n, Boundary::Scalar, p);
    linear_solve(n, Boundary::Scalar, p, div, 1.0, 4.0, iters, scratch);
    for j in 1..=n {
        for i in 1..=n {
            let k = idx(n, i, j);
            u[k] -= 0.5 * (p[k + 1] - p[k - 1]) / h;
            v[k] -= 0.5 * (p[k + row] - p[k - row]) / h;
        }
    }
    set_boundary(n, Boundary::U, u);
    set_boundary(n, Boundary::V, v);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splat_moves_ink_downstream() {
        let mut f = Fluid::new(32);
        f.splat(0.3, 0.5, 1.5, 0.0, 0.05, 1.0);
        let n = f.n;
        let ink_center_x = |f: &Fluid| {
            let (mut sum, mut weighted) = (0.0, 0.0);
            for x in 0..n {
                let ink = f.texture[((n / 2) * n + x) * 4 + 2] as f32;
                sum += ink;
                weighted += ink * x as f32;
            }
            weighted / sum
        };
        f.step(1.0 / 60.0);
        let start = ink_center_x(&f);
        for _ in 0..20 {
            f.step(1.0 / 60.0);
        }
        assert!(ink_center_x(&f) > start + 1.0, "la tinta debería avanzar hacia +x");
    }

    #[test]
    fn stroke_sets_the_velocity_along_its_path_only() {
        let mut f = Fluid::new(64);
        for _ in 0..10 {
            f.stroke(0.2, 0.5, 0.6, 0.5, 1.0, 0.0, 0.1, 1.6, 0.5);
        }
        let near = f.ix(26, 32);
        let far = f.ix(26, 58);
        assert!(f.u[near] > 0.9 && f.u[near] <= 1.0, "bajo el trazo toma la velocidad, sin pasarse");
        assert_eq!(f.u[far], 0.0);
    }

    #[test]
    fn rest_is_encoded_exactly() {
        let mut f = Fluid::new(16);
        f.step(1.0 / 60.0);
        assert_eq!((f.texture[0], f.texture[1]), (128, 128));
    }

    #[test]
    fn calms_down_without_input() {
        let mut f = Fluid::new(32);
        f.splat(0.5, 0.5, 1.0, 1.0, 0.1, 1.0);
        let before = f.energy();
        for _ in 0..240 {
            f.step(1.0 / 60.0);
        }
        assert!(f.energy() < before * 0.05);
    }
}


#[cfg(test)]
mod bench {
    use super::*;
    #[test]
    #[ignore]
    fn step_time() {
        let mut f = Fluid::new(128);
        let t = std::time::Instant::now();
        for i in 0..300 {
            f.splat(0.5, 0.5, (i as f32 * 0.1).sin(), 1.0, 0.03, 0.5);
            f.step(1.0 / 60.0);
        }
        eprintln!("step: {:.3} ms", t.elapsed().as_secs_f64() * 1000.0 / 300.0);
    }
}
