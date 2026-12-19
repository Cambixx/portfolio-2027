// Formación: la cota llega de la carretera (scripts/road) y, al formarse, su
// medida cuenta de 00 hasta los años entre titulaciones; el resto de la
// coreografía (años, textos, escala de idiomas) va en el CSS. Sin carretera,
// todo arranca la primera vez que el plano entra en pantalla.
const section = document.querySelector<HTMLElement>('[data-edu]');
const label = section?.querySelector<HTMLElement>('[data-edu-gap]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Igual que la línea de la cota: 1,3 s tras 0,15 s, con --ease-in-out.
const COUNT_DELAY_MS = 150;
const COUNT_MS = 1300;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function setCount(value: number) {
  if (!label) return;
  label.textContent = `${String(value).padStart(2, '0')} ${label.dataset.eduUnit ?? ''}`;
}

function count() {
  if (!label) return;
  const total = Number(label.dataset.eduGap) || 0;
  if (reducedMotion) {
    setCount(total);
    return;
  }
  const start = performance.now() + COUNT_DELAY_MS;
  const tick = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
    setCount(Math.round(easeInOut(t) * total));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

let revealed = false;
function reveal() {
  if (revealed) return;
  revealed = true;
  section?.classList.add('is-in');
  count();
}

if (section) {
  // Mientras no se ve, la medida está a cero (oculta por el CSS).
  if (!reducedMotion) setCount(0);
  section.addEventListener('edu:reveal', reveal);
  const observer = new IntersectionObserver(
    ([entry]) => {
      // Con la carretera (edu--linked) es ella la que avisa.
      if (!entry.isIntersecting || section.classList.contains('edu--linked')) return;
      reveal();
      observer.disconnect();
    },
    { rootMargin: '0px 0px -25% 0px' },
  );
  // Arranca cuando el plano (no la cabecera) ya está a la vista.
  observer.observe(section.querySelector('.edu__layout') ?? section);
}
