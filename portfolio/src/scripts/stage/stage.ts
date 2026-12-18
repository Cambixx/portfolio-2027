// Escena del hero. Funciona igual dentro de un Web Worker (OffscreenCanvas)
// que en el hilo principal, así que no toca el DOM: recibe mensajes ToStage y
// emite mensajes FromStage.
//
// Reproduce el sistema "volume particles" de igloo.inc con el logo CR:
// - el logo es un campo de distancias 3D (SDF) que Rust/WASM construye al cargar
//   a partir de las columnas que saca asset-pipeline/generate-logo.mjs del GLB;
// - 150 000 partículas simuladas en la GPU (posición y velocidad en texturas
//   float) que viven dentro de la caja, caen hacia la superficie del SDF y las
//   empuja un fluido 2D en espacio de pantalla (también Rust/WASM);
// - cada partícula se dibuja como una esfera falsa iluminada, en plata.
import * as THREE from 'three';
import { createPoser, loadFigure, type Figure } from './figures';
import { createGpuTimer } from './gpu-timer';
import initWasm, { bake_sdf, Fluid } from '../../wasm/fluid/fluid.js';
import { SDF_RANGE_VOXELS } from './protocol';
import type { FromStage, StageColors, StageInit, ToStage, TunnelWords } from './protocol';
import { createTunnel } from './tunnel';
import {
  particlesFragment,
  particlesVertex,
  simFragment,
  simVertex,
} from './shaders';

const FLUID_SIZE = 128;
const PARTICLES_DESKTOP = 150_000;
const PARTICLES_MOBILE = 70_000;
const PARTICLE_DIAMETER = 0.0058; // en unidades de la caja
const CAMERA_Z = 6;
const FOV = 30;
const WARMUP_STEPS = 90;
const LIGHT_DIR = new THREE.Vector3(-0.5, 0.75, 0.6).normalize();
// Luz de las partículas sobre el papel: la cara iluminada y las que se mueven.
const GLOW = '#9fc4c6';
const FLUID_DAMPING = 1.2; // por segundo: cuanto menor, más larga la estela
const ENTRY_FLOW = 0.4; // velocidad (UV/s) con la que se abre el hueco al entrar

const LAYER_MAIN = 1;
// Ciclo de formas: el logo y las figuras animadas (figures.ts) se alternan; cada
// figura indica cuánto se queda (lo que dura su gesto).
const MORPH_SECONDS = 1.4; // transición entre formas
const MORPH_SWITCH = 0.3; // hasta aquí se suelta la anterior; después llega la nueva
const GATHER_BOOST = 1.6; // atracción extra al volver al logo (se apaga en 1 s)
const LOGO_HOLD_SECONDS = 3;
const CYCLE_AFTER_REVEAL = 2.6; // empieza cuando la entrada ya ha terminado
// Tope de 60 FPS: en pantallas de 120 Hz se dibuja un fotograma de cada dos
// (la simulación va por tiempo, así que se mueve igual). Margen para el jitter.
const MIN_FRAME_MS = 1000 / 60 - 4;
// Antialiasing (MSAA 4×) solo en pantallas de baja densidad: en Retina no se
// aprecia y multiplica el coste de cada píxel.
const MSAA_MAX_DPR = 1.5;

type Emit = (message: FromStage) => void;

type LogoMeta = {
  nx: number;
  ny: number;
  nz: number;
  voxel: number;
  box: [number, number, number];
  zScale: number;
  empty: number;
};

const hexToVec3 = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

async function fetchOk(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No se pudo cargar ${url}`);
  return response;
}

/**
 * Datos del logo: se descarga la versión gzip (21 KB en vez de 152 KB) y se
 * descomprime con DecompressionStream; si no está disponible o falla, la normal.
 */
async function loadLogoData(url: string) {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const response = await fetchOk(url.replace(/\.bin$/, '.gzbin'));
      const stream = response.body!.pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).arrayBuffer();
    } catch {
      // continúa con la versión sin comprimir
    }
  }
  return (await fetchOk(url)).arrayBuffer();
}

function floatTexture(data: Float32Array, side: number) {
  const texture = new THREE.DataTexture(data, side, side, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** SDF 3D (Rust) a partir de las columnas del logo. */
function buildLogoVolume(meta: LogoMeta, bin: ArrayBuffer) {
  const { nx, ny, nz, zScale, empty } = meta;
  const columns = nx * ny;
  const depth = new Uint16Array(bin, 0, columns * 2);

  const front = new Float32Array(columns);
  const back = new Float32Array(columns);
  for (let k = 0; k < columns; k++) {
    front[k] = depth[k] === empty ? -1 : depth[k] / zScale;
    back[k] = depth[columns + k] === empty ? -1 : depth[columns + k] / zScale;
  }

  const t0 = performance.now();
  const sdf = bake_sdf(nx, ny, nz, front, back, SDF_RANGE_VOXELS);
  const bakeMs = performance.now() - t0;

  return { volume: volumeTexture(sdf, nx, ny, nz), bakeMs };
}

function volumeTexture(sdf: Uint8Array, nx: number, ny: number, nz: number) {
  const volume = new THREE.Data3DTexture(sdf, nx, ny, nz);
  volume.format = THREE.RedFormat;
  volume.type = THREE.UnsignedByteType;
  volume.minFilter = THREE.LinearFilter;
  volume.magFilter = THREE.LinearFilter;
  volume.unpackAlignment = 1;
  volume.needsUpdate = true;
  return volume;
}

export function createStage(emit: Emit) {
  let renderer: THREE.WebGLRenderer;
  let fluid: Fluid;
  let wasmMemory: WebAssembly.Memory;
  let fluidTexture: THREE.DataTexture;

  let width = 1;
  let height = 1;
  let dpr = 1;
  let reducedMotion = false;
  let visible = true;
  let revealStart = -1;
  let running = false;
  let frameHandle = 0;
  let lastTime = 0;
  let simClock = 0;
  let lastAnchor = { x: -1, y: -1 };
  let bakeMs = 0;
  let particleCount = 0;
  let gpuTimer: ReturnType<typeof createGpuTimer> = null;
  // Formas: 0 = logo, i = figures[i - 1]; la actual y la transición.
  const figures: Figure[] = [];
  let poser: ReturnType<typeof createPoser> | null = null;
  let shapeIndex = 0;
  let shapeHold = 0;
  let figureTime = 0;
  let morph = -1; // < 0 = sin transición; 0–1 = avance
  let switched = false; // la transición ya cambió a la forma siguiente

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
  camera.position.z = CAMERA_Z;
  const screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const simScene = new THREE.Scene();

  // La caja contenedora: partículas y aristas comparten su espacio.
  const container = new THREE.Group();
  scene.add(container);
  const box = new THREE.Vector3(1, 1, 1);

  let simRead: THREE.WebGLRenderTarget;
  let simWrite: THREE.WebGLRenderTarget;
  let simFirstFrame = true;

  // Puntero (NDC) suavizado y su rastro sobre el fluido.
  const pointer = new THREE.Vector2();
  const pointerSmooth = new THREE.Vector2();
  const autopilot = new THREE.Vector2();
  const center = new THREE.Vector2();
  let pointerActive = false;
  let lastPointerMove = -Infinity;
  const prevFluidUv = new THREE.Vector2(-1, -1);
  let prevFromPointer = false; // quién dejó prevFluidUv: el cursor o el piloto

  const mvp = new THREE.Matrix4();
  const inverseRotation = new THREE.Quaternion();

  let simMaterial: THREE.ShaderMaterial;
  let particlesMaterial: THREE.ShaderMaterial;
  let boxLines: THREE.LineSegments;

  // Entrada en la caja con el scroll (0 = hero, 1 = fin del túnel).
  let enterTarget = 0;
  let enter = 0;
  let tunnel: ReturnType<typeof createTunnel> | null = null;
  let pendingWords: TunnelWords | null = null;
  let boxFade = 1;
  let particlePoints: THREE.Points;
  let staticFrameDone = false;
  const fog = new THREE.Fog(0xffffff, 1000, 2000);
  scene.fog = fog;

  // Métricas para la etiqueta del hero.
  let statsTimer = 0;
  let statsFrames = 0;
  let statsStepMs = 0;

  async function init(message: StageInit) {
    width = message.width;
    height = message.height;
    dpr = message.dpr;
    reducedMotion = message.reducedMotion;

    // Canvas transparente: el papel milimetrado lo pinta el CSS de la sección
    // (antes era un pase de pantalla completa en cada fotograma).
    renderer = new THREE.WebGLRenderer({
      canvas: message.canvas as HTMLCanvasElement,
      antialias: dpr < MSAA_MAX_DPR,
      alpha: true,
      powerPreference: 'high-performance',
    });
    if (!renderer.extensions.has('EXT_color_buffer_float')) {
      throw new Error('El navegador no puede renderizar a texturas float');
    }
    if (message.perf) gpuTimer = createGpuTimer(renderer.getContext() as WebGL2RenderingContext);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);

    let loaded = 0;
    const tick = <T,>(p: Promise<T>) =>
      p.then((value) => {
        loaded += 1;
        emit({ type: 'progress', value: loaded / 4 });
        return value;
      });

    const [wasm, meta, bin] = await Promise.all([
      tick(initWasm()),
      tick(fetchOk(message.assets.logoMeta).then((r) => r.json() as Promise<LogoMeta>)),
      tick(loadLogoData(message.assets.logoData)),
    ]);

    wasmMemory = wasm.memory;
    fluid = new Fluid(FLUID_SIZE);
    fluid.set_fade(FLUID_DAMPING, 1.6);
    fluidTexture = new THREE.DataTexture(fluidView(), FLUID_SIZE, FLUID_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
    fluidTexture.minFilter = THREE.LinearFilter;
    fluidTexture.magFilter = THREE.LinearFilter;
    fluidTexture.needsUpdate = true;

    const logo = buildLogoVolume(meta, bin);
    bakeMs = logo.bakeMs;
    box.set(...meta.box);

    const count = Math.min(width, height) < 760 ? PARTICLES_MOBILE : PARTICLES_DESKTOP;
    particleCount = count;
    buildScene(message.colors, count, meta, logo.volume);
    resize(width, height, dpr);

    // Como igloo: la simulación corre un rato antes de enseñarse, para que las
    // partículas ya hayan encontrado la superficie.
    for (let i = 0; i < WARMUP_STEPS; i++) simulate(1 / 60, -1);
    emit({ type: 'progress', value: 1 });
    emit({ type: 'ready' });
    start();
  }

  /** Vista sobre el buffer RGBA que escribe Rust; se rehace si la memoria crece. */
  function fluidView() {
    return new Uint8Array(wasmMemory.buffer, fluid.texture_ptr(), FLUID_SIZE * FLUID_SIZE * 4);
  }

  function buildScene(
    colors: StageColors,
    count: number,
    meta: LogoMeta,
    volume: THREE.Data3DTexture,
  ) {
    // Estado inicial: posiciones aleatorias dentro de la caja, que además son
    // el "origen" al que cada partícula tiende débilmente.
    const side = Math.max(Math.ceil(Math.sqrt(count) / 4) * 4, 4);
    const pos = new Float32Array(side * side * 4);
    for (let i = 0; i < side * side; i++) {
      pos[i * 4] = (Math.random() - 0.5) * box.x;
      pos[i * 4 + 1] = (Math.random() - 0.5) * box.y;
      pos[i * 4 + 2] = (Math.random() - 0.5) * box.z;
      pos[i * 4 + 3] = Math.random();
    }
    const initialPos = floatTexture(pos, side);
    const initialVel = floatTexture(new Float32Array(side * side * 4), side);
    const origTexture = floatTexture(pos.slice(), side);

    const targetOptions = {
      count: 2,
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    };
    simRead = new THREE.WebGLRenderTarget(side, side, targetOptions);
    simWrite = new THREE.WebGLRenderTarget(side, side, targetOptions);

    poser = createPoser(renderer, screenCamera);
    simMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: simVertex,
      fragmentShader: simFragment,
      uniforms: {
        tPos: { value: initialPos },
        tVel: { value: initialVel },
        tOrig: { value: origTexture },
        uFluid: { value: fluidTexture },
        tVolume: { value: volume },
        uGather: { value: 1 },
        uScatter: { value: 0 },
        tTarget: { value: null },
        tTargetNormal: { value: null },
        tTargetPrev: { value: null },
        uCarry: { value: 0 },
        uSamples: { value: 1 },
        uFigure: { value: 0 },
        uFigurePull: { value: 0 },
        uTurbulence: { value: 0 },
        uMVP: { value: mvp },
        uRight: { value: new THREE.Vector3(1, 0, 0) },
        uUp: { value: new THREE.Vector3(0, 1, 0) },
        uBox: { value: box },
        uTexel: { value: new THREE.Vector3(1 / meta.nx, 1 / meta.ny, 1 / meta.nz) },
        uDistScale: { value: SDF_RANGE_VOXELS * meta.voxel },
        uRotation: { value: 0 },
        uLightDir: { value: LIGHT_DIR },
        uVelRange: { value: fluid.vel_range() },
        uTime: { value: 0 },
        uDt: { value: 1 },
        uInteract: { value: 0 },
        uShowNoise: { value: reducedMotion ? 0 : 1 },
        uHole: { value: 0 },
        uAspect: { value: 1 },
      },
    });
    simScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), simMaterial));

    // Una partícula por texel: aRef apunta a su texel de la simulación.
    const ref = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      ref[i * 2] = ((i % side) + 0.5) / side;
      ref[i * 2 + 1] = (Math.floor(i / side) + 0.5) / side;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('aRef', new THREE.BufferAttribute(ref, 2));
    particlesMaterial = new THREE.ShaderMaterial({
      vertexShader: particlesVertex,
      fragmentShader: particlesFragment,
      transparent: true,
      depthWrite: true,
      uniforms: {
        tPos: { value: initialPos },
        tVel: { value: initialVel },
        uSize: { value: 10 },
        uResY: { value: 1 },
        uLightDir: { value: LIGHT_DIR },
        uSilver: { value: hexToVec3('#c5c9d0') },
        uGlow: { value: hexToVec3(GLOW) },
        uAlpha: { value: reducedMotion ? 1 : 0 },
        uInitialGlow: { value: reducedMotion ? 0 : 1 },
      },
    });
    particlePoints = new THREE.Points(geometry, particlesMaterial);
    particlePoints.frustumCulled = false;
    particlePoints.layers.set(LAYER_MAIN);
    container.add(particlePoints);

    // Aristas de la caja.
    boxLines = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({
        color: new THREE.Color().setRGB(...hexToVec3(colors.ink).toArray()),
        transparent: true,
        opacity: 0,
      }),
    );
    boxLines.scale.copy(box);
    boxLines.layers.set(LAYER_MAIN);
    container.add(boxLines);

    // Túnel detrás de la caja, con niebla del color del papel.
    const ink = new THREE.Color().setRGB(...hexToVec3(colors.ink).toArray());
    const paper = new THREE.Color().setRGB(...hexToVec3(colors.paper).toArray());
    tunnel = createTunnel(box, ink);
    container.add(tunnel.group);
    if (pendingWords) tunnel.setWords(pendingWords);
    fog.color.copy(paper);
  }

  function visibleSize() {
    const h = 2 * CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    return { w: h * camera.aspect, h };
  }

  function resize(w: number, h: number, ratio: number) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    dpr = ratio;
    if (!renderer) return;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    staticFrameDone = false;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (!particlesMaterial) return;

    const view = visibleSize();
    const portrait = width < height;
    // Escala de la caja a la pantalla: en horizontal manda el alto, en vertical
    // el ancho (con hueco para el nombre arriba y el menú abajo).
    const scale = portrait
      ? (view.w * 0.9) / box.x
      : Math.min((view.h * 0.6) / box.y, (view.w * 0.47) / box.x);
    container.scale.setScalar(scale);
    container.position.set(0, portrait ? -view.h * 0.03 : -view.h * 0.01, 0);

    particlesMaterial.uniforms.uSize.value = (PARTICLE_DIAMETER * scale * CAMERA_Z * 1300) / view.h;
    particlesMaterial.uniforms.uResY.value = height * dpr;
  }

  function updateFluidInput(now: number, dt: number) {
    if (reducedMotion || dt <= 0) return;

    let target: THREE.Vector2 | null = null;
    if (pointerActive) {
      target = pointer;
    } else if (now - lastPointerMove > 2500 && shapeIndex === 0 && morph < 0) {
      // Piloto automático: un recorrido lento sobre el logo, para que el fluido
      // siga vivo en táctil o cuando nadie mueve el ratón.
      const t = now / 1000;
      target = autopilot.set(Math.sin(t * 0.6) * 0.3, Math.sin(t * 1.1) * 0.15);
    }
    if (!target) {
      prevFluidUv.set(-1, -1);
      return;
    }
    // Al pasar del piloto automático al cursor (o al revés) no se unen con un
    // trazo: sería un brochazo de un punto al otro.
    if (pointerActive !== prevFromPointer) prevFluidUv.set(-1, -1);
    prevFromPointer = pointerActive;

    const u = target.x * 0.5 + 0.5;
    const v = target.y * 0.5 + 0.5;
    if (prevFluidUv.x >= 0) {
      const aspect = width / height;
      const vx = (u - prevFluidUv.x) / dt;
      const vy = (v - prevFluidUv.y) / dt;
      const speed = Math.hypot(vx * aspect, vy); // alturas de pantalla por segundo
      if (speed > 0.02) {
        // Como en igloo, el fluido va más rápido que el cursor (unas 2,4 veces).
        const gain = (pointerActive ? 2.4 : 1.4) * Math.min(1, 1.5 / speed);
        // Un trazo continuo desde la posición anterior; más ancho cuanto más rápido.
        const radius = pointerActive ? 0.05 + 0.04 * Math.min(1, speed / 1.5) : 0.05;
        fluid.stroke(prevFluidUv.x, prevFluidUv.y, u, v, vx * gain, vy * gain, radius, aspect, Math.min(0.3, speed * 0.15));
      }
    }
    prevFluidUv.set(u, v);
  }

  /**
   * Al acercarse a la caja se abre un hueco en el centro de la pantalla por el
   * que entra la cámara: el shader de simulación empuja hacia fuera las
   * partículas que quedan dentro (uHole) y el fluido de Rust añade un remolino
   * alrededor, la misma reacción que provoca el cursor. Si se vuelve atrás, el
   * hueco se cierra y el logo se recompone.
   */
  function partForEntry(approach: number, dt: number) {
    const u = simMaterial.uniforms;
    u.uAspect.value = width / height;
    // El hueco crece despacio: va justo por delante de la cámara, sin vaciar la caja.
    u.uHole.value = reducedMotion ? 0 : THREE.MathUtils.smoothstep(approach, 0, 1) * 0.55;
    if (reducedMotion || approach <= 0.002 || approach >= 0.995) return;
    // Remolino tangencial (sin divergencia, así el solver no lo anula). El
    // impulso se suma cada fotograma: se escala con dt para no depender de los FPS.
    const aspect = width / height;
    const flow = ENTRY_FLOW * THREE.MathUtils.smoothstep(approach, 0, 0.1) * (1 - THREE.MathUtils.smoothstep(approach, 0.5, 0.9));
    const kick = flow * FLUID_DAMPING * dt;
    const ring = 0.06 + u.uHole.value * 0.5;
    const directions = 10;
    for (let i = 0; i < directions; i++) {
      const a = (i / directions) * Math.PI * 2;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      fluid.splat(0.5 + (cx * ring) / aspect, 0.5 + cy * ring, (-cy * kick) / aspect, cx * kick, 0.04, 0.05 * flow);
    }
  }

  /** Un paso de simulación. `reveal` < 0 = todavía oculto (calentamiento). */
  function simulate(dt: number, reveal: number) {
    simClock += dt;
    const u = simMaterial.uniforms;
    u.uTime.value = simClock;
    u.uDt.value = dt * 60;

    // Tiempos de la entrada, como la línea de tiempo de igloo.
    if (!reducedMotion && reveal >= 0) {
      u.uShowNoise.value = 1 - THREE.MathUtils.smoothstep(reveal, 0.6, 2.1);
      u.uInteract.value = THREE.MathUtils.smoothstep(reveal, 1.0, 2.0);
    }

    container.updateMatrixWorld();
    camera.updateMatrixWorld();
    mvp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(container.matrixWorld);
    inverseRotation.copy(container.quaternion).invert();
    u.uRight.value.set(1, 0, 0).applyQuaternion(inverseRotation);
    u.uUp.value.set(0, 1, 0).applyQuaternion(inverseRotation);

    if (!simFirstFrame) {
      u.tPos.value = simRead.textures[0];
      u.tVel.value = simRead.textures[1];
    }
    gpuTimer?.begin('sim');
    const figure = figures[shapeIndex - 1];
    if (figure) {
      figureTime += dt;
      u.uSamples.value = figure.meta.samples;
      u.uCarry.value = figure.meta.carry ?? 0;
      const posed = poser!.update(figure, figureTime);
      u.tTarget.value = posed.positions;
      u.tTargetNormal.value = posed.normals;
      u.tTargetPrev.value = posed.previous;
    }
    renderer.setRenderTarget(simWrite);
    renderer.render(simScene, screenCamera);
    gpuTimer?.end('sim');
    [simRead, simWrite] = [simWrite, simRead];
    simFirstFrame = false;
    particlesMaterial.uniforms.tPos.value = simRead.textures[0];
    particlesMaterial.uniforms.tVel.value = simRead.textures[1];
  }

  function frame(time: number) {
    if (!running) return;
    frameHandle = requestFrame(frame);
    if (lastTime && time - lastTime < MIN_FRAME_MS) return;
    gpuTimer?.tick();
    const dt = lastTime ? Math.min((time - lastTime) / 1000, 1 / 20) : 1 / 60;
    lastTime = time;

    // Seguir al puntero con inercia: la caja se inclina un poco y el logo gira
    // dentro de ella hacia el cursor.
    const follow = reducedMotion ? 0 : 1 - Math.exp(-dt * 3);
    pointerSmooth.lerp(pointerActive ? pointer : center, follow);

    // Entrada en la caja: acercarse (approach), recorrer el túnel (inside) y
    // fundir al papel al final (fadeOut), para enlazar con la sección siguiente.
    enter += (enterTarget - enter) * (reducedMotion ? 1 : 1 - Math.exp(-dt * 8));
    // Tramos: acercarse (0–0.24), túnel (0.18–0.66, llegando al título de la
    // sección siguiente), desvanecerse (0.58–0.7). Del 0.7 al 1 el título queda
    // quieto mientras suben los proyectos por debajo (ver Gallery.astro).
    const approach = THREE.MathUtils.smoothstep(enter, 0, 0.24);
    const inside = THREE.MathUtils.smoothstep(enter, 0.18, 0.66);
    const fadeOut = THREE.MathUtils.smoothstep(enter, 0.58, 0.7);
    const calm = 1 - approach;

    container.rotation.y = pointerSmooth.x * 0.16 * calm;
    container.rotation.x = -pointerSmooth.y * 0.1 * calm;
    const rotation = reducedMotion ? 0 : (pointerSmooth.x * 0.45 + Math.sin((time / 1000) * 0.3) * 0.08) * calm;
    simMaterial.uniforms.uRotation.value = rotation;
    updateCamera(approach, inside, fadeOut);

    // Rendimiento: dentro del túnel las partículas ya son invisibles (alfa 0
    // desde enter = 0.26), así que no se simulan ni se dibujan; al volver
    // atrás continúan desde donde estaban.
    const particlesHidden = revealStart >= 0 && enter > 0.27;
    particlePoints.visible = !particlesHidden;

    // Fluido (Rust/WASM): solo mueve partículas, así que se pausa con ellas.
    if (!particlesHidden) {
      updateFluidInput(time, dt);
      partForEntry(approach, dt);
      const t0 = performance.now();
      fluid.step(dt);
      statsStepMs += performance.now() - t0;
      let data = fluidTexture.image.data as Uint8Array;
      if (data.byteLength === 0 || data.buffer !== wasmMemory.buffer) {
        data = fluidView();
        fluidTexture.image.data = data;
      }
      fluidTexture.needsUpdate = true;
    }

    // Entrada.
    let reveal = -1;
    if (revealStart >= 0) reveal = reducedMotion ? 10 : (time - revealStart) / 1000;
    const shown = Math.max(reveal, 0);
    // Las partículas se apartan (partForEntry) y solo se desvanecen cuando la
    // cámara ya está pasando entre ellas.
    particlesMaterial.uniforms.uAlpha.value =
      (reveal < 0 ? 0 : THREE.MathUtils.smoothstep(shown, 0, 0.6)) * (1 - THREE.MathUtils.smoothstep(enter, 0.16, 0.26));
    particlesMaterial.uniforms.uInitialGlow.value = reducedMotion ? 0 : 1 - THREE.MathUtils.smoothstep(shown, 0.2, 1.4);
    (boxLines.material as THREE.LineBasicMaterial).opacity = THREE.MathUtils.smoothstep(shown, 0.3, 1.2) * 0.4 * boxFade;

    if (!particlesHidden) {
      cycleShapes(dt, reveal, approach);
      simulate(dt, reveal);
    }
    // Al final del túnel solo queda el papel: un fotograma basta mientras no
    // cambie nada.
    const settled = enter > 0.7 && Math.abs(enterTarget - enter) < 1e-4;
    if (!settled || !staticFrameDone) render();
    staticFrameDone = settled;
    emitAnchor(reveal);
    emitStats(dt);
  }

  /** Alterna el logo con las figuras: se deshace en polvo y se rehace. */
  function cycleShapes(dt: number, reveal: number, approach: number) {
    const u = simMaterial.uniforms;
    // Al volver al logo, la superficie tira más fuerte para que no queden restos.
    const boost = morph >= 0 ? 1 : Math.max(0, 1 - shapeHold);
    u.uGather.value = 1 + GATHER_BOOST * boost * (figures.length ? 1 : 0);
    if (morph >= 0) {
      morph = Math.min(1, morph + dt / MORPH_SECONDS);
      if (!switched && morph >= MORPH_SWITCH) {
        switched = true;
        shapeIndex = (shapeIndex + 1) % (figures.length + 1);
        figureTime = 0;
      }
      // La forma que se va suelta sus partículas al principio; la que llega las
      // recoge al final.
      const pull = switched
        ? THREE.MathUtils.clamp((morph - MORPH_SWITCH) / (0.95 - MORPH_SWITCH), 0, 1)
        : 1 - THREE.MathUtils.smoothstep(morph, 0, MORPH_SWITCH);
      u.uFigure.value = shapeIndex > 0 ? 1 : 0;
      u.uFigurePull.value = shapeIndex > 0 ? pull : 0;
      // Hacia el logo las partículas se reparten antes (su superficie solo
      // atrae a las de fuera); hacia una figura basta un revuelo.
      const next = switched ? shapeIndex : (shapeIndex + 1) % (figures.length + 1);
      const arc = Math.sin(morph * Math.PI);
      u.uScatter.value = arc * (next === 0 ? 0.7 : 0.08);
      u.uTurbulence.value = arc;
      if (morph >= 1) {
        u.uScatter.value = 0;
        u.uTurbulence.value = 0;
        morph = -1;
        shapeHold = 0;
      }
      return;
    }
    // Quieto con movimiento reducido, antes de terminar la entrada y mientras
    // se entra en la caja (la figura sigue animándose).
    if (reducedMotion || !figures.length || reveal < CYCLE_AFTER_REVEAL || approach > 0.01) return;
    shapeHold += dt;
    const limit = shapeIndex === 0 ? LOGO_HOLD_SECONDS : figures[shapeIndex - 1].meta.hold;
    if (shapeHold < limit) return;
    switched = false;
    morph = 0;
  }

  /** Las figuras se descargan de una en una, después de la entrada. */
  async function loadFigures(urls: string[]) {
    for (const url of urls) {
      try {
        figures.push(await loadFigure(url));
      } catch {
        // Sin esa figura: el ciclo sigue con las demás.
      }
    }
  }

  function updateCamera(approach: number, inside: number, fadeOut: number) {
    const s = container.scale.x;
    const ease = approach * approach * (3 - 2 * approach);
    const frontZ = container.position.z + (box.z / 2) * s;
    const travel = tunnel ? tunnel.length * s * 0.9 : 0;
    camera.position.set(
      container.position.x * ease,
      container.position.y * ease,
      THREE.MathUtils.lerp(CAMERA_Z, frontZ + 0.3 * s, ease) - inside * travel,
    );
    const fov = THREE.MathUtils.lerp(FOV, 64, ease);
    if (Math.abs(camera.fov - fov) > 1e-3) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    // Niebla del papel: apagada en el hero, cerrada dentro del túnel.
    fog.near = THREE.MathUtils.lerp(1000, 0.15 * s, ease);
    fog.far = THREE.MathUtils.lerp(2000, 3.2 * s, ease);
    // Al final se desvanecen el túnel y la caja, y queda el papel milimetrado
    // (el mismo fondo que la página) bajo el título que llega.
    tunnel?.update(THREE.MathUtils.smoothstep(approach, 0.05, 0.5) * (1 - fadeOut), fog.near, fog.far);
    boxFade = 1 - fadeOut;
  }

  function render() {
    renderer.setRenderTarget(null);
    renderer.clear();
    camera.layers.enableAll();
    gpuTimer?.begin('scene');
    renderer.render(scene, camera);
    gpuTimer?.end('scene');
  }

  function emitAnchor(reveal: number) {
    // Esquina frontal superior izquierda de la caja, proyectada a px CSS.
    const corner = new THREE.Vector3(-0.5, 0.5, 0.5).applyMatrix4(boxLines.matrixWorld).project(camera);
    const x = Math.round(((corner.x + 1) / 2) * width);
    const y = Math.round(((1 - corner.y) / 2) * height);
    if (reveal >= 0 && (x !== lastAnchor.x || y !== lastAnchor.y)) {
      lastAnchor = { x, y };
      emit({ type: 'anchor', x, y });
    }
  }

  function emitStats(dt: number) {
    statsTimer += dt;
    statsFrames += 1;
    if (statsTimer < 0.5) return;
    emit({
      type: 'stats',
      stepMs: statsStepMs / statsFrames,
      fps: statsFrames / statsTimer,
      grid: FLUID_SIZE,
      energy: fluid.energy(),
      bakeMs,
      particles: particleCount,
      figures: figures.length,
      gpu: gpuTimer?.read(),
    });
    statsTimer = 0;
    statsFrames = 0;
    statsStepMs = 0;
  }

  const requestFrame = (cb: (t: number) => void): number =>
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(cb)
      : (setTimeout(() => cb(performance.now()), 16) as unknown as number);
  const cancelFrame = (id: number) =>
    typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id);

  function start() {
    if (running || !renderer || !fluid || !visible) return;
    running = true;
    lastTime = 0;
    frameHandle = requestFrame(frame);
  }

  function stop() {
    running = false;
    cancelFrame(frameHandle);
  }

  function handle(message: ToStage) {
    switch (message.type) {
      case 'init':
        init(message).catch((error: unknown) =>
          emit({ type: 'error', message: error instanceof Error ? error.message : String(error) }),
        );
        break;
      case 'resize':
        resize(message.width, message.height, message.dpr);
        break;
      case 'pointer':
        pointer.set(message.x, message.y);
        pointerActive = true;
        lastPointerMove = performance.now();
        break;
      case 'pointer-leave':
        pointerActive = false;
        break;
      case 'visible':
        visible = message.value;
        if (visible) start();
        else stop();
        break;
      case 'reveal':
        revealStart = performance.now();
        break;
      case 'enter':
        enterTarget = Math.min(1, Math.max(0, message.value));
        break;
      case 'figures':
        void loadFigures(message.urls);
        break;
      case 'words':
        if (tunnel) tunnel.setWords(message.atlas);
        else pendingWords = message.atlas;
        break;
    }
  }

  return { handle };
}
