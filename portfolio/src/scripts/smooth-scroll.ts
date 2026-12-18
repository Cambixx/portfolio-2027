// Scroll suave con Lenis para toda la página. Arranca parado mientras se ve el
// preloader y se suelta cuando el hero avisa de que está listo.
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const lenis = reducedMotion
  ? null
  : new Lenis({
      autoRaf: true,
      anchors: true,
      lerp: 0.085,
      wheelMultiplier: 1,
    });

if (lenis) {
  if (document.documentElement.classList.contains('is-loading')) {
    lenis.stop();
    window.addEventListener('hero:ready', () => lenis.start(), { once: true });
  }
}

/** Velocidad del scroll en px por frame (0 sin Lenis). */
export function scrollVelocity() {
  return lenis?.velocity ?? 0;
}
