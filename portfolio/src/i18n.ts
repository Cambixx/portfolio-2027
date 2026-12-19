// Contenido del portfolio por idioma (copiado de portfolio-2026/src/data).
const files = import.meta.glob<{ default: unknown }>('./data/*/*.json', { eager: true });

export const locales = ['es', 'en'] as const;
export type Locale = (typeof locales)[number];

type Json = Record<string, any>;

export function getContent(locale: Locale) {
  const pick = (name: string) => (files[`./data/${locale}/${name}.json`]?.default ?? {}) as Json;
  return {
    site: pick('site'),
    hero: pick('hero'),
    ui: pick('ui'),
    contact: pick('contact'),
    projects: pick('projects'),
    experience: pick('experience'),
    education: pick('education'),
    stack: pick('stack'),
  };
}

export type Content = ReturnType<typeof getContent>;

/** Textos propios de esta versión que no estaban en los JSON. */
export const extra = {
  es: {
    title: 'Carlos Rábago — Desarrollador Frontend',
    description:
      'Portfolio de Carlos Rábago, desarrollador frontend e ingeniero industrial en Madrid. Interfaces web interactivas con Three.js, GSAP y WebGL.',
    logoAlt: 'Logotipo CR de Carlos Rábago',
    loading: 'CARGANDO',
    introSkip: 'SALTAR INTRO',
    skip: 'Saltar al contenido',
    current: 'ACTUAL',
    tunnelFloor: 'Precisión|Rendimiento|Interacción|Movimiento|Detalle|Código',
    tunnelSide: 'Pienso|Diseño|Construyo|Pruebo|Lanzo|Itero',
    tagLabel: 'rust/wasm',
    tagTitle: 'Fluido y campo de distancias del logo calculados en Rust, compilado a WebAssembly',
    clock: 'MADRID',
    madeWith: 'Hecho con Astro, Three.js y Rust/WASM',
    credits: 'Figuras 3D (en partículas):',
    rustNote: 'El logo del inicio es un campo de distancias 3D que Rust construye en tu navegador, y el remolino que mueve sus partículas es una simulación de fluidos (stable fluids), también en Rust compilado a WebAssembly. Las figuras que alterna son modelos 3D animados que la GPU recoloca en cada fotograma. Todo corre en un Web Worker junto al render de WebGL.',
    stackKey: 'PRINCIPALES',
    notes: {
      hero: 'pásale el ratón.\nno muerde.',
      xp: 'de mover palés\na mover píxeles.',
      edu: '14 años de desvío.\nmereció la pena.',
      stack: 'sí, en directo.\nes tu navegador\nsudando.',
      contact: 'contesto rápido.\npalabra de ingeniero.',
    },
    contact: { localTime: 'HORA EN MADRID', copy: 'COPIAR CORREO', copied: 'COPIADO', top: '↑ VOLVER ARRIBA' },
    live: {
      title: 'EN ESTA WEB',
      measured: 'Medido ahora en tu navegador',
      fluid: 'Fluido',
      perStep: 'ms/paso',
      sdf: 'Logo (SDF)',
      figures: 'Formas en bucle',
      particles: 'Partículas',
    },
    visit: 'Ver web',
    work: { ask: '¿QUÉ BUSCAS?', prev: 'Proyecto anterior', next: 'Proyecto siguiente' },
  },
  en: {
    title: 'Carlos Rábago — Frontend Developer',
    description:
      'Portfolio of Carlos Rábago, frontend developer and industrial engineer based in Madrid. Interactive web interfaces with Three.js, GSAP and WebGL.',
    logoAlt: 'Carlos Rábago CR logo',
    loading: 'LOADING',
    introSkip: 'SKIP INTRO',
    skip: 'Skip to content',
    current: 'CURRENT',
    tunnelFloor: 'Precision|Performance|Interaction|Motion|Detail|Code',
    tunnelSide: 'Think|Design|Build|Test|Ship|Iterate',
    tagLabel: 'rust/wasm',
    tagTitle: 'Fluid and logo distance field computed in Rust, compiled to WebAssembly',
    clock: 'MADRID',
    madeWith: 'Built with Astro, Three.js and Rust/WASM',
    credits: '3D figures (as particles):',
    rustNote: 'The hero logo is a 3D distance field that Rust bakes in your browser, and the swirl that moves its particles is a fluid simulation (stable fluids), also in Rust compiled to WebAssembly. The figures it cycles through are animated 3D models that the GPU re-poses every frame. It all runs in a Web Worker next to the WebGL render.',
    stackKey: 'CORE',
    notes: {
      hero: 'go on, poke it.\nit doesn\'t bite.',
      xp: 'from moving pallets\nto moving pixels.',
      edu: 'a 14-year detour.\nworth it.',
      stack: 'yep, live.\nthat\'s your browser\nsweating.',
      contact: 'I reply fast.\nengineer\'s promise.',
    },
    contact: { localTime: 'MADRID TIME', copy: 'COPY EMAIL', copied: 'COPIED', top: '↑ BACK TO TOP' },
    live: {
      title: 'ON THIS SITE',
      measured: 'Measured right now in your browser',
      fluid: 'Fluid',
      perStep: 'ms/step',
      sdf: 'Logo (SDF)',
      figures: 'Shapes in the loop',
      particles: 'Particles',
    },
    visit: 'Visit site',
    work: { ask: 'WHAT ARE YOU AFTER?', prev: 'Previous project', next: 'Next project' },
  },
} satisfies Record<Locale, Record<string, string>>;
