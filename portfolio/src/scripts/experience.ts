// Experiencia: marca como activo el puesto que cruza la mitad de la pantalla y
// actualiza el riel con transiciones suaves:
// - años: contador mecánico, solo giran los dígitos que cambian, en el sentido
//   del scroll;
// - empresa y duración (mono): se recomponen letra a letra, como los enlaces;
// - regla: un solo indicador que se desliza y se estira al nuevo periodo, y los
//   años del periodo se encienden.
// Los segmentos de la regla llevan a su puesto.
import { lenis } from './smooth-scroll';
import { roll, scrambleTo } from './text-motion';

const section = document.querySelector<HTMLElement>('[data-xp]');
const items = [...(section?.querySelectorAll<HTMLElement>('[data-xp-item]') ?? [])];
const segments = [...(section?.querySelectorAll<HTMLElement>('[data-xp-segment]') ?? [])];
const ticks = [...(section?.querySelectorAll<HTMLElement>('.xp__tick') ?? [])];
const glider = section?.querySelector<HTMLElement>('[data-xp-glider]');
const startEl = section?.querySelector<HTMLElement>('[data-xp-start]');
const endEl = section?.querySelector<HTMLElement>('[data-xp-end]');
const companyEl = section?.querySelector<HTMLElement>('[data-xp-company]');
const durationEl = section?.querySelector<HTMLElement>('[data-xp-duration]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let current = 0;

function setActive(index: number) {
  if (!section || index === current || index < 0) return;
  const direction = index > current ? 1 : -1;
  current = index;
  const item = items[index];
  items.forEach((el, i) => el.classList.toggle('is-active', i === index));

  if (startEl) roll(startEl, item.dataset.start ?? '', direction);
  if (endEl) roll(endEl, item.dataset.end ?? '', direction);
  if (companyEl) scrambleTo(companyEl, item.dataset.company ?? '');
  if (durationEl) scrambleTo(durationEl, item.dataset.duration ?? '');

  // Regla: el indicador se desliza y los años del periodo se encienden.
  glider?.style.setProperty('--from', item.dataset.from ?? '0');
  glider?.style.setProperty('--len', item.dataset.len ?? '0');
  const start = Number(item.dataset.startYear);
  const end = Number(item.dataset.endYear);
  ticks.forEach((tick) => {
    const year = Number(tick.dataset.year);
    tick.classList.toggle('is-in', year >= start && year <= end);
  });
}

if (section && items.length) {
  // Activo = el puesto que ocupa la franja central de la pantalla.
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) setActive(items.indexOf(entry.target as HTMLElement));
      }
    },
    { rootMargin: '-45% 0px -54% 0px' },
  );
  items.forEach((item) => observer.observe(item));

  segments.forEach((segment, i) =>
    segment.addEventListener('click', () => {
      const target = items[i];
      if (lenis) lenis.scrollTo(target, { offset: -window.innerHeight * 0.3 });
      else target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }),
  );
}
