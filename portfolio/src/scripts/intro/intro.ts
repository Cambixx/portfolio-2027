// Intro: unas 200 000 partículas se condensan formando tres arcos rotos (el
// mismo sistema que el logo del hero) y la cámara los atraviesa hasta llegar
// al hero. Idea estudiada en la escena de portales de igloo.inc; la forma de
// los arcos es un campo de distancias analítico (ver shaders.ts).
//
// Se reproduce una vez por sesión: la escena se prepara durante el preloader,
// arranca cuando la carga ha terminado ('stage:ready') y al acabar avisa con
// 'intro:done' para que se revele el hero.
import * as THREE from 'three';
import { perf } from '../perf';
import {
  forcefieldFragment,
  forcefieldVertex,
  particlesFragment,
  particlesVertex,
  simFragment,
  simVertex,
} from './shaders';

const root = document.documentElement;
const overlay = document.querySelector<HTMLElement>('[data-intro]');
const canvas = document.querySelector<HTMLCanvasElement>('[data-intro-canvas]');
const skipButton = document.querySelector<HTMLButtonElement>('[data-intro-skip]');

const RING_GAP = 7;
const RINGS = 3;
const START_Z = 6.5;
const END_Z = -RING_GAP * (RINGS - 1) - 6;
// La web empieza a aparecer cuando el último arco está pasando. Más allá ya no
// hay nada delante: esperar al final del vuelo dejaba ~2 s de pantalla lisa.
const EXIT_Z = -RING_GAP * (RINGS - 1) + 1.5;
const CONDENSE = 2.2; // s en que las partículas encuentran los arcos
const FLIGHT = 5.2; // s de vuelo
const PARTICLES_DESKTOP = 200_000;
const PARTICLES_MOBILE = 80_000;
const PARTICLE_WORLD = 0.07; // diámetro de cada partícula, en unidades del mundo
const BG = '#d9dce2';
const LIGHT_DIR = new THREE.Vector3(0.3, 0.6, 0.75).normalize();

const done = () => {
  root.classList.remove('has-intro');
  try {
    sessionStorage.setItem('introSeen', '1');
  } catch {}
  window.dispatchEvent(new Event('intro:done'));
};

const color = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

function floatTexture(data: Float32Array, side: number) {
  const texture = new THREE.DataTexture(data, side, side, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(240,245,255,0.5)');
  g.addColorStop(1, 'rgba(240,245,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function run(overlayEl: HTMLElement, canvasEl: HTMLCanvasElement) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true });
    if (!renderer.extensions.has('EXT_color_buffer_float')) throw new Error('sin texturas float');
  } catch {
    done();
    return;
  }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  // Color en crudo (sin conversión), igual que el fondo CSS de la intro.
  renderer.setClearColor(new THREE.Color().setRGB(...color(BG).toArray()), 1);
  renderer.autoClear = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 60);
  const screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // --- Partículas -----------------------------------------------------------
  const count = Math.min(window.innerWidth, window.innerHeight) < 760 ? PARTICLES_MOBILE : PARTICLES_DESKTOP;
  const side = Math.ceil(Math.sqrt(count) / 4) * 4;
  const pos = new Float32Array(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    // Nube dentro del túnel: alrededor de los arcos, a lo largo de todo el recorrido.
    const a = Math.random() * Math.PI * 2;
    const r = 1 + Math.sqrt(Math.random()) * 5;
    pos[i * 4] = Math.cos(a) * r;
    pos[i * 4 + 1] = Math.sin(a) * r;
    pos[i * 4 + 2] = 2 - Math.random() * (RING_GAP * (RINGS - 1) + 4);
    pos[i * 4 + 3] = Math.random();
  }
  const initialPos = floatTexture(pos, side);
  const initialVel = floatTexture(new Float32Array(side * side * 4), side);
  const orig = floatTexture(pos.slice(), side);

  const targetOptions = {
    count: 2,
    type: THREE.FloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  };
  let read = new THREE.WebGLRenderTarget(side, side, targetOptions);
  let write = new THREE.WebGLRenderTarget(side, side, targetOptions);
  let firstFrame = true;

  const spin = new THREE.Vector3();
  const simMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: simVertex,
    fragmentShader: simFragment,
    uniforms: {
      tPos: { value: initialPos },
      tVel: { value: initialVel },
      tOrig: { value: orig },
      uTime: { value: 0 },
      uDt: { value: 1 },
      uShowNoise: { value: 1 },
      uLightDir: { value: LIGHT_DIR },
      uGap: { value: RING_GAP },
      uSpin: { value: spin },
    },
  });
  const simScene = new THREE.Scene();
  simScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), simMaterial));

  const ref = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    ref[i * 2] = ((i % side) + 0.5) / side;
    ref[i * 2 + 1] = (Math.floor(i / side) + 0.5) / side;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aRef', new THREE.BufferAttribute(ref, 2));
  const particlesMaterial = new THREE.ShaderMaterial({
    vertexShader: particlesVertex,
    fragmentShader: particlesFragment,
    transparent: true,
    uniforms: {
      tPos: { value: initialPos },
      tVel: { value: initialVel },
      uSize: { value: 1 },
      uResY: { value: 1 },
      uLightDir: { value: LIGHT_DIR },
      uSilver: { value: color('#c5c9d0') },
      uFast: { value: color('#f6f8ff') },
      uFog: { value: color(BG) },
      uFogRange: { value: new THREE.Vector2(9, 22) },
      uAlpha: { value: 0 },
    },
  });
  const points = new THREE.Points(geometry, particlesMaterial);
  points.frustumCulled = false;
  scene.add(points);

  // --- Campos de fuerza y resplandor dentro de cada arco ----------------------
  const glow = glowTexture();
  const fields: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < RINGS; i++) {
    const z = -i * RING_GAP;
    const material = new THREE.ShaderMaterial({
      vertexShader: forcefieldVertex,
      fragmentShader: forcefieldFragment,
      uniforms: {
        uTime: { value: 0 },
        uSeed: { value: i * 3.7 },
        uAlpha: { value: 0 },
        uColor: { value: new THREE.Color('#ffffff') },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    fields.push(material);
    const scale = 1 - i * 0.17; // igual que en el SDF
    const field = new THREE.Mesh(new THREE.PlaneGeometry(6.4 * scale, 6.4 * scale), material);
    field.position.z = z + 0.3;
    scene.add(field);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.12 }),
    );
    halo.scale.setScalar(5.5 * scale);
    halo.position.z = z - 1;
    scene.add(halo);
  }

  const resize = () => {
    const w = overlayEl.clientWidth;
    const h = overlayEl.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // En vertical se abre el campo de visión para que quepan los arcos.
    camera.fov = w < h ? 70 : 50;
    camera.updateProjectionMatrix();
    const dpr = renderer.getPixelRatio();
    particlesMaterial.uniforms.uResY.value = h * dpr;
    // Diámetro fijo en el mundo, así el tamaño en pantalla sigue la perspectiva.
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    particlesMaterial.uniforms.uSize.value = (PARTICLE_WORLD * 1300) / (2 * tanHalf);
  };
  resize();
  window.addEventListener('resize', resize);

  let finished = false;
  let disposed = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    overlayEl.classList.add('is-leaving');
    done();
    window.setTimeout(() => {
      disposed = true;
      // Rendimiento: libera la memoria de GPU de la intro (texturas float de
      // 200 000 partículas, geometrías) y su contexto WebGL.
      read.dispose();
      write.dispose();
      [initialPos, initialVel, orig, glow].forEach((t) => t.dispose());
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose?.();
      });
      simMaterial.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      overlayEl.remove();
    }, 900);
  };
  skipButton?.addEventListener('click', finish);
  window.addEventListener('keydown', (e) => e.key === 'Escape' && finish());

  const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  let start = 0;
  let last = 0;

  const frame = (now: number) => {
    // Sigue dibujando durante el fundido para que la imagen no se congele.
    if (disposed) return;
    requestAnimationFrame(frame);
    const t = (now - start) / 1000;
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;

    // 1) Condensación: el ruido se calma y las partículas encuentran los arcos.
    const condense = THREE.MathUtils.smoothstep(t, 0.2, CONDENSE);
    simMaterial.uniforms.uShowNoise.value = 1 - condense;
    particlesMaterial.uniforms.uAlpha.value = THREE.MathUtils.smoothstep(t, 0, 0.6);

    // 2) Vuelo a través de los arcos.
    const k = Math.min(1, Math.max(0, (t - CONDENSE * 0.6) / FLIGHT));
    const travel = easeInOut(k);
    camera.position.set(Math.sin(t * 0.6) * 0.25, Math.cos(t * 0.5) * 0.18, THREE.MathUtils.lerp(START_Z, END_Z, travel));
    camera.rotation.z = travel * 1.1;

    // Como en igloo, los arcos giran más cuanto más cerca está la cámara.
    for (let i = 0; i < RINGS; i++) {
      const near = THREE.MathUtils.smoothstep(9 - Math.abs(camera.position.z + i * RING_GAP), 0, 9);
      const dir = i % 2 ? -1 : 1;
      spin.setComponent(i, dir * (t * 0.05 + near * 0.5));
      fields[i].uniforms.uTime.value = t;
      fields[i].uniforms.uAlpha.value = condense;
    }

    // Simulación.
    simMaterial.uniforms.uTime.value = t;
    simMaterial.uniforms.uDt.value = dt * 60;
    if (!firstFrame) {
      simMaterial.uniforms.tPos.value = read.textures[0];
      simMaterial.uniforms.tVel.value = read.textures[1];
    }
    renderer.setRenderTarget(write);
    renderer.render(simScene, screenCamera);
    [read, write] = [write, read];
    firstFrame = false;
    particlesMaterial.uniforms.tPos.value = read.textures[0];
    particlesMaterial.uniforms.tVel.value = read.textures[1];

    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);
    perf.introFrames++;

    if (camera.position.z <= EXIT_Z) finish();
  };

  // Shaders compilados mientras se ve el preloader, para no dar un tirón al empezar.
  renderer.compile(simScene, screenCamera);
  renderer.compile(scene, camera);

  const begin = () => {
    start = last = performance.now();
    requestAnimationFrame(frame);
  };
  if (root.dataset.stageReady === '1') begin();
  else window.addEventListener('stage:ready', begin, { once: true });
}

if (root.classList.contains('has-intro') && overlay && canvas) {
  run(overlay, canvas);
} else {
  overlay?.remove();
  done();
}
