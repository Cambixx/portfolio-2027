// Stack: la matriz se enciende (tramado Bayer, en el CSS) la primera vez que
// entra en pantalla, y la fila de Rust/WASM enseña métricas en vivo de esta
// web (las que manda la escena del hero), con el contador de text-motion.
import { perf } from './perf';
import { roll } from './text-motion';

const section = document.querySelector<HTMLElement>('[data-stack]');
const live = section?.querySelector<HTMLElement>('[data-stack-live]');
const metric = (name: string) => live?.querySelector<HTMLElement>(`[data-metric="${name}"]`) ?? null;
const fluid = metric('fluid');
const sdf = metric('sdf');
const figures = metric('figures');
const particles = metric('particles');
const locale = particles?.dataset.locale ?? 'es';
const UPDATE_MS = 1500;

const number = (value: number, decimals: number) =>
  value > 0 ? value.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : '—';

function update() {
  if (fluid) roll(fluid, number(perf.hero.fluidMs, 2), 1);
  if (sdf) roll(sdf, number(perf.hero.bakeMs, 1), 1);
  // El logo más las figuras animadas que ya se han descargado.
  if (figures) roll(figures, perf.hero.figures > 0 ? String(perf.hero.figures + 1) : '—', 1);
  if (particles) roll(particles, number(perf.hero.particles, 0), 1);
}

if (section) {
  // Encendido de la matriz, una vez.
  const power = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      section.classList.add('is-on');
      power.disconnect();
    },
    { rootMargin: '0px 0px -25% 0px' },
  );
  power.observe(section.querySelector('.stack__matrix') ?? section);

  // Métricas: solo se refrescan mientras la tarjeta está a la vista.
  let timer = 0;
  if (live) {
    new IntersectionObserver(([entry]) => {
      window.clearInterval(timer);
      if (!entry.isIntersecting) return;
      update();
      timer = window.setInterval(update, UPDATE_MS);
    }).observe(live);
  }
}
