/* tslint:disable */
/* eslint-disable */

export class Fluid {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Energía cinética media, útil para saber si el fluido está en reposo.
     */
    energy(): number;
    constructor(n: number);
    /**
     * Cuánto tardan en calmarse el movimiento y la tinta (por segundo).
     */
    set_fade(velocity_damping: number, density_fade: number): void;
    size(): number;
    /**
     * Empuja el fluido en `(x, y)` (UV, 0..1) con velocidad `(dx, dy)` en UV/s.
     * El impulso y la tinta se reparten con una caída gaussiana de radio `radius`.
     */
    splat(x: number, y: number, dx: number, dy: number, radius: number, ink: number): void;
    /**
     * Avanza la simulación `dt` segundos y actualiza la textura.
     */
    step(dt: number): void;
    /**
     * Trazo del cursor: el fluido bajo el segmento `(x0, y0)`–`(x1, y1)` (UV)
     * toma la velocidad `(dx, dy)`, con borde suave de radio `radius` medido en
     * alturas de pantalla (`aspect` = ancho / alto, para que el pincel sea
     * redondo). Como fija la velocidad en vez de sumarla, el resultado no
     * depende de los FPS ni se dispara si el cursor insiste en un sitio.
     */
    stroke(x0: number, y0: number, x1: number, y1: number, dx: number, dy: number, radius: number, aspect: number, ink: number): void;
    /**
     * Puntero al buffer RGBA8 dentro de la memoria lineal del módulo.
     */
    texture_ptr(): number;
    vel_range(): number;
}

/**
 * Construye el SDF codificado (un byte por vóxel, orden x → y → z).
 */
export function bake_sdf(nx: number, ny: number, nz: number, z_front: Float32Array | number[], z_back: Float32Array | number[], range: number): Uint8Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_fluid_free: (a: number, b: number) => void;
    readonly bake_sdf: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly fluid_energy: (a: number) => number;
    readonly fluid_new: (a: number) => number;
    readonly fluid_set_fade: (a: number, b: number, c: number) => void;
    readonly fluid_size: (a: number) => number;
    readonly fluid_splat: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly fluid_step: (a: number, b: number) => void;
    readonly fluid_stroke: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => void;
    readonly fluid_texture_ptr: (a: number) => number;
    readonly fluid_vel_range: (a: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
