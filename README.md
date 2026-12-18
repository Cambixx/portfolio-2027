<div align="center">

<a href="https://carlos-rabago-portfolio.netlify.app">
  <img src="docs/demo.webp" width="100%" alt="Portada del portfolio: el logo hecho de partículas reacciona al cursor y se transforma en una figura 3D que hace un mate">
</a>

# Carlos Rábago · Portfolio

**Desarrollador Frontend e Ingeniero Industrial.**<br>
Una web estática y rápida, con 150.000 partículas en la GPU y un fluido escrito en Rust.

[**Ver la web**](https://carlos-rabago-portfolio.netlify.app) · [**LinkedIn**](https://www.linkedin.com/in/carlos-miguel-r%C3%A1bago-torcates-2a5447208)

![Astro](https://img.shields.io/badge/Astro-7-00727a?style=flat-square&logo=astro&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-r187-00727a?style=flat-square&logo=threedotjs&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-WebAssembly-00727a?style=flat-square&logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-00727a?style=flat-square&logo=typescript&logoColor=white)

</div>

---

## Qué tiene de especial

| Pieza | Cómo está hecha |
|---|---|
| **Partículas en GPU** | 150.000 en escritorio y 70.000 en móvil. Forman el logo y figuras 3D animadas, simuladas por completo en la tarjeta gráfica. |
| **Fluido en Rust** | Simulación *stable fluids* (Jos Stam) compilada a WebAssembly: el cursor abre, arrastra y remueve las partículas. |
| **Fuera del hilo principal** | La escena 3D vive en un Web Worker con `OffscreenCanvas`; el scroll y la interfaz no esperan por ella. |
| **Figuras horneadas** | Los modelos se procesan antes de publicar y se animan con *skinning* en GPU. Un modelo de 70 MB queda en 361 KB. |
| **Transiciones** | Intro por arcos, entrada en la caja a través de un túnel tipográfico y galería con ondulación al hacer scroll. |
| **Detalle** | Notas escritas a mano trazo a trazo, generadas como SVG al compilar. Versión en español y en inglés. |

## Capturas

<table>
  <tr>
    <td width="50%"><img src="docs/tunel.jpg" alt="Túnel tipográfico de entrada a los proyectos"></td>
    <td width="50%"><img src="docs/experiencia.jpg" alt="Sección de experiencia profesional"></td>
  </tr>
  <tr>
    <td><img src="docs/formacion.jpg" alt="Sección de formación y trayectoria"></td>
    <td><img src="docs/stack.jpg" alt="Sección de stack tecnológico"></td>
  </tr>
</table>

## Arquitectura

```mermaid
flowchart LR
  subgraph build["Al compilar"]
    models["Logo y modelos 3D"] --> pipeline["asset-pipeline"]
    content["Contenido ES / EN"] --> astro["Astro"]
  end

  subgraph browser["En el navegador"]
    main["Hilo principal<br>scroll e interfaz"] -- "puntero, scroll, tamaño" --> worker["Web Worker<br>escena Three.js"]
    worker --> wasm["Rust / WASM<br>fluido y SDF"]
    worker --> gpu["GPU<br>simulación y dibujo"]
    wasm --> gpu
  end

  pipeline -- "datos comprimidos" --> worker
  astro -- "HTML estático" --> main
```

## Rendimiento y calidad

Cada funcionalidad se mide antes de darse por terminada. Cifras tomadas en Chrome
sobre un Apple M4 Pro; el histórico completo está en
[PERFORMANCE.md](portfolio/PERFORMANCE.md).

| Métrica | Resultado | Presupuesto |
|---|---|---|
| Lighthouse: accesibilidad, buenas prácticas y SEO | **100** en escritorio y móvil | 100 |
| Fotogramas por segundo | **120** en la página, **60** en la escena 3D (limitada a propósito) | ≥ 60 |
| Paso del fluido en Rust | **≤ 1,03 ms** | ≤ 2 ms |
| JavaScript inicial (gzip) | **297 KB** | ≤ 300 KB |
| CSS (gzip) | **8 KB** | ≤ 35 KB |

- **Accesibilidad:** contraste AA, enlace para saltar al contenido y respeto a `prefers-reduced-motion`.
- **SEO y buscadores con IA:** `hreflang`, Open Graph, datos estructurados JSON-LD, `sitemap.xml` y `llms.txt`.
- **Seguridad:** política de contenido (CSP), HSTS y cabeceras de aislamiento definidas en `netlify.toml`.

## Desarrollo

Requiere Node.js 22.23 o superior.

```sh
cd portfolio
npm install
npm run dev
```

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compila la web en `portfolio/dist` |
| `npm run preview` | Sirve la versión compilada (`/?perf` muestra las métricas) |
| `npm run wasm` | Recompila el módulo de Rust (requiere Rust y `wasm-pack`) |
| `npm run test:rust` | Tests del fluido y del SDF |

El WebAssembly compilado está en el repositorio, así que Rust solo hace falta para modificarlo.

## Estructura

```text
.
├── portfolio/            La web (Astro)
│   ├── src/components/   Secciones
│   ├── src/scripts/      Escena 3D, intro, galería y transiciones
│   ├── src/data/         Contenido en español e inglés
│   └── rust/fluid/       Fluido y SDF en Rust
├── asset-pipeline/       Convierte el logo y los modelos en datos para la web
├── sonidos/              Pruebas de sonido (aparcadas)
└── docs/                 Imágenes de este README
```

Las decisiones de cada sección están explicadas en el [README de la web](portfolio/README.md).

## Créditos

Modelos 3D, con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) y adaptados a partículas:

- [LeBron James](https://sketchfab.com/3d-models/lebron-james-e3f881b452d544a49cba97bffee3f54d), de MadCatD
- [Animated Dog, Shiba Inu](https://sketchfab.com/3d-models/animated-dog-shiba-inu-9abfce885a834399b2c3ccaed51cd474), de quander
- [Stylized Keyboard](https://sketchfab.com/3d-models/stylized-keyboard-a9715f28ca0a411bb44747a89ca0ef42), de Begle
- [Salsa Dancing](https://sketchfab.com/3d-models/salsa-dancing-f693945214b14df7bf442da1229a6a60), de Rio.Jah

Los archivos originales no se incluyen en el repositorio. Tipografías: Geist y
EMS Tech (versión de un solo trazo de Architects Daughter), ambas con licencia SIL OFL.

---

<div align="center">

© 2026 Carlos Rábago

</div>
