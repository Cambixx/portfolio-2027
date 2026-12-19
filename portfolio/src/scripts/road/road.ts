// De Experiencia a Formación: la regla de años se deshace en partículas, la
// página se funde a papel y las partículas forman una carretera por la que se
// avanza. Al fondo aparece el título «Formación y Trayectoria», que crece hasta
// quedar de cabecera, y las partículas se reagrupan en la cota («14 años de
// desvío»). Va ligado al scroll y se deshace al subir. WebGL2 sin librería, con
// el mismo fluido del cursor (Rust/WASM) que las figuras de la portada.
import initWasm, { Fluid } from '../../wasm/fluid/fluid.js';
import { FRAGMENT, VERTEX } from './shaders';

const PERIOD = 3; // tramo pintado + hueco
const DASH = 1.6;
const DASHES = 14;
const DEPTH = PERIOD * DASHES;
const FLUID_SIZE = 128;
const STATE = 5; // floats por partícula: desvío, velocidad y revuelo

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const ramp = (v: number, from: number, to: number) => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Cada partícula: su sitio en la carretera y cuatro azares para lo demás. */
function particles(total: number) {
  const road = new Float32Array(total * 4); // lado, altura, avance, tipo
  const jitter = new Float32Array(total * 3); // desvío x, y, avance dentro del tramo
  const random = new Float32Array(total * 4);
  const rnd = Math.random;
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  for (let i = 0; i < total; i++) {
    const roll = rnd();
    const side = rnd() < 0.5 ? -1 : 1;
    if (roll < 0.34) {
      // Línea discontinua.
      road.set([0, 0, Math.floor(rnd() * DASHES) * PERIOD, 0], i * 4);
      jitter.set([(rnd() - 0.5) * 0.23, 0, rnd() * DASH], i * 3);
    } else if (roll < 0.58) {
      // Bordes de la calzada.
      road.set([side, 0, rnd() * DEPTH, 1], i * 4);
      jitter.set([gauss() * 0.045, 0, 0], i * 3);
    } else if (roll < 0.66) {
      // Hitos a los lados: son los que dan la velocidad.
      road.set([side * 1.35, 0, Math.floor(rnd() * 7) * 6 + 1.5, 2], i * 4);
      jitter.set([gauss() * 0.03, rnd() * 0.55, gauss() * 0.03], i * 3);
    } else if (roll < 0.8) {
      // Polvo en el aire.
      road.set([(rnd() - 0.5) * 7, rnd() * 3.6, rnd() * DEPTH, 3], i * 4);
    } else {
      // Grano del asfalto.
      road.set([(rnd() - 0.5) * 1.9, 0, rnd() * DEPTH, 4], i * 4);
    }
    random.set([rnd(), rnd(), rnd(), rnd()], i * 4);
  }
  return [road, jitter, random];
}

export async function init() {
  const section = document.querySelector<HTMLElement>('[data-road]');
  const canvas = section?.querySelector<HTMLCanvasElement>('canvas');
  const arrival = section?.querySelector<HTMLElement>('[data-road-arrival]');
  const title = arrival?.querySelector<HTMLElement>('.section-head__title');
  const xp = document.querySelector<HTMLElement>('[data-xp]');
  const edu = document.querySelector<HTMLElement>('[data-edu]');
  const rail = xp?.querySelector<HTMLElement>('.xp__rail');
  const ruler = xp?.querySelector<HTMLElement>('.xp__ruler');
  const glider = xp?.querySelector<HTMLElement>('[data-xp-glider]');
  const cota = edu?.querySelector<HTMLElement>('.edu__cota');
  if (!section || !canvas || !arrival || !title || !xp || !edu || !rail || !ruler || !glider || !cota) return;

  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 no disponible');
  const wasm = await initWasm();
  const fluid = new Fluid(FLUID_SIZE);
  fluid.set_fade(1.2, 1.6); // como en la portada

  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.transformFeedbackVaryings(program, ['tfState', 'tfStirred'], gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'shader');
  gl.useProgram(program);

  // Datos fijos y dos copias del estado: se lee de una y se escribe en la otra.
  const total = Math.min(window.innerWidth, window.innerHeight) < 700 ? 16000 : 32000;
  const upload = (data: Float32Array, usage: number) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    return buffer;
  };
  const attribute = (location: number, size: number, stride = 0, offset = 0) => {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
  };
  const fixed = particles(total).map((data) => [upload(data, gl.STATIC_DRAW), data.length / total] as const);
  const zeros = new Float32Array(total * STATE);
  const states = [upload(zeros, gl.DYNAMIC_COPY), upload(zeros, gl.DYNAMIC_COPY)];
  const arrays = states.map((state) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    fixed.forEach(([buffer, size], location) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      attribute(location, size);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, state);
    attribute(3, 4, STATE * 4, 0);
    attribute(4, 1, STATE * 4, 16);
    return array;
  });
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  const feedbacks = states.map((state) => {
    const feedback = gl.createTransformFeedback();
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, state);
    return feedback;
  });
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null);
  let source = 0;

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FLUID_SIZE, FLUID_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // color ya multiplicado por alfa

  const locations = new Map<string, WebGLUniformLocation | null>();
  const set = (name: string, x: number, y?: number) => {
    let location = locations.get(name);
    if (location === undefined) locations.set(name, (location = gl.getUniformLocation(program, name)));
    if (y === undefined) gl.uniform1f(location, x);
    else gl.uniform2f(location, x, y);
  };
  set('uYears', xp.querySelectorAll('.xp__tick').length - 1);
  set('uFlowRange', fluid.vel_range());

  const narrow = window.matchMedia('(max-width: 900px)'); // regla tumbada y cota de pie
  let stickyTop = 0;
  let below = 0; // lo que queda de Experiencia por debajo del riel
  // Centro y alto del texto del título dentro de su caja (desde ahí se escala).
  let text = { x: 0, y: 0, height: 0 };
  const measure = () => {
    stickyTop = Number.parseFloat(getComputedStyle(rail).top) || 0;
    const style = getComputedStyle(xp);
    below = Number.parseFloat(style.paddingBottom) + Number.parseFloat(style.borderBottomWidth);
    title.style.transform = '';
    const range = document.createRange();
    range.selectNodeContents(title);
    const box = title.getBoundingClientRect();
    const words = range.getBoundingClientRect();
    text = { x: words.left + words.width / 2 - box.left, y: words.top + words.height / 2 - box.top, height: words.height };
    title.style.transformOrigin = `${text.x}px ${text.y}px`;
  };

  /** 0: la regla sigue en el riel. 1: Formación en su sitio, con la cota hecha. */
  const progress = () => {
    const from = section.getBoundingClientRect().top + window.scrollY - (stickyTop + rail.offsetHeight + below); // el riel deja de estar fijo
    const box = cota.getBoundingClientRect();
    const top = edu.getBoundingClientRect().top;
    // Acaba con el título a la vista: en ancho, con la cota a media pantalla; en
    // estrecho, con la sección arriba del todo. Nunca pasada la sección, para que
    // el enlace del menú caiga en el final.
    const rest = narrow.matches ? 0 : Math.max(0, window.innerHeight * 0.5 - (box.top - top + box.height / 2));
    const to = top + window.scrollY - rest;
    // Las medidas con decimales dejan los extremos a un pelo de 0 y de 1.
    const p = clamp((window.scrollY - from) / (to - from));
    return { p: p < 0.001 ? 0 : p > 0.998 ? 1 : p, from, to, rest };
  };

  let docked = false;
  const apply = (p: number) => {
    xp.classList.toggle('is-flown', p > 0.004);
    const now = p > 0.975;
    edu.classList.toggle('is-docked', now);
    edu.classList.toggle('is-arrived', p >= 0.999);
    if (now && !docked) edu.dispatchEvent(new Event('edu:reveal'));
    docked = now;
  };

  const mouse = { x: 9, y: 9 };
  const look = { x: 0, y: 0 };
  let moved = 0;
  let previous: { u: number; v: number } | null = null; // último punto del trazo
  window.addEventListener(
    'pointermove',
    (event) => {
      mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
      mouse.y = 1 - (event.clientY / window.innerHeight) * 2;
      moved = performance.now();
    },
    { passive: true },
  );
  document.documentElement.addEventListener('pointerleave', () => (mouse.x = mouse.y = 9));

  /** El cursor empuja el fluido como en la portada. */
  const stir = (dt: number, aspect: number) => {
    if (mouse.x > 1 || dt <= 0) previous = null;
    else {
      const u = mouse.x * 0.5 + 0.5;
      const v = mouse.y * 0.5 + 0.5;
      if (previous) {
        const vx = (u - previous.u) / dt;
        const vy = (v - previous.v) / dt;
        const speed = Math.hypot(vx * aspect, vy);
        if (speed > 0.02) {
          const gain = 2.4 * Math.min(1, 1.5 / speed);
          const radius = 0.05 + 0.04 * Math.min(1, speed / 1.5);
          fluid.stroke(previous.u, previous.v, u, v, vx * gain, vy * gain, radius, aspect, Math.min(0.3, speed * 0.15));
        }
      }
      previous = { u, v };
    }
    fluid.step(dt);
    const pixels = new Uint8Array(wasm.memory.buffer, fluid.texture_ptr(), FLUID_SIZE * FLUID_SIZE * 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FLUID_SIZE, FLUID_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  };

  /** Al volver a empezar no queda nada removido de la vez anterior. */
  const settle = () => {
    for (const state of states) {
      gl.bindBuffer(gl.ARRAY_BUFFER, state);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, zeros);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    for (let i = 0; i < 4; i++) fluid.step(1);
    previous = null;
  };

  /** El título nace en el horizonte y crece hasta su sitio de cabecera. */
  const arrive = (p: number, horizonX: number, horizonY: number, rest: number) => {
    const q = clamp((p - 0.4) / 0.52);
    const on = q > 0 && p < 0.999;
    arrival.style.visibility = on ? 'visible' : '';
    if (!on) return;
    const home = ramp(q, 0.62, 1);
    const scale = 0.04 ** (1 - q);
    const x = title.offsetLeft + text.x;
    const y = rest + title.offsetTop + text.y;
    const dx = (horizonX - x) * (1 - home);
    const dy = (horizonY - (text.height * scale) / 2 - 6 - y) * (1 - home);
    arrival.style.transform = `translateY(${rest}px)`;
    arrival.style.setProperty('--rest', String(ramp(p, 0.9, 0.98)));
    title.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${scale.toFixed(4)})`;
    title.style.opacity = String(ramp(q, 0, 0.2));
  };

  const draw = (p: number, time: number, speed: number, dt: number, rest: number) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    const flat = narrow.matches;
    set('uRes', width, height);
    set('uDpr', dpr);
    set('uAspect', width / height);
    set('uHalf', width < height ? 1.05 : 2.3);

    // La regla donde se quedó fija (su caja real ya se va hacia arriba).
    const r = ruler.getBoundingClientRect();
    const stuck = stickyTop + ruler.offsetTop;
    if (flat) {
      set('uRulerA', r.right, stuck + 0.5); // hoy, a la derecha
      set('uRulerB', r.left, stuck + 0.5);
      set('uTickDir', 0, 1);
    } else {
      set('uRulerA', r.left + 0.5, stuck);
      set('uRulerB', r.left + 0.5, stuck + r.height);
      set('uTickDir', 1, 0);
    }
    const from = Number(glider.style.getPropertyValue('--from'));
    set('uGlider', from, from + Number(glider.style.getPropertyValue('--len')));
    const box = cota.getBoundingClientRect();
    if (flat) {
      set('uCotaA', box.left + box.width / 2, box.top + 0.5);
      set('uCotaB', box.left + box.width / 2, box.bottom - 0.5);
      set('uStopDir', 1, 0);
    } else {
      set('uCotaA', box.left + 0.5, box.top + box.height / 2);
      set('uCotaB', box.right - 0.5, box.top + box.height / 2);
      set('uStopDir', 0, 1);
    }

    // Guion: se sueltan, forman la carretera, se avanza y vuelven a ser línea.
    set('uFade', ramp(p, 0, 0.012) * (1 - ramp(p, 0.968, 0.996)));
    set('uLoose', ramp(p, 0.012, 0.09));
    set('uIn', clamp((p - 0.07) / 0.22));
    set('uOut', clamp((p - 0.74) / 0.22));
    set('uTime', time);
    set('uTravel', p * DEPTH * 1.8 + time * 0.45);
    // La cámara baja hasta la calzada al entrar y despega antes de la cota.
    set('uHeight', 1.25 + 1.9 * (1 - ramp(p, 0.1, 0.4)) + 1.3 * ramp(p, 0.66, 0.84));
    set('uSpeed', speed);
    // Dos curvas: el desvío.
    const curve = Math.sin(clamp((p - 0.24) / 0.52) * Math.PI * 2) * 0.0038;
    set('uCurve', curve);
    const inside = mouse.x <= 1;
    look.x += ((inside ? mouse.x : 0) - look.x) * 0.05;
    look.y += ((inside ? mouse.y : 0) - look.y) * 0.05;
    const vanishX = look.x * 0.05 - curve * 6;
    const vanishY = 0.12 + look.y * 0.035;
    set('uVanish', vanishX, vanishY);
    set('uDt', dt * 60);
    stir(dt, width / height);
    arrive(p, ((vanishX + 1) / 2) * width, ((1 - vanishY) / 2) * height, rest);

    // La página se funde a papel mientras dura el viaje.
    const veil = ramp(p, 0.02, 0.16) * (1 - ramp(p, 0.8, 0.95));
    gl.clearColor(0.945 * veil, 0.941 * veil, 0.925 * veil, veil);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindVertexArray(arrays[source]);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedbacks[1 - source]);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, total);
    gl.endTransformFeedback();
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    source = 1 - source;
  };

  // Un bucle solo mientras la secuencia está a medias: lo despierta el scroll.
  let shown = -1;
  let speed = 0;
  let last = 0;
  let scrolled = 0;
  let running = false;
  const frame = (now: number) => {
    const { p: target, from, to, rest } = progress();
    const dt = clamp((now - last) / 1000, 0.001, 0.05);
    // Al cargar o tras un salto lejano se va directo al punto que toque.
    const far = window.scrollY < from - window.innerHeight || window.scrollY > to + window.innerHeight;
    const before = shown < 0 || far ? target : shown;
    shown = before + (target - before) * Math.min(1, dt * 7);
    if (Math.abs(target - shown) < 0.0005) shown = target;
    apply(shown);
    if (shown === target && (target === 0 || target === 1)) {
      canvas.style.display = '';
      arrival.style.visibility = '';
      running = false;
      return;
    }
    requestAnimationFrame(frame);
    // Ahorro: 30 fps si nadie toca nada.
    if (now - Math.max(scrolled, moved) > 2000 && now - last < 31) return;
    speed += (clamp((Math.abs(shown - before) / dt) * 4) - speed) * Math.min(1, dt * 6);
    last = now;
    canvas.style.display = 'block';
    // Si el scroll va por delante de la animación, el título sube con la página.
    draw(shown, now / 1000, speed, dt, rest - Math.max(0, window.scrollY - to));
  };
  const wake = () => {
    scrolled = performance.now();
    if (running) return;
    running = true;
    settle();
    requestAnimationFrame(frame);
  };
  window.addEventListener('scroll', wake, { passive: true });
  new ResizeObserver(() => {
    measure();
    wake();
  }).observe(document.body);
  await document.fonts.ready;
  measure();
  edu.classList.add('edu--linked');
  wake();
}
