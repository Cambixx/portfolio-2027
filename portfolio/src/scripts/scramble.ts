// Al pasar el ratón, los textos [data-scramble] se "recomponen" letra a letra.
const GLYPHS = '#%&*+=<>/\\[]{}01';
const FRAME_MS = 28;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function scramble(el: HTMLElement) {
  if (el.dataset.scrambling) return;
  const original = el.dataset.text ?? el.textContent ?? '';
  el.dataset.text = original;
  el.dataset.scrambling = '1';
  // Fijar el ancho evita que el texto empuje al resto mientras cambia.
  el.style.display ||= 'inline-block';
  el.style.minWidth = `${el.getBoundingClientRect().width}px`;

  let frame = 0;
  const total = original.length + 6;
  const timer = window.setInterval(() => {
    frame += 1;
    const settled = frame - 6;
    el.textContent = [...original]
      .map((char, i) => (char === ' ' || i < settled ? char : GLYPHS[(Math.random() * GLYPHS.length) | 0]))
      .join('');
    if (frame >= total) {
      window.clearInterval(timer);
      el.textContent = original;
      delete el.dataset.scrambling;
    }
  }, FRAME_MS);
}

if (!reducedMotion) {
  document.addEventListener('pointerover', (event) => {
    const target = (event.target as Element | null)?.closest<HTMLElement>('a, button');
    if (!target) return;
    const el = target.matches('[data-scramble]') ? target : target.querySelector<HTMLElement>('[data-scramble]');
    if (el) scramble(el);
  });
}
