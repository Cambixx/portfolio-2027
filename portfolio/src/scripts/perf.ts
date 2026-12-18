// Overlay de rendimiento (solo con ?perf en la URL): FPS del hilo principal,
// del worker del hero y tiempo del fluido, redibujados de la galería por
// segundo y tareas largas (> 50 ms). Sin ?perf no hace nada.
export const perfEnabled = new URLSearchParams(location.search).has('perf');

export const perf = {
  hero: { fps: 0, fluidMs: 0, bakeMs: 0, particles: 0, figures: 0, gpu: undefined as undefined | { sim: number; scene: number } },
  galleryRenders: 0,
  introFrames: 0,
};

if (perfEnabled) {
  const box = document.createElement('pre');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText =
    'position:fixed;left:8px;top:50%;z-index:9999;margin:0;padding:8px 10px;font:11px/1.4 ui-monospace,monospace;' +
    'background:rgb(22 22 22 / .85);color:#f1f0ec;pointer-events:none;white-space:pre';
  document.body.appendChild(box);

  let frames = 0;
  let longTasks = 0;
  let last = performance.now();
  let gallery = 0;
  let intro = 0;
  try {
    new PerformanceObserver((list) => (longTasks += list.getEntries().length)).observe({ type: 'longtask', buffered: true });
  } catch {}

  const tick = (now: number) => {
    frames++;
    if (now - last >= 1000) {
      const s = (now - last) / 1000;
      const report = {
        mainFps: Math.round(frames / s),
        heroFps: Math.round(perf.hero.fps),
        fluidMs: +perf.hero.fluidMs.toFixed(2),
        bakeMs: +perf.hero.bakeMs.toFixed(1),
        galleryRendersPerS: Math.round((perf.galleryRenders - gallery) / s),
        introFps: Math.round((perf.introFrames - intro) / s),
        longTasks,
        figures: perf.hero.figures,
        ...(perf.hero.gpu ? { gpuSimMs: +perf.hero.gpu.sim.toFixed(2), gpuSceneMs: +perf.hero.gpu.scene.toFixed(2) } : {}),
      };
      gallery = perf.galleryRenders;
      intro = perf.introFrames;
      (window as unknown as { __perf: typeof report }).__perf = report;
      box.textContent = Object.entries(report).map(([k, v]) => `${k.padEnd(18)} ${v}`).join('\n');
      frames = 0;
      last = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
