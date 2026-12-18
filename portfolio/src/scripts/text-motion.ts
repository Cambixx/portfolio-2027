// Transiciones de texto compartidas por las secciones:
// - roll: contador mecánico (solo giran los dígitos que cambian);
// - scrambleTo: recompone un texto mono letra a letra, como los enlaces.
// Con movimiento reducido cambian al instante.

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'; // --ease-out
const ROLL_MS = 650;
const ROLL_STAGGER_MS = 55;
const GLYPHS = '#%&*+=<>/\\[]{}01';
const SCRAMBLE_FRAME_MS = 30;

/**
 * Contador: cambia el texto girando cada dígito distinto en su ranura (el
 * nuevo entra por abajo si se baja, por arriba si se sube). Si no son dos
 * números del mismo largo ("Actualidad" → "2021"), gira la palabra entera.
 */
export function roll(el: HTMLElement, next: string, direction: 1 | -1) {
  const previous = el.dataset.value ?? el.textContent ?? '';
  el.dataset.value = next;
  if (previous === next) return;
  if (reducedMotion) {
    el.textContent = next;
    return;
  }
  // Si llega otro cambio a mitad de giro, se parte del valor anterior ya fijo.
  el.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());

  // Números (con separadores: 0.92, 150.000, 11:42:07) del mismo largo: dígito a dígito.
  const numeric = /^[\d.,:\s\u00a0\u202f]+$/;
  const perDigit = previous.length === next.length && numeric.test(previous) && numeric.test(next);
  const before = perDigit ? [...previous] : [previous];
  const after = perDigit ? [...next] : [next];
  const animations: Animation[] = [];
  el.textContent = '';
  let order = 0;
  // De derecha a izquierda, como un cuentakilómetros.
  const delays = after.map((unit, i) => (unit === before[i] ? -1 : 0));
  for (let i = after.length - 1; i >= 0; i--) if (delays[i] === 0) delays[i] = order++ * ROLL_STAGGER_MS;

  after.forEach((unit, i) => {
    if (delays[i] < 0) {
      el.append(unit);
      return;
    }
    const slot = document.createElement('span');
    slot.className = 'roll';
    const outgoing = document.createElement('span');
    outgoing.textContent = before[i];
    const incoming = document.createElement('span');
    incoming.textContent = unit;
    slot.append(outgoing, incoming);
    el.append(slot);
    const timing = { duration: ROLL_MS, delay: delays[i], easing: EASE, fill: 'both' as const };
    animations.push(
      outgoing.animate(
        [
          { transform: 'translateY(0)', opacity: 1 },
          { transform: `translateY(${-direction * 105}%)`, opacity: 0 },
        ],
        timing,
      ),
      incoming.animate(
        [
          { transform: `translateY(${direction * 105}%)`, opacity: 0 },
          { transform: 'translateY(0)', opacity: 1 },
        ],
        timing,
      ),
    );
  });

  // Al terminar queda texto normal (sin ranuras).
  Promise.all(animations.map((animation) => animation.finished))
    .then(() => {
      if (el.dataset.value === next) el.textContent = next;
    })
    .catch(() => {});
}

/** Recompone un texto mono hacia otro, letra a letra con símbolos de paso. */
export function scrambleTo(el: HTMLElement, next: string) {
  window.clearInterval(Number(el.dataset.timer));
  const previous = el.dataset.value ?? el.textContent ?? '';
  el.dataset.value = next;
  if (previous === next) return;
  if (reducedMotion) {
    el.textContent = next;
    return;
  }
  const length = Math.max(previous.length, next.length);
  const SETTLE_DELAY = 3;
  let frame = 0;
  const timer = window.setInterval(() => {
    frame += 1;
    const settled = frame - SETTLE_DELAY;
    let text = '';
    for (let i = 0; i < length; i++) {
      const target = next[i] ?? '';
      if (i < settled) text += target;
      else if (target === ' ' || (!target && i >= settled + 2)) text += target;
      else text += GLYPHS[(Math.random() * GLYPHS.length) | 0];
    }
    el.textContent = text;
    if (settled >= length) {
      window.clearInterval(timer);
      el.textContent = next;
    }
  }, SCRAMBLE_FRAME_MS);
  el.dataset.timer = String(timer);
}

