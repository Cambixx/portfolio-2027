// Notas a mano (Note.astro): se escriben al entrar en pantalla; la del hero,
// cuando termina la intro. Una sola vez cada una.
const notes = [...document.querySelectorAll<HTMLElement>('[data-note]')];
const write = (note: HTMLElement) => note.classList.add('is-written');

const inView = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      write(entry.target as HTMLElement);
      inView.unobserve(entry.target);
    }
  },
  { rootMargin: '0px 0px -20% 0px' },
);

for (const note of notes) {
  if (note.dataset.note !== 'hero') {
    inView.observe(note);
  } else if (document.documentElement.classList.contains('is-ready')) {
    write(note);
  } else {
    window.addEventListener('hero:ready', () => write(note), { once: true });
  }
}
