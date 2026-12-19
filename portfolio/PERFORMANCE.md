# Rendimiento

Regla del proyecto: **cada feature nueva se entrega con su comprobación de
rendimiento**, y ninguna optimización quita funcionalidad (se ahorra trabajo
cuando el resultado no se ve: pausar, saltar, cachear, adaptar calidad).

## Presupuestos

| Qué | Presupuesto |
|---|---|
| JS inicial (gzip, hilo principal + worker del hero) | ≤ 300 KB |
| CSS (gzip) | ≤ 35 KB |
| Imágenes de proyectos (cada una) | ≤ 120 KB, WebP/AVIF |
| Lighthouse escritorio: rendimiento | ≥ 85 (WebGL pesado) |
| FPS por fase (hero, intro, túnel, proyectos) | ≥ 60 en escritorio; sin caídas al hacer scroll |
| Paso del fluido en Rust (etiqueta del hero) | ≤ 2 ms |
| Bake del SDF (una vez, durante el preloader) | ≤ 120 ms |

## Comprobación (en cada feature)

1. **Tamaños**: `npm run build` y
   `for f in dist/_astro/*.{js,css}; do echo "$(gzip -9 -c $f | wc -c) $f"; done | sort -rn`.
2. **Fases**: `npm run preview` y abrir `/?perf`. El overlay muestra FPS del hilo
   principal y del worker del hero, ms del fluido, redibujados/s de los proyectos, FPS
   de la intro y tareas largas. Recorrer preloader → intro → hero → entrada en la
   caja → túnel → llegada del título → proyectos quietos y con scroll.
3. **Lighthouse** (escritorio y móvil) y consola sin errores ni avisos.

## Medición (2026-12-17, Chrome, Apple M4 Pro, 1440×900 @2x)

| Recurso | Antes | Ahora |
|---|---|---|
| JS inicial (gzip): worker del hero + three + scripts | ~295 KB | ~290 KB ✔ |
| CSS (gzip) | 32 KB (fuentes en base64) | **4,5 KB** ✔ |
| Imágenes de proyectos | 3,7 MB (PNG) | **0,56 MB** (WebP) ✔ |
| Datos del logo descargados | 152 KB | **21 KB** (gzip + DecompressionStream) ✔ |

| Fase | Antes | Ahora |
|---|---|---|
| Todas (intro, hero, entrada, túnel, galería) | 120 FPS | 120 FPS ✔ |
| Túnel: simulación de partículas + fluido | 150 000 partículas + ~1,1 ms de fluido por fotograma | en pausa (0 ms) |
| Final del túnel, sin cambios | redibujo continuo | un fotograma |
| Galería quieta | 120 redibujados/s | ~28/s (30 FPS solo para la ondulación lenta) |
| SDF (hero e intro) | 7 lecturas por partícula | 4 (tetraedro) |
| Intro al terminar | contexto WebGL vivo | GPU liberada (`forceContextLoss`) |
| Lighthouse escritorio | — | Mejores prácticas 100 · Accesibilidad 96 · SEO 91 |

## Hecho (sin quitar ninguna funcionalidad)

- Capturas de proyectos PNG → WebP (calidad 82, misma resolución).
- Fuentes: nunca incrustadas en base64 en el CSS (`assetsInlineLimit`); Geist Mono
  solo latin + latin-ext.
- `logo.gzbin` comprimido con descompresión nativa; `logo.bin` queda de respaldo.
- Hero: partículas y fluido en pausa mientras son invisibles (túnel); un solo
  fotograma cuando el final del túnel está quieto.
- Galería: redibujo solo cuando algo cambia; 30 FPS para la ondulación en reposo.
- Gradiente del SDF con 4 muestras en hero e intro.
- Intro: libera texturas, geometrías y contexto WebGL al terminar.
- Overlay `?perf` para las comprobaciones.

## Calidad: accesibilidad, buenas prácticas, SEO y GEO (2026-12-18)

Lighthouse **100 / 100 / 100 / 100** (Accesibilidad, Mejores prácticas, SEO,
Agentic Browsing) en escritorio y móvil, ES y EN. Mantenerlo en cada feature.

- Contraste AA: `--muted` #63625c (5,4:1 sobre el papel, 4,8:1 sobre las etiquetas)
  y `--chip-hover` al 8 % para no bajar de 4,5:1.
- `<main id="main">` con enlace "Saltar al contenido" visible al usar el teclado.
- Pantallas bajas (≤ 760 px de alto): menú lateral compacto para no solapar el nombre.
- Dominio en `astro.config.mjs` (`site`): canonical, `hreflang` absolutos con
  `x-default`, Open Graph (`og-image.jpg` 1200×630 del propio hero), Twitter.
- `src/seo.ts`: JSON-LD (Person + WebSite + ProfilePage) generado del contenido.
- Endpoints: `/robots.txt`, `/sitemap.xml` (con alternativas por idioma) y
  `/llms.txt` (resumen en Markdown para asistentes de IA, GEO).
- `netlify.toml`: caché inmutable para `_astro/`, cabeceras de seguridad (CSP con
  `wasm-unsafe-eval` para el módulo Rust, HSTS, COOP, etc.). Comprobar la CSP tras
  el primer despliegue (consola sin errores).

## Comprobaciones por feature

| Fecha | Feature | Resultado |
|---|---|---|
| 2026-12-18 | Barrido de la línea hacia Experiencia | 120 FPS durante el giro, 0 tareas largas, Lighthouse 100×4, +0,4 KB de CSS |
| 2026-12-18 | Barrido v2: giro sobre el centro, recortando la galería real | 120 FPS durante el giro, 0 tareas largas, Lighthouse 100×4 |
| 2026-12-18 | Barrido de la línea retirado (no convenció) | vuelve al flujo normal galería → experiencia |
| 2026-12-18 | Rediseño de Experiencia (riel con regla de años, puesto activo) | 120 FPS con scroll, 0 tareas largas, Lighthouse 100×4 en escritorio y móvil |
| 2026-12-18 | Rediseño de Formación (cota técnica entre titulaciones, escala de idiomas) | 120 FPS con scroll, 0 tareas largas, Lighthouse 100×4 en escritorio y móvil |
| 2026-12-18 | Acento petróleo #00727a (5:1) y cuadraditos del loader en el acento | 120 FPS, 0 tareas largas, Lighthouse 100×4 en escritorio y móvil |
| 2026-12-18 | Favicon en petróleo; sin punto tras el nombre; celda del loader como marcador de sección | Lighthouse 100×4 (móvil); solo CSS, sin coste |
| 2026-12-18 | Máscara de revelación con aire (nombre sin recortes) | solo CSS, sin coste |
| 2026-12-18 | Calentamiento del Mac: GPU del hero medida por pase (?perf: gpuSimMs, gpuSceneMs). Papel en CSS (canvas transparente), tope de 60 FPS, MSAA solo con DPR < 1,5 (hero y galería) | Retina: de ~5 ms × 120 fps (≈ 60 % de GPU continua) a ~2,5 ms × 60 fps (≈ 15 %), unas 4 veces menos |
| 2026-12-18 | Formas del hero (7 formas + logo, cambio cada ~2 s): cocinadas en Rust en un worker aparte | ~40–50 ms por forma fuera de la escena, 0 tareas largas, hero a 60 FPS, Lighthouse 100×4 |
| 2026-12-18 | Experiencia: transiciones suaves (contador por dígitos, recomposición mono, indicador que se desliza con transform) | 120 FPS con scroll, 0 tareas largas, Lighthouse 100×4 |
| 2026-12-18 | Formación: entrada coreografiada (contador de la cota, años dígito a dígito, textos, escala de idiomas); roll/scramble pasan a scripts/text-motion.ts | 120 FPS, 0 tareas largas, Lighthouse 100×4 |
| 2026-12-18 | Stack: matriz de celdas con encendido Bayer (CSS) y métricas Rust/WASM en vivo (refresco 1,5 s solo a la vista) | 120 FPS, 0 tareas largas, Lighthouse 100×4 escritorio y móvil |
| 2026-12-18 | Contacto: correo con copiar, hora de Madrid en vivo (1 s, solo a la vista), canales como índice, pie con matriz del loader ligada al scroll (rAF, solo cerca del final) | 120 FPS, 0 tareas largas, Lighthouse 100×4 escritorio y móvil |
| 2026-12-18 | Notas a mano (Note.astro): fuente Architects Daughter solo latin (16 KB woff2), escritura con clip-path por letra + flecha SVG con stroke-dashoffset; solo CSS tras un IntersectionObserver | 120 FPS, 0 tareas largas, Lighthouse 100×4 escritorio y móvil |
| 2026-12-18 | Notas a mano v2: trazo a trazo con EMS Tech (fuente de un solo trazo, OFL) maquetada en el build a paths SVG; sin fuente web (-16 KB woff2); ~30–45 paths por nota, solo transiciones CSS | 120 FPS, 0 tareas largas, Lighthouse 100×4 escritorio y móvil |
| 2026-12-18 | Luz interior de las partículas en petróleo (#9fc4c6 / #1f8f96) y notas a mano algo más pequeñas (26→21 px) | Solo color y tamaño; 120 FPS, 0 tareas largas, Lighthouse 100×4 |
| 2026-12-18 | Figuras animadas (perro, teclado, salsa) en lugar de las 7 formas dibujadas; datos horneados fuera del navegador, skinning en GPU | 120 FPS (hero a 60), 0 tareas largas, sim 0,6–1,4 ms de GPU, JS inicial 296 KB, +810 KB de datos (diferidos, no se piden con movimiento reducido), Lighthouse 100×4 escritorio y móvil |
| 2026-12-18 | Figura del mate (GLB de 70 MB con morph targets → 56 huesos virtuales, 361 KB) | 120 FPS (hero a 60), 0 tareas largas, sim 0,5–1,0 ms de GPU, JS inicial 296 KB (sin cambios), datos diferidos 1,2 MB en total, Lighthouse 100×4 móvil |
| 2026-12-18 | Mate: el balón vuelve a pasar por el aro (cámara lenta) y las partículas viajan con su punto (`carry`, solo esta figura; una lectura de textura más) | 120 FPS (hero a 60), 0 tareas largas, sim 0,6–1,0 ms de GPU, sin cambio de peso |
| 2026-12-18 | Efecto del cursor rehecho (trazo continuo en el fluido, polvo por partícula, vuelta lenta, niebla en vez de tinte); solver de Jacobi de 24 a 8 iteraciones | 120 FPS (hero a 60) moviendo el cursor sin parar, 0 tareas largas, fluido 0,3–1,0 ms, sim 0,6–1,1 ms de GPU, JS inicial 296,7 KB (+0,7), wasm +1,8 KB; móvil a 60 FPS; Lighthouse 100×4 móvil |
| 2026-12-18 | Cursor con la fuerza de igloo (fluido ×2,4 la velocidad del cursor, atracción invertida donde es fuerte, todas las partículas responden) y nueva figura de salsa (Rio.Jah, desde el segundo 4) | 120 FPS (hero a 60) con el cursor sin parar, 0 tareas largas, fluido ≤ 1,03 ms, sim 0,8–1,5 ms de GPU, JS inicial 296,8 KB (+0,1), salsa 344 KB gzip (antes 319, diferida); móvil a 60 FPS sin desbordamiento; Lighthouse 100×4 móvil |
| 2026-12-18 | Primer despliegue en Netlify: CSP comprobada en un borrador; quitado `interest-cohort` de Permissions-Policy (daba error de consola) | Consola sin errores, Lighthouse 100×4 escritorio y móvil en la web publicada |
| 2026-12-18 | Final de la intro: la web entra al pasar el último arco (antes ~2 s de pantalla lisa) y la intro sigue dibujando durante el fundido | Intro 6,5 → 4,4 s; 120 FPS durante el fundido (peor fotograma 9 ms), 0 tareas largas, escritorio y vista móvil |
| 2026-12-19 | Trabajos Seleccionados en 3D (hélice de tarjetas de cristal en dos pasadas y columna de 26 000 partículas, monocromo sobre el papel) en lugar de la galería; la salida con encogida se descartó | 120 FPS en túnel, llegada y recorrido (peor fotograma 17 ms), 0 tareas largas tras dibujar el primer fotograma por adelantado (sin eso: una de 67 ms al llegar); GPU a 2160×1222: 2,0 ms de mediana (p95 3,3), 30 redibujados/s en reposo y 0 fuera de vista; JS inicial 293,8 KB (-3,0), escena 8,9 KB en diferido, CSS 8,4 KB; táctil, sin WebGL y movimiento reducido comprobados; Lighthouse 100×4 escritorio y móvil |
| 2026-12-19 | Entrada de Trabajos Seleccionados en tres tiempos (título, columna, tarjetas) dentro del tramo final del túnel, sin alargar el recorrido; la escena no se dibuja mientras solo se ve el título | 120 FPS en todo el recorrido con la rueda (peor fotograma 10,4 ms), 0 tareas largas; JS inicial 293,8 KB, escena 9,5 KB en diferido, CSS 8,4 KB; táctil emulado, teclado, sin WebGL y movimiento reducido comprobados; Lighthouse 100×4 escritorio y móvil |
| 2026-12-19 | Salida de Trabajos Seleccionados: la columna de partículas se convierte en la regla de años de Experiencia, sin alargar el scroll; sin tarjetas a la vista se omite la pasada del cristal | 120 FPS al entrar y salir con la rueda (peor fotograma 9,4 ms), 0 tareas largas; 0 dibujos por segundo en reposo pasada la transición; JS inicial 293,8 KB, escena 10,6 KB en diferido, CSS 8,5 KB; táctil emulado, recarga a mitad de página y movimiento reducido comprobados |
| 2026-12-19 | De Experiencia a Formación: la regla se deshace en partículas, carretera en perspectiva y cota (WebGL2 sin librería, 18 000 puntos; lienzo y bucle solo durante el tramo) | 120 FPS al recorrerlo y volver con la rueda (peor fotograma 9,4 ms), 0 tareas largas; JS inicial 294,2 KB, carretera 4,1 KB en diferido, CSS 8,6 KB; táctil emulado, enlaces del menú, recarga a mitad y movimiento reducido comprobados |
| 2026-12-19 | Carretera: el título de Formación como meta y el cursor como en la portada (mismo fluido Rust/WASM, desvío y velocidad por transform feedback; 32 000 puntos, 16 000 en móvil). La página y el worker comparten un solo archivo WASM | 120 FPS removiendo y avanzando a la vez (peor fotograma 9,4 ms), 0 tareas largas; JS inicial 294,3 KB, carretera 7,6 KB en diferido (el WASM, 25 KB, ya lo descarga la portada), CSS 8,7 KB; menú, recarga a mitad, móvil emulado y movimiento reducido comprobados; Lighthouse 100×4 escritorio y móvil |
