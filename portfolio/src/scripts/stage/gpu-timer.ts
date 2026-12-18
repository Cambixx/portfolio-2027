// Cronómetro de GPU por pase (EXT_disjoint_timer_query_webgl2), solo con
// ?perf. Mide un fotograma de cada 15 para no interferir, y lee los
// resultados cuando la GPU los tiene listos (sin bloquear).

type Pass = 'sim' | 'scene';
const PASSES: Pass[] = ['sim', 'scene'];

export function createGpuTimer(gl: WebGL2RenderingContext) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  if (!ext) return null;

  const pending: { pass: Pass; query: WebGLQuery }[] = [];
  const totals: Record<Pass, number> = { sim: 0, scene: 0 };
  const counts: Record<Pass, number> = { sim: 0, scene: 0 };
  let frame = 0;
  let active: { pass: Pass; query: WebGLQuery } | null = null;

  return {
    /** Llamar al principio de cada fotograma. */
    tick() {
      frame++;
      // Recoge resultados listos.
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      for (let i = pending.length - 1; i >= 0; i--) {
        const { pass, query } = pending[i];
        if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) continue;
        if (!disjoint) {
          totals[pass] += gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
          counts[pass] += 1;
        }
        gl.deleteQuery(query);
        pending.splice(i, 1);
      }
    },
    begin(pass: Pass) {
      if (frame % 15 !== 0 || active || pending.length > 12) return;
      const query = gl.createQuery();
      if (!query) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      active = { pass, query };
    },
    end(pass: Pass) {
      if (!active || active.pass !== pass) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push(active);
      active = null;
    },
    /** Media en ms por pase desde la última lectura. */
    read() {
      const out = {} as Record<Pass, number>;
      for (const pass of PASSES) {
        out[pass] = counts[pass] ? totals[pass] / counts[pass] : 0;
        totals[pass] = 0;
        counts[pass] = 0;
      }
      return out;
    },
  };
}
