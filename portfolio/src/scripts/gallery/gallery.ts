// Galería de proyectos en WebGL: un canvas fijo a pantalla completa dibuja,
// encima de cada imagen del DOM, un plano que se deforma con la velocidad del
// scroll de Lenis. Si WebGL no está disponible se queda la versión DOM.
import * as THREE from 'three';
import { scrollVelocity } from '../smooth-scroll';
import { perf } from '../perf';
import { galleryFragment, galleryVertex } from './shaders';

const root = document.querySelector<HTMLElement>('[data-gallery]');
const canvas = document.querySelector<HTMLCanvasElement>('[data-gallery-canvas]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const BAND = 0.32; // franja inferior de la campana (igual que en shaders.ts)

type Item = {
  el: HTMLElement;
  media: HTMLElement;
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  hover: number;
  hoverTarget: number;
  revealStart: number;
};

function token(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Portada tipográfica para los proyectos sin captura propia. */
function coverTexture(title: string, meta: string) {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 900;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = token('--paper');
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = token('--grid-line');
  ctx.lineWidth = 2;
  for (let x = 0; x <= c.width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, c.height);
    ctx.stroke();
  }
  for (let y = 0; y <= c.height; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(c.width, y);
    ctx.stroke();
  }
  ctx.fillStyle = token('--ink');
  ctx.font = '500 120px "Geist Variable", system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  const words = title.split(' ');
  let line = '';
  const lines: string[] = [];
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > c.width - 160 && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, 80, c.height - 120 - (lines.length - 1 - i) * 118));
  ctx.font = '400 30px "Geist Mono", ui-monospace, monospace';
  ctx.fillStyle = token('--muted');
  ctx.fillText(meta.toUpperCase(), 84, 110);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.NoColorSpace;
  return { texture, size: new THREE.Vector2(c.width, c.height) };
}

function init(rootEl: HTMLElement, canvasEl: HTMLCanvasElement) {
  let renderer: THREE.WebGLRenderer;
  try {
    // MSAA solo en pantallas de baja densidad (en Retina no se aprecia).
    renderer = new THREE.WebGLRenderer({ canvas: canvasEl, alpha: true, antialias: (window.devicePixelRatio || 1) < 1.5 });
  } catch {
    return;
  }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const viewport = new THREE.Vector2(1, 1);
  const loader = new THREE.TextureLoader();
  const geometry = new THREE.PlaneGeometry(1, 1, 24, 40);

  let needsRender = true;
  const resize = () => {
    needsRender = true;
    viewport.set(canvasEl.clientWidth, canvasEl.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(viewport.x, viewport.y, false);
  };
  resize();
  window.addEventListener('resize', resize);

  const shared = {
    uViewport: { value: viewport },
    uStretch: { value: 0 },
    uActivity: { value: 0 },
    uPhase: { value: 0 },
    uTime: { value: 0 },
  };

  const items: Item[] = [...rootEl.querySelectorAll<HTMLElement>('[data-gallery-item]')].map((el) => {
    const media = el.querySelector<HTMLElement>('[data-gallery-media]')!;
    const uniforms: Record<string, THREE.IUniform> = {
      ...shared,
      uRect: { value: new THREE.Vector4() },
      uMap: { value: null },
      uImageSize: { value: new THREE.Vector2(1, 1) },
      uHover: { value: 0 },
      uReveal: { value: reducedMotion ? 1 : 0 },
    };
    const src = el.dataset.image;
    if (src) {
      loader.load(src, (texture) => {
        texture.colorSpace = THREE.NoColorSpace;
        const image = texture.image as HTMLImageElement;
        uniforms.uImageSize.value.set(image.naturalWidth, image.naturalHeight);
        uniforms.uMap.value = texture;
        needsRender = true;
      });
    } else {
      const cover = coverTexture(el.dataset.title ?? '', el.dataset.meta ?? '');
      uniforms.uMap.value = cover.texture;
      uniforms.uImageSize.value.copy(cover.size);
    }
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({ vertexShader: galleryVertex, fragmentShader: galleryFragment, uniforms }),
    );
    mesh.frustumCulled = false;
    scene.add(mesh);
    const item: Item = { el, media, mesh, uniforms, hover: 0, hoverTarget: 0, revealStart: reducedMotion ? 0 : -1 };
    el.addEventListener('pointerenter', () => (item.hoverTarget = 1));
    el.addEventListener('pointerleave', () => (item.hoverTarget = 0));
    el.addEventListener('focusin', () => (item.hoverTarget = 1));
    el.addEventListener('focusout', () => (item.hoverTarget = 0));
    return item;
  });

  // Cada imagen se descubre la primera vez que entra en pantalla.
  const revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const item = items.find((i) => i.el === entry.target);
        if (item && entry.isIntersecting && item.revealStart < 0) {
          item.revealStart = performance.now();
          revealObserver.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  items.forEach((item) => revealObserver.observe(item.el));

  // Solo se dibuja mientras la galería está cerca de la pantalla.
  let active = false;
  new IntersectionObserver(([entry]) => {
    active = entry.isIntersecting;
    if (!active) {
      renderer.clear();
    }
    needsRender = true;
  }, { rootMargin: '25% 0px' }).observe(rootEl);

  rootEl.classList.add('gallery--gl');

  let stretch = 0;
  let lastRender = 0;
  let activity = 0;
  const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

  const frame = (time: number) => {
    requestAnimationFrame(frame);
    if (!active) return;

    const velocity = reducedMotion ? 0 : scrollVelocity();
    stretch += (THREE.MathUtils.clamp(velocity * 0.004, -0.22, 0.22) - stretch) * 0.12;
    activity += (Math.min(Math.abs(velocity) / 35, 1) - activity) * 0.08;
    shared.uStretch.value = stretch;
    shared.uActivity.value = activity;
    shared.uPhase.value += velocity * 0.012;
    shared.uTime.value = time / 1000;

    // Rendimiento: solo se redibuja si algo cambia (scroll, hover, entrada,
    // tamaño) o si alguna imagen está en la franja inferior, donde la campana
    // ondula sola con el tiempo.
    let dirty = needsRender || Math.abs(velocity) > 0.01 || activity > 0.002 || Math.abs(stretch) > 0.0005;
    needsRender = false;
    let inBand = false;
    for (const item of items) {
      const r = item.media.getBoundingClientRect();
      const onScreen = r.bottom > -viewport.y * 0.3 && r.top < viewport.y * 1.3;
      if (item.mesh.visible !== onScreen) dirty = true;
      item.mesh.visible = onScreen;
      if (!onScreen) continue;
      const rect = item.uniforms.uRect.value as THREE.Vector4;
      if (rect.x !== r.left || rect.y !== r.top || rect.z !== r.width || rect.w !== r.height) dirty = true;
      rect.set(r.left, r.top, r.width, r.height);
      if (r.bottom > viewport.y * (1 - BAND) && r.top < viewport.y) inBand = true;
      if (Math.abs(item.hoverTarget - item.hover) > 0.001) {
        item.hover += (item.hoverTarget - item.hover) * 0.1;
        dirty = true;
      }
      item.uniforms.uHover.value = item.hover;
      if (item.revealStart >= 0 && item.uniforms.uReveal.value < 1) {
        item.uniforms.uReveal.value = easeOut(Math.min(1, (performance.now() - item.revealStart) / 1100));
        dirty = true;
      }
    }
    // En reposo, la ondulación de la franja inferior es muy lenta (un ciclo
    // cada ~8 s): basta con 30 fotogramas por segundo para ella.
    if (!dirty && inBand && time - lastRender > 33) dirty = true;
    if (dirty) {
      renderer.render(scene, camera);
      lastRender = time;
      perf.galleryRenders++;
    }
  };
  requestAnimationFrame(frame);
}

if (root && canvas) {
  // La portada tipográfica usa las fuentes de la web.
  document.fonts.ready.then(() => init(root, canvas));
}
