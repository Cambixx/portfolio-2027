// Hilo principal del hero: arranca la escena (en un worker si el navegador
// permite OffscreenCanvas), le reenvía puntero/tamaño/visibilidad y gestiona
// el preloader, la etiqueta de la caja y el reloj.
import type { FromStage, StageInit, ToStage } from './stage/protocol';
import { perf, perfEnabled } from './perf';

const MIN_PRELOAD_MS = 1200;
// Tramo del scroll fijado en el que llega el título de la sección siguiente
// (coordinado con la cámara en stage.ts).
const ARRIVE_START = 0.42;
const ARRIVE_END = 0.7;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const FAILSAFE_MS = 9000;

const root = document.documentElement;
const canvas = document.querySelector<HTMLCanvasElement>('[data-stage]');
const hero = document.querySelector<HTMLElement>('[data-hero]');
const preloader = document.querySelector<HTMLElement>('[data-preloader]');
const tag = document.querySelector<HTMLElement>('[data-stage-tag]');
const tagMs = document.querySelector<HTMLElement>('[data-stage-ms]');
const tagBake = document.querySelector<HTMLElement>('[data-stage-bake]');

// Figuras animadas que el logo alterna (public/figures, generadas por
// asset-pipeline/generate-figures.mjs), en este orden.
const FIGURES = ['baloncesto', 'perro', 'teclado', 'salsa'].map((name) => `/figures/${name}`);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const startedAt = performance.now();
let revealed = false;

// Si hay intro, empieza al terminar la carga y el hero se revela cuando ella acaba.
const hasIntro = root.classList.contains('has-intro');
const introDone = hasIntro
  ? new Promise<void>((resolve) => window.addEventListener('intro:done', () => resolve(), { once: true }))
  : Promise.resolve();

function token(name: string) {
  return getComputedStyle(root).getPropertyValue(name).trim();
}

// ---------------------------------------------------------------------------
// Preloader: porcentaje, celdas de Bayer que se encienden en su orden de
// umbral y una línea de estado.

const percentEl = preloader?.querySelector<HTMLElement>('[data-preloader-percent]');
const stepEl = preloader?.querySelector<HTMLElement>('[data-preloader-step]');
const cells = [...(preloader?.querySelectorAll<HTMLElement>('[data-bayer]') ?? [])];
const steps: string[] = JSON.parse(preloader?.dataset.steps ?? '[]');

function setProgress(value: number) {
  const pct = Math.round(value * 100);
  if (percentEl) percentEl.textContent = `${String(pct).padStart(3, '0')}%`;
  for (const cell of cells) cell.classList.toggle('is-on', Number(cell.dataset.bayer) / 16 < value);
  if (stepEl && steps.length) stepEl.textContent = steps[Math.min(steps.length - 1, Math.floor(value * (steps.length - 1)))];
}

function finishPreload(failed = false) {
  if (revealed) return;
  revealed = true;
  if (failed) root.classList.add('stage-failed');
  const wait = Math.max(0, MIN_PRELOAD_MS - (performance.now() - startedAt));
  window.setTimeout(() => {
    // 1) Carga terminada: se va el preloader y, si la hay, empieza la intro.
    setProgress(1);
    root.classList.add('is-loaded');
    root.dataset.stageReady = '1';
    window.dispatchEvent(new Event('stage:ready'));
    // 2) Al acabar la intro (o enseguida si no hay), se revela el hero.
    introDone.then(() => {
      root.classList.remove('is-loading');
      root.classList.add('is-ready');
      window.dispatchEvent(new Event('hero:ready'));
      send({ type: 'reveal' });
      if (!failed && !reducedMotion) send({ type: 'figures', urls: FIGURES });
    });
  }, reducedMotion ? 0 : wait);
}

// ---------------------------------------------------------------------------
// Escena.

let send: (message: ToStage) => void = () => {};

function onStageMessage(message: FromStage) {
  switch (message.type) {
    case 'progress':
      setProgress(message.value * 0.95);
      break;
    case 'ready':
      finishPreload();
      break;
    case 'error':
      console.error('[hero]', message.message);
      finishPreload(true);
      break;
    case 'anchor':
      if (tag) tag.style.transform = `translate3d(${message.x}px, ${message.y}px, 0)`;
      break;
    case 'stats':
      if (tagMs) tagMs.textContent = message.stepMs.toFixed(2);
      Object.assign(perf.hero, { fps: message.fps, fluidMs: message.stepMs, bakeMs: message.bakeMs, particles: message.particles, figures: message.figures, gpu: message.gpu });
      if (tagBake) tagBake.textContent = message.bakeMs.toFixed(1);
      break;
  }
}

async function startStage(el: HTMLCanvasElement) {
  const rect = el.getBoundingClientRect();
  const assets = {
    logoMeta: new URL('/logo/logo.json', location.href).href,
    logoData: new URL('/logo/logo.bin', location.href).href,
  };
  const init: Omit<StageInit, 'canvas'> = {
    type: 'init',
    width: rect.width,
    height: rect.height,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    reducedMotion,
    perf: perfEnabled,
    colors: {
      paper: token('--paper'),
      ink: token('--ink'),
      accent: token('--accent'),
      line: token('--grid-line'),
    },
    assets,
  };

  if ('transferControlToOffscreen' in el && typeof Worker !== 'undefined') {
    const worker = new Worker(new URL('./stage/worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', (event: MessageEvent<FromStage>) => onStageMessage(event.data));
    worker.addEventListener('error', (event) => onStageMessage({ type: 'error', message: event.message }));
    const offscreen = el.transferControlToOffscreen();
    send = (message) => worker.postMessage(message);
    worker.postMessage({ ...init, canvas: offscreen }, [offscreen]);
  } else {
    // Navegadores sin OffscreenCanvas: la misma escena en el hilo principal.
    const { createStage } = await import('./stage/stage');
    const stage = createStage(onStageMessage);
    send = (message) => stage.handle(message);
    send({ ...init, canvas: el });
  }

  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    send({ type: 'resize', width, height, dpr: Math.min(window.devicePixelRatio || 1, 2) });
  }).observe(el);

  const toNdc = (event: PointerEvent) => {
    const r = el.getBoundingClientRect();
    return { x: ((event.clientX - r.left) / r.width) * 2 - 1, y: -(((event.clientY - r.top) / r.height) * 2 - 1) };
  };
  window.addEventListener('pointermove', (event) => send({ type: 'pointer', ...toNdc(event) }), { passive: true });
  document.addEventListener('pointerleave', () => send({ type: 'pointer-leave' }));
  window.addEventListener('blur', () => send({ type: 'pointer-leave' }));

  let onScreen = true;
  const updateVisible = () => send({ type: 'visible', value: onScreen && document.visibilityState === 'visible' });
  if (hero) {
    new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      updateVisible();
    }).observe(hero);
  }
  document.addEventListener('visibilitychange', updateVisible);

  sendTunnelWords();
  trackEnter();
}

// ---------------------------------------------------------------------------
// Entrada en la caja: el hero está fijado dentro de un bloque alto; el avance
// del scroll por ese bloque mueve la cámara de la escena.

function trackEnter() {
  const pin = document.querySelector<HTMLElement>('[data-hero-pin]');
  if (!pin || !hero) return;
  // Alinea el papel del hero con el de la página en el momento en que el hero
  // deja de estar fijado, para que no haya salto entre las dos cuadrículas.
  const alignGrid = () => {
    const release = pin.offsetTop + pin.offsetHeight - hero.offsetHeight;
    hero.style.setProperty('--grid-y', `${(((-release) % 64) + 64) % 64}px`);
  };
  alignGrid();
  new ResizeObserver(alignGrid).observe(pin);
  let last = -1;
  const loop = () => {
    requestAnimationFrame(loop);
    const range = pin.offsetHeight - window.innerHeight;
    const value = range > 0 ? Math.min(1, Math.max(0, (window.scrollY - pin.offsetTop) / range)) : 0;
    if (Math.abs(value - last) < 0.0005) return;
    last = value;
    hero.style.setProperty('--enter', value.toFixed(4));
    // Llegada al título: crece desde el punto de fuga como si nos acercáramos
    // a un plano (escala 1 / distancia) y queda en su sitio al final del túnel.
    const arrive = smoothstep(ARRIVE_START, ARRIVE_END, value);
    hero.style.setProperty('--arrive-scale', (1 / (1 + 11 * (1 - arrive))).toFixed(4));
    hero.style.setProperty('--arrive-opacity', smoothstep(0, 0.3, arrive).toFixed(3));
    hero.classList.toggle('is-entering', value > 0.02);
    send({ type: 'enter', value });
  };
  requestAnimationFrame(loop);
}

/** Pinta las palabras del túnel con las fuentes de la web y se las pasa a la escena. */
async function sendTunnelWords() {
  if (!hero) return;
  await document.fonts.ready;
  const floor = (hero.dataset.tunnelFloor ?? '').split('|').filter(Boolean);
  const side = (hero.dataset.tunnelSide ?? '').split('|').filter(Boolean);
  const all = [...floor.map((text) => ({ text, wall: 'floor' as const })), ...side.map((text) => ({ text, wall: 'side' as const }))];
  const rowHeight = 160;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = rowHeight * all.length;
  const ctx = canvas.getContext('2d')!;
  ctx.font = `500 ${rowHeight * 0.72}px "Geist Variable", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';
  const entries = all.map((entry, row) => {
    ctx.fillText(entry.text, 8, row * rowHeight + rowHeight * 0.52);
    return { ...entry, width: Math.min(canvas.width, Math.ceil(ctx.measureText(entry.text).width) + 16) };
  });
  const bitmap = await createImageBitmap(canvas, { premultiplyAlpha: 'none' });
  send({ type: 'words', atlas: { bitmap, rowHeight, entries } });
}

if (canvas) {
  setProgress(0);
  startStage(canvas).catch((error) => onStageMessage({ type: 'error', message: String(error) }));
  window.setTimeout(() => finishPreload(true), FAILSAFE_MS);
} else {
  finishPreload();
}

// ---------------------------------------------------------------------------
// Reloj de Madrid.

const clock = document.querySelector<HTMLElement>('[data-clock]');
if (clock) {
  const format = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const update = () => (clock.textContent = format.format(new Date()));
  update();
  window.setInterval(update, 1000);
}
