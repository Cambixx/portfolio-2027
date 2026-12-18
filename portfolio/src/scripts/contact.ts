// Contacto: entrada de la sección, hora de Madrid en vivo (contador de
// text-motion), botón de copiar el correo y la matriz del pie, que se llena con
// el orden del loader según se baja hasta el final de la página.
import { roll, scrambleTo } from './text-motion';

const section = document.querySelector<HTMLElement>('[data-ct]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// --- Entrada ------------------------------------------------------------------
if (section) {
  const enter = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      section.classList.add('is-in');
      enter.disconnect();
    },
    { rootMargin: '0px 0px -20% 0px' },
  );
  enter.observe(section.querySelector('.ct__mail') ?? section);
}

// --- Hora de Madrid -------------------------------------------------------------
const clock = section?.querySelector<HTMLElement>('[data-ct-clock]');
const offset = section?.querySelector<HTMLElement>('[data-ct-offset]');
if (clock) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  // UTC+1 en invierno, UTC+2 en verano: se lee del propio huso.
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', timeZoneName: 'shortOffset' });
  let timer = 0;
  let first = true;
  const tick = () => {
    const now = new Date();
    const next = time.format(now);
    if (first || reducedMotion) {
      clock.textContent = next;
      first = false;
    } else if (clock.textContent !== next) {
      roll(clock, next, 1);
    }
    if (offset) {
      const name = zone.formatToParts(now).find((part) => part.type === 'timeZoneName')?.value ?? 'GMT+1';
      offset.textContent = name.replace('GMT', 'UTC');
    }
  };
  // Solo corre mientras se ve.
  new IntersectionObserver(([entry]) => {
    window.clearInterval(timer);
    if (!entry.isIntersecting) return;
    first = true;
    tick();
    timer = window.setInterval(tick, 1000);
  }).observe(clock);
}

// --- Copiar el correo -------------------------------------------------------------
const copy = section?.querySelector<HTMLButtonElement>('[data-ct-copy]');
const copyLabel = copy?.querySelector<HTMLElement>('[data-ct-copy-label]');
const announce = section?.querySelector<HTMLElement>('[data-ct-announce]');
if (copy && copyLabel) {
  const idle = copyLabel.textContent ?? '';
  const done = copy.dataset.done ?? '';
  let reset = 0;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copy.dataset.ctCopy ?? '');
    } catch {
      // Sin portapapeles (contexto no seguro): el enlace mailto sigue ahí.
      return;
    }
    window.clearTimeout(reset);
    copy.classList.add('is-done');
    scrambleTo(copyLabel, done);
    if (announce) announce.textContent = done;
    reset = window.setTimeout(() => {
      copy.classList.remove('is-done');
      scrambleTo(copyLabel, idle);
      if (announce) announce.textContent = '';
    }, 2200);
  });
}

// --- Matriz del pie -------------------------------------------------------------
const footer = document.querySelector<HTMLElement>('[data-ct-footer]');
const cells = [...(footer?.querySelectorAll<HTMLElement>('[data-bayer]') ?? [])];
if (section && cells.length) {
  let frame = 0;
  const paint = () => {
    frame = 0;
    // 0 cuando la sección asoma por abajo, 1 al llegar al final de la página.
    const top = section.getBoundingClientRect().top + window.scrollY;
    const start = top - window.innerHeight;
    const end = document.documentElement.scrollHeight - window.innerHeight;
    const progress = Math.min(1, Math.max(0, (window.scrollY - start) / Math.max(1, end - start)));
    for (const cell of cells) cell.classList.toggle('is-on', Number(cell.dataset.bayer) / 16 < progress);
  };
  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };
  // Solo escucha el scroll cerca del final.
  new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        window.addEventListener('scroll', onScroll, { passive: true });
        paint();
      } else {
        window.removeEventListener('scroll', onScroll);
      }
  }).observe(section);
}
