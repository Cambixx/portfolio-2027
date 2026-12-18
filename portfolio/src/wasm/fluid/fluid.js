/* @ts-self-types="./fluid.d.ts" */

export class Fluid {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        FluidFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_fluid_free(ptr, 0);
    }
    /**
     * Energía cinética media, útil para saber si el fluido está en reposo.
     * @returns {number}
     */
    energy() {
        const ret = wasm.fluid_energy(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} n
     */
    constructor(n) {
        const ret = wasm.fluid_new(n);
        this.__wbg_ptr = ret;
        FluidFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Cuánto tardan en calmarse el movimiento y la tinta (por segundo).
     * @param {number} velocity_damping
     * @param {number} density_fade
     */
    set_fade(velocity_damping, density_fade) {
        wasm.fluid_set_fade(this.__wbg_ptr, velocity_damping, density_fade);
    }
    /**
     * @returns {number}
     */
    size() {
        const ret = wasm.fluid_size(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Empuja el fluido en `(x, y)` (UV, 0..1) con velocidad `(dx, dy)` en UV/s.
     * El impulso y la tinta se reparten con una caída gaussiana de radio `radius`.
     * @param {number} x
     * @param {number} y
     * @param {number} dx
     * @param {number} dy
     * @param {number} radius
     * @param {number} ink
     */
    splat(x, y, dx, dy, radius, ink) {
        wasm.fluid_splat(this.__wbg_ptr, x, y, dx, dy, radius, ink);
    }
    /**
     * Avanza la simulación `dt` segundos y actualiza la textura.
     * @param {number} dt
     */
    step(dt) {
        wasm.fluid_step(this.__wbg_ptr, dt);
    }
    /**
     * Trazo del cursor: el fluido bajo el segmento `(x0, y0)`–`(x1, y1)` (UV)
     * toma la velocidad `(dx, dy)`, con borde suave de radio `radius` medido en
     * alturas de pantalla (`aspect` = ancho / alto, para que el pincel sea
     * redondo). Como fija la velocidad en vez de sumarla, el resultado no
     * depende de los FPS ni se dispara si el cursor insiste en un sitio.
     * @param {number} x0
     * @param {number} y0
     * @param {number} x1
     * @param {number} y1
     * @param {number} dx
     * @param {number} dy
     * @param {number} radius
     * @param {number} aspect
     * @param {number} ink
     */
    stroke(x0, y0, x1, y1, dx, dy, radius, aspect, ink) {
        wasm.fluid_stroke(this.__wbg_ptr, x0, y0, x1, y1, dx, dy, radius, aspect, ink);
    }
    /**
     * Puntero al buffer RGBA8 dentro de la memoria lineal del módulo.
     * @returns {number}
     */
    texture_ptr() {
        const ret = wasm.fluid_texture_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    vel_range() {
        const ret = wasm.fluid_vel_range(this.__wbg_ptr);
        return ret;
    }
}
if (Symbol.dispose) Fluid.prototype[Symbol.dispose] = Fluid.prototype.free;

/**
 * Construye el SDF codificado (un byte por vóxel, orden x → y → z).
 * @param {number} nx
 * @param {number} ny
 * @param {number} nz
 * @param {Float32Array | number[]} z_front
 * @param {Float32Array | number[]} z_back
 * @param {number} range
 * @returns {Uint8Array}
 */
export function bake_sdf(nx, ny, nz, z_front, z_back, range) {
    const val3 = +nx;
    const val4 = +ny;
    const val5 = +nz;
    const val6 = +range;
    let ptr0, len0, ptr1, len1;
    try {
        ptr0 = passArrayF32ToWasm0(z_front, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArrayF32ToWasm0(z_back, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
        throw e;
    }
    const ret = wasm.bake_sdf(val3, val4, val5, ptr0, len0, ptr1, len1, val6);
    var v7 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v7;
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./fluid_bg.js": import0,
    };
}

const FluidFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_fluid_free(ptr, 1));

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedFloat32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('fluid_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
