// Trabajos seleccionados en 3D: tarjetas de cristal en hélice alrededor de una
// columna de partículas, sobre el papel de la web. El scroll la hace girar; el
// cursor la inclina. Al salir, la columna se convierte en la regla de años de
// Experiencia. Idea estudiada en activetheory.net/work.
import * as THREE from 'three';
import { lenis } from '../smooth-scroll';
import { perf } from '../perf';
import { CARD_H, CARD_W, cardGeometry, columnGeometry } from './geometry';
import {
  cardFragment,
  cardVertex,
  columnFragment,
  columnVertex,
  paperFragment,
  paperVertex,
  shadowFragment,
  shadowVertex,
} from './shaders';

const TURN = 1.0; // radianes entre proyectos
const FOV = 35;
// Radio de la hélice, caída entre proyectos y ancho que ocupa la de delante.
// En vertical es más cerrada y con las tarjetas más separadas.
const WIDE = { radius: 5.2, drop: 1.25, share: 0.5 };
const TALL = { radius: 3.6, drop: 2.6, share: 0.86 };

type Project = { title: string; meta: string; category: string; tech: string; url: string };
type Card = { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform>; hover: number; dim: number };

const pad = (n: number) => String(n).padStart(2, '0');
const clamp = THREE.MathUtils.clamp;
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Lienzo con la proporción de una tarjeta, para lo que va escrito en ella. */
function cardCanvas(width: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round((width * CARD_H) / CARD_W);
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  return [canvas, ctx, width / 1280] as const;
}

function titleCanvas(project: Project, index: number, width: number) {
  const [canvas, ctx, u] = cardCanvas(width);
  const words = project.title.toUpperCase().replace(' — ', ' ').split(' ');
  let size = 112 * u;
  let lines: string[] = [];
  // La letra más grande con la que entra en tres líneas.
  for (;;) {
    ctx.font = `500 ${size}px "Geist Mono", ui-monospace, monospace`;
    lines = [];
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(test).width > width * 0.72) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    lines.push(line);
    if ((lines.length <= 3 && lines.every((l) => ctx.measureText(l).width <= width * 0.84)) || size < 56 * u) break;
    size *= 0.92;
  }
  ctx.fillStyle = '#161616';
  ctx.shadowColor = 'rgb(248 248 244 / 0.95)';
  ctx.shadowBlur = 34 * u;
  const leading = size * 1.02;
  const top = canvas.height / 2 - ((lines.length - 1) * leading) / 2 + 18 * u;
  lines.forEach((line, i) => ctx.fillText(line, width / 2, top + i * leading));
  // En pantallas pequeñas la tarjeta se ve estrecha: esta línea, algo mayor.
  ctx.font = `500 ${(width < 1000 ? 40 : 29) * u}px "Geist Mono", ui-monospace, monospace`;
  ctx.fillStyle = '#00636a';
  ctx.fillText(`${pad(index + 1)} — ${project.meta.toUpperCase()}`, width / 2, top - size * 0.5 - 52 * u);
  return canvas;
}

function hintCanvas(label: string, width: number) {
  const [canvas, ctx, u] = cardCanvas(width);
  const text = `${label.toUpperCase()} ↗`;
  ctx.font = `500 ${32 * u}px "Geist Mono", ui-monospace, monospace`;
  const w = ctx.measureText(text).width + 76 * u;
  const h = 80 * u;
  const y = canvas.height - 168 * u;
  ctx.fillStyle = '#161616';
  ctx.beginPath();
  ctx.roundRect((width - w) / 2, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = '#f1f0ec';
  ctx.fillText(text, width / 2, y + h / 2 + 2 * u);
  return canvas;
}

export async function init() {
  const section = document.querySelector<HTMLElement>('[data-work]');
  const track = section?.querySelector<HTMLElement>('[data-work-track]');
  const stage = section?.querySelector<HTMLElement>('[data-work-stage]');
  const canvas = section?.querySelector<HTMLCanvasElement>('[data-work-canvas]');
  if (!section || !track || !stage || !canvas) return;

  const elements = [...section.querySelectorAll<HTMLElement>('[data-work-item]')];
  const projects: Project[] = elements.map((el) => ({ ...(el.dataset as unknown as Project), url: el.querySelector('a')!.href }));
  const N = projects.length;

  // Transparente: el papel es el de la página.
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const textureWidth = small ? 768 : 1280;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 80);
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const shared = {
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uMouse: { value: new THREE.Vector2(9, 9) },
    uDistance: { value: 9 },
    uResolution: { value: new THREE.Vector2(1, 1) },
  };

  // Lo que hay detrás del cristal se dibuja antes, a media resolución y con
  // mipmaps (para desenfocar): papel, partículas y las tarjetas del fondo.
  const behind = new THREE.WebGLRenderTarget(4, 4, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const blank = new THREE.DataTexture(new Uint8Array([241, 240, 236, 255]), 1, 1);
  blank.needsUpdate = true;
  const tBehind = { value: blank as THREE.Texture };

  const paperUniforms = {
    uSize: { value: new THREE.Vector2(1, 1) },
    uOrigin: { value: new THREE.Vector2() },
    uTarget: { value: new THREE.Vector2(4, 4) },
  };
  const paper = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ vertexShader: paperVertex, fragmentShader: paperFragment, uniforms: paperUniforms, depthWrite: false, depthTest: false }),
  );
  paper.frustumCulled = false;
  paper.renderOrder = -1;
  scene.add(paper);

  await document.fonts.load('500 100px "Geist Mono"');
  const canvasTexture = (source: HTMLCanvasElement) => {
    const texture = new THREE.CanvasTexture(source);
    texture.colorSpace = THREE.NoColorSpace;
    texture.anisotropy = anisotropy;
    return texture;
  };
  const hint = canvasTexture(hintCanvas(section.dataset.visit ?? '', textureWidth / 2));

  const geometry = cardGeometry();
  const shade = new THREE.PlaneGeometry(CARD_W + 1.2, CARD_H + 1.2);
  const cards: Card[] = projects.map((project, i) => {
    const uniforms: Record<string, THREE.IUniform> = {
      tBehind,
      tTitle: { value: canvasTexture(titleCanvas(project, i, textureWidth)) },
      tHint: { value: hint },
      uResolution: shared.uResolution,
      uSeed: { value: i * 1.73 },
      uFocus: { value: 0 },
      uHover: { value: 0 },
      uDim: { value: 0 },
      uAlpha: { value: 1 },
      uSpeed: { value: 0 },
      uRing: { value: 0 },
      uPointer: { value: new THREE.Vector2(0.5, 0.5) },
      uTime: shared.uTime,
      uDistance: shared.uDistance,
    };
    const material = new THREE.ShaderMaterial({ vertexShader: cardVertex, fragmentShader: cardFragment, uniforms });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.index = i;
    const shadow = new THREE.Mesh(
      shade,
      new THREE.ShaderMaterial({
        vertexShader: shadowVertex,
        fragmentShader: shadowFragment,
        uniforms: { uDim: uniforms.uDim, uAlpha: uniforms.uAlpha, uDistance: shared.uDistance },
        transparent: true,
        depthWrite: false,
      }),
    );
    shadow.position.set(0.1, -0.24, -0.34);
    mesh.add(shadow);
    scene.add(mesh);
    return { mesh, uniforms, hover: 0, dim: 0 };
  });

  const dust = new THREE.Points(
    columnGeometry(small ? 12000 : 26000),
    new THREE.ShaderMaterial({
      vertexShader: columnVertex,
      fragmentShader: columnFragment,
      uniforms: {
        ...shared,
        uEnter: { value: 0 },
        uRise: { value: 0 },
        uSpin: { value: 0 },
        uScale: { value: 1 },
        uLeave: { value: 0 },
        uLineA: { value: new THREE.Vector2() },
        uLineB: { value: new THREE.Vector2() },
        uPx: { value: new THREE.Vector2(1, 1) },
        uDpr: { value: 1 },
      },
      transparent: true,
    }),
  );
  dust.frustumCulled = false;
  dust.renderOrder = 1; // después de las sombras
  scene.add(dust);
  const dustUniforms = (dust.material as THREE.ShaderMaterial).uniforms;

  // --- Estado ------------------------------------------------------------
  let layout = WIDE;
  let distance = 9;
  let trackTop = 0;
  let step = 1;
  let lead = 1; // px de scroll que dura la entrada, antes del primer proyecto
  let entrance = 0; // 0 solo el título · columna · tarjetas · 1 todo puesto
  let leaving = 0; // cuánto se ha ido ya el título
  let leave = 0; // salida: 0 galería · 1 la columna ya es la regla de Experiencia
  let screen = 1; // alto del escenario: lo que dura la salida
  let cleared = false;
  let position = -1.5; // proyecto (con decimales) que está delante
  let speed = 0;
  let front = -1;
  let filter = '';
  let ring = -1;
  let hovered = -1;
  let visible = false;
  let touching = false;
  let snapped = true;
  let direction = 1;
  let lastY = window.scrollY;
  let lastScroll = 0;
  let lastActivity = performance.now();
  const pointer = new THREE.Vector2(9, 9); // NDC; fuera = sin cursor
  const look = new THREE.Vector2(); // inclinación suavizada

  const measureTrack = () => {
    trackTop = track.getBoundingClientRect().top + window.scrollY;
    screen = Math.max(1, stage.offsetHeight);
    step = Math.max(1, screen * 0.45); // 45svh, como en el CSS
    lead = Math.max(1, track.offsetHeight - stage.offsetHeight - step * (N - 1));
  };
  const resize = () => {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height, false);
    const buffer = renderer.getDrawingBufferSize(shared.uResolution.value);
    behind.setSize(Math.round(buffer.x / 2), Math.round(buffer.y / 2));
    paperUniforms.uSize.value.set(width, height);
    paperUniforms.uTarget.value.set(behind.width, behind.height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    shared.uAspect.value = camera.aspect;
    layout = camera.aspect < 0.9 ? TALL : WIDE;
    // Distancia para que la tarjeta de delante ocupe su ancho sin pasarse de alto.
    distance = Math.max(CARD_W / layout.share / (2 * tan * camera.aspect), CARD_H / 0.58 / (2 * tan));
    shared.uDistance.value = distance;
    // Diámetro de las partículas: unas 0,034 unidades de la escena.
    dustUniforms.uScale.value = (renderer.getPixelRatio() * height * 0.034) / (2 * tan);
    dustUniforms.uDpr.value = renderer.getPixelRatio();
    measureTrack();
  };
  resize();
  new ResizeObserver(resize).observe(stage);
  new ResizeObserver(measureTrack).observe(document.body);

  const scrollToY = (to: number, duration: number) => {
    const y = Math.round(to);
    if (Math.abs(window.scrollY - y) < 2) return;
    if (lenis) lenis.scrollTo(y, { duration });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  };
  const goTo = (index: number) => {
    const i = clamp(index, 0, N - 1);
    scrollToY(trackTop + lead + i * step, clamp(0.6 + Math.abs(i - position) * 0.15, 0.6, 1.8));
  };

  // El título es el que llega por el túnel del hero: se aparta cuando entran las
  // tarjetas.
  const title = document.querySelector<HTMLElement>('[data-arrival]');
  const setTitle = (progress: number) => {
    const out = THREE.MathUtils.smoothstep(progress, 0.38, 0.56);
    // Los extremos se aplican siempre: en 0 hay que quitar el estilo, para que
    // vuelva a mandar la opacidad del túnel.
    if (!title || out === leaving || (out > 0 && out < 1 && Math.abs(out - leaving) < 0.002)) return;
    leaving = out;
    title.style.opacity = out ? (1 - out).toFixed(3) : '';
    title.style.translate = out ? `0 ${(-90 * out).toFixed(1)}px` : '';
  };

  // La salida termina en la regla de años de Experiencia: en escritorio es
  // vertical y en pantallas estrechas, horizontal.
  const xp = document.querySelector<HTMLElement>('[data-xp]');
  const ruler = xp?.querySelector<HTMLElement>('.xp__ruler');
  const narrow = window.matchMedia('(max-width: 900px)');
  xp?.classList.add('xp--linked');
  let landed = -1;
  /** El riel aparece según se posan las partículas. */
  const land = (progress: number) => {
    const value = Math.round(THREE.MathUtils.smoothstep(progress, 0.78, 0.98) * 200) / 200;
    if (value === landed) return;
    landed = value;
    xp?.style.setProperty('--landed', String(value));
  };
  /**
   * Adónde van las partículas: primero forman un hilo a lo alto (o a lo ancho) de
   * la pantalla, y al llegar la sección se ajusta a la regla.
   */
  const aim = (progress: number) => {
    if (!ruler) return;
    const box = canvas.getBoundingClientRect();
    const rect = ruler.getBoundingClientRect();
    const dock = THREE.MathUtils.smoothstep(progress, 0.6, 0.94);
    const between = (from: number, to: number) => THREE.MathUtils.lerp(from * box.height, to, dock);
    const ndc = (target: THREE.Vector2, x: number, y: number) =>
      target.set(((x - box.left) / box.width) * 2 - 1, 1 - (y / box.height) * 2);
    const top = rect.top - box.top;
    if (narrow.matches) {
      const y = between(0.55, Math.min(top, box.height));
      ndc(dustUniforms.uLineA.value, rect.left, y);
      ndc(dustUniforms.uLineB.value, rect.right, y);
    } else {
      ndc(dustUniforms.uLineA.value, rect.left + 0.5, between(0.06, Math.min(top, box.height * 0.9)));
      ndc(dustUniforms.uLineB.value, rect.left + 0.5, between(0.94, Math.min(rect.bottom - box.top, box.height)));
    }
    dustUniforms.uPx.value.set(2 / box.width, 2 / box.height);
  };

  // --- Controles de la pantalla -------------------------------------------
  const $ = <T extends HTMLElement = HTMLElement>(name: string) => section.querySelector<T>(`[data-work-${name}]`)!;
  const hud = {
    index: $('index'),
    current: $('current'),
    name: $('name'),
    tech: $('tech'),
    visit: $<HTMLAnchorElement>('visit'),
    visitName: $('visit-name'),
    prev: $('prev'),
    next: $('next'),
  };
  /** Proyecto anterior o siguiente; con un filtro puesto, el de esa categoría. */
  const move = (by: 1 | -1) => {
    if (!filter) return goTo(front + by);
    for (let i = front + by; i >= 0 && i < N; i += by) if (projects[i].category === filter) return goTo(i);
  };
  hud.prev.addEventListener('click', () => move(-1));
  hud.next.addEventListener('click', () => move(1));
  const filters = [...section.querySelectorAll<HTMLButtonElement>('[data-work-filter]')];
  for (const button of filters) {
    button.addEventListener('click', () => {
      filter = button.dataset.workFilter ?? '';
      lastActivity = performance.now();
      for (const other of filters) other.setAttribute('aria-pressed', String(other === button));
      if (!filter || projects[front]?.category === filter) return;
      // Al primero de la categoría que venga después; si no hay, al primero.
      const match = (p: Project) => p.category === filter;
      const after = projects.findIndex((p, i) => i > front && match(p));
      goTo(after >= 0 ? after : projects.findIndex(match));
    });
  }
  elements.forEach((el, i) => {
    el.addEventListener('focusin', () => {
      ring = i;
      lastActivity = performance.now();
      goTo(i);
    });
    el.addEventListener('focusout', () => (ring = -1));
  });
  window.addEventListener('keydown', (event) => {
    if (!stage.classList.contains('is-in') || !visible || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowRight') move(1);
    else if (event.key === 'ArrowLeft') move(-1);
  });
  // Si el foco llega a un control que aún no se ve, se completa la entrada.
  section.querySelector('.work__hud')?.addEventListener('focusin', () => {
    const y = window.scrollY;
    if (y < trackTop + lead - 2 || y > trackTop + lead + (N - 1) * step + 2) goTo(front);
  });
  window.addEventListener('touchstart', () => (touching = true), { passive: true });
  for (const type of ['touchend', 'touchcancel']) window.addEventListener(type, () => (touching = false), { passive: true });

  // --- Cursor -------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const meshes = cards.map((card) => card.mesh);
  const pick = () => {
    hovered = -1;
    if (Math.abs(pointer.x) > 1) return;
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(meshes, false).find((found) => found.object.visible);
    if (!hit) return;
    hovered = hit.object.userData.index;
    const local = hit.object.worldToLocal(hit.point.clone());
    cards[hovered].uniforms.uPointer.value.set(local.x / CARD_W + 0.5, local.y / CARD_H + 0.5);
  };
  const point = (event: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - r.left) / r.width) * 2 - 1, -(((event.clientY - r.top) / r.height) * 2 - 1));
    lastActivity = performance.now();
  };
  canvas.addEventListener('pointermove', point, { passive: true });
  canvas.addEventListener('pointerleave', () => pointer.set(9, 9));
  canvas.addEventListener('click', (event) => {
    point(event);
    pick();
    if (hovered >= 0) {
      if (hovered === front && entrance > 0.95) window.open(projects[hovered].url, '_blank', 'noopener');
      else goTo(hovered);
    }
    // En táctil no queda cursor: se quita el resalte.
    if (window.matchMedia('(hover: none)').matches) pointer.set(9, 9);
  });

  // Todo subido a la GPU antes de que se vea, repartido para no dar tirones.
  for (const card of cards) {
    renderer.initTexture(card.uniforms.tTitle.value);
    await nextFrame();
  }
  await renderer.compileAsync(scene, camera);

  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(stage);

  // --- Bucle ----------------------------------------------------------------
  let last = performance.now();
  let warm = false;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const y = window.scrollY;
    if (y !== lastY) {
      direction = y > lastY ? 1 : -1;
      lastY = y;
      lastScroll = lastActivity = now;
      snapped = false;
    }
    const into = clamp((y - trackTop) / lead, 0, 1);
    const end = trackTop + lead + (N - 1) * step; // scroll del último proyecto
    const done = clamp((y - end) / screen, 0, 1);
    // Las medidas traen decimales: sin redondear los extremos no se llegaría
    // nunca a 0 o 1 y la escena seguiría dibujando en reposo.
    const out = done > 0.995 ? 1 : done < 0.005 ? 0 : done;
    // Al cargar, o lejos de aquí (un salto por el menú), no hay nada que animar.
    if (!warm || y < trackTop - screen || y > end + screen * 2) leave = out;
    // La salida se ve aunque el escenario ya esté fuera: el lienzo queda fijo.
    const exiting = leave !== out || (leave > 0 && leave < 1);
    // El primer fotograma se dibuja aunque no se vea: así la GPU prepara todo
    // (búferes y programas) antes de que haga falta, sin tirones al llegar.
    if (!visible && !exiting && warm) {
      last = now;
      entrance = into;
      leave = out;
      setTitle(entrance);
      land(leave);
      stage.classList.remove('is-leaving');
      return;
    }
    // Ahorro: 60 fps mientras pasa algo, 30 en reposo.
    const idle = now - lastActivity > 2500;
    if (warm && now - last < (idle ? 31 : 15)) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    // La entrada sigue al scroll, pero nunca va tan deprisa que no se vea.
    const limit = dt * 0.7;
    entrance += clamp((into - entrance) * Math.min(1, dt * 8), -limit, limit);
    if (Math.abs(into - entrance) < 0.002) entrance = into;
    setTitle(entrance);
    const pace = dt * 0.9;
    leave += clamp((out - leave) * Math.min(1, dt * 8), -pace, pace);
    if (Math.abs(out - leave) < 0.002) leave = out;
    land(leave);
    const flying = leave > 0 && leave < 1;
    stage.classList.toggle('is-leaving', flying);
    stage.classList.toggle('is-in', entrance > 0.9 && leave < 0.06);

    // Durante la entrada (raw < 0) la hélice llega girando un poco, con el primer
    // proyecto ya delante.
    const raw = (y - trackTop - lead) / step;
    const target = raw < 0 ? Math.max(-0.45, raw * 0.22) : Math.min(N - 1, raw);
    const previous = position;
    position += (target - position) * Math.min(1, dt * 7);
    speed += (clamp(Math.abs(position - previous) / Math.max(dt, 0.001) / 3.2, 0, 1) - speed) * Math.min(1, dt * 10);
    if (speed < 0.004) speed = 0;

    // Al soltar el scroll se acomoda en un proyecto (o completa la entrada, o la
    // deshace), hacia donde iba el gesto.
    if (!snapped && !touching && now - lastScroll > 240) {
      snapped = true;
      const towards = (value: number) => (direction > 0 ? Math.ceil(value - 0.12) : Math.floor(value + 0.12));
      if (raw > 0 && raw < N - 1) {
        const to = towards(raw);
        if (Math.abs(raw - to) > 0.01) goTo(to);
      } else if (into > 0 && into < 1) scrollToY(trackTop + towards(into) * lead, 0.9);
      else if (out > 0 && out < 1) scrollToY(end + towards(out) * screen, 0.9);
    }

    const current = clamp(Math.round(position), 0, N - 1);
    if (current !== front) {
      const first = front < 0;
      front = current;
      const project = projects[front];
      hud.index.textContent = pad(front + 1);
      hud.name.textContent = project.title;
      hud.tech.textContent = project.tech;
      hud.visit.href = project.url;
      hud.visitName.textContent = project.title;
      hud.prev.setAttribute('aria-disabled', String(front === 0));
      hud.next.setAttribute('aria-disabled', String(front === N - 1));
      if (!first) {
        hud.current.animate([{ opacity: 0, transform: 'translateY(8px)' }, {}], { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
    }

    // Mientras sube (o al irse) el lienzo se difumina por ese borde, sin cortes.
    const bounds = stage.getBoundingClientRect();
    // Solo con el título (el túnel aún en marcha) no hay nada que dibujar.
    const full = !warm && (bounds.top >= window.innerHeight || bounds.bottom <= 0);
    if (warm && ((into === 0 && entrance === 0) || (out === 1 && leave === 1))) {
      if (!cleared) {
        renderer.setRenderTarget(null);
        renderer.clear();
        cleared = true;
        hovered = -1;
      }
      return;
    }
    cleared = false;
    const shownEntrance = full ? 1 : entrance;
    const shownLeave = full ? 0 : leave;
    const over = flying ? 0 : clamp(Math.round((bounds.top / window.innerHeight) * 500), 0, 160);
    const under = flying ? 0 : clamp(Math.round((1 - bounds.bottom / window.innerHeight) * 500), 0, 160);
    const mask = over || under ? `linear-gradient(transparent, #000 ${over}px, #000 calc(100% - ${under}px), transparent)` : '';
    if (canvas.style.maskImage !== mask) canvas.style.maskImage = mask;

    const inside = Math.abs(pointer.x) <= 1;
    look.x += ((inside ? pointer.x : 0) - look.x) * Math.min(1, dt * 3);
    look.y += ((inside ? pointer.y : 0) - look.y) * Math.min(1, dt * 3);
    shared.uTime.value = now / 1000;
    shared.uMouse.value.copy(pointer);

    camera.position.set(look.x * 0.9, 0.15 + look.y * 0.55, layout.radius + distance);
    camera.lookAt(0, 0, layout.radius * 0.6);

    if (flying) hovered = -1;
    else pick();
    canvas.style.cursor = hovered >= 0 ? 'pointer' : '';
    const { radius, drop } = layout;
    // Primero se forma la columna; después entran las tarjetas.
    dustUniforms.uEnter.value = clamp((shownEntrance - 0.03) / 0.49, 0, 1);
    const arriving = clamp((shownEntrance - 0.42) / 0.58, 0, 1);
    // Al salir, primero se van las tarjetas y después viaja la columna.
    const going = clamp(shownLeave / 0.42, 0, 1);
    dustUniforms.uLeave.value = shownLeave;
    if (shownLeave > 0) aim(shownLeave);
    cards.forEach((card, i) => {
      // La hélice da la vuelta: siempre hay tarjetas a los dos lados.
      const rel = THREE.MathUtils.euclideanModulo(i - position + N / 2, N) - N / 2;
      // De la de delante hacia fuera, llegando en remolino desde abajo, cada una
      // por su lado para no cruzarse por delante de las que ya están.
      const order = Math.abs(rel) + (rel < 0 ? 0.5 : 0);
      const k = clamp((arriving - order * 0.1) / 0.5, 0, 1);
      const away = (1 - k) ** 3;
      // Se van hacia arriba, las de fuera primero.
      const gone = clamp((going - Math.max(0, 0.36 - order * 0.12)) / 0.64, 0, 1);
      const lift = gone * gone;
      const apart = away + lift;
      const angle = rel * TURN + apart * (rel < 0 ? -1.5 : 1.5);
      const focus = 1 - THREE.MathUtils.smoothstep(Math.abs(rel), 0.05, 0.85);
      card.hover += ((hovered === i ? 1 : 0) - card.hover) * Math.min(1, dt * 8);
      card.dim += ((filter && projects[i].category !== filter ? 1 : 0) - card.dim) * Math.min(1, dt * 6);
      const reach = (radius + card.hover * 0.18) * (1 + apart * 0.7);
      const alpha = THREE.MathUtils.smoothstep(k, 0, 0.45) * (1 - THREE.MathUtils.smoothstep(gone, 0.3, 0.9));
      card.mesh.visible = Math.abs(rel) < 4.6 && alpha > 0.001;
      card.uniforms.uAlpha.value = alpha;
      (card.mesh.material as THREE.ShaderMaterial).transparent = alpha < 0.999;
      const height = -rel * drop + Math.sin(now / 1700 + i) * 0.04 - away * 3.5 + lift * 4.5;
      card.mesh.position.set(Math.sin(angle) * reach, height, Math.cos(angle) * reach);
      card.mesh.rotation.set(-look.y * 0.05 * focus, angle + look.x * 0.07 * focus, -Math.sin(angle) * 0.05);
      card.uniforms.uFocus.value = focus;
      card.uniforms.uHover.value = card.hover;
      card.uniforms.uDim.value = card.dim;
      card.uniforms.uSpeed.value = speed;
      card.uniforms.uRing.value = ring === i ? 1 : 0;
    });

    dustUniforms.uSpin.value = -position * TURN * 0.55 + now / 26000;
    dustUniforms.uRise.value = position * drop;

    // 1) Lo que se verá a través del cristal (si queda alguna tarjeta).
    const shown = meshes.map((mesh) => mesh.visible);
    if (shown.includes(true)) {
      meshes.forEach((mesh, i) => {
        const rel = THREE.MathUtils.euclideanModulo(i - position + N / 2, N) - N / 2;
        mesh.visible = shown[i] && Math.abs(rel) > 1.6;
      });
      paperUniforms.uOrigin.value.set(bounds.left + window.scrollX, (flying ? 0 : bounds.top) + y);
      paper.visible = true;
      tBehind.value = blank;
      renderer.setRenderTarget(behind);
      renderer.render(scene, camera);
      meshes.forEach((mesh, i) => (mesh.visible = shown[i]));
    }
    // 2) La escena, con el cristal leyendo de ahí.
    paper.visible = false;
    tBehind.value = behind.texture;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    warm = true;
    perf.workRenders++;
  };
  requestAnimationFrame(frame);
}
