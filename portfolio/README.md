# Portfolio — Carlos Rábago

Astro + Three.js, con una simulación de fluido en Rust compilada a WebAssembly.

```sh
npm run dev        # http://localhost:4321  (ES en /, EN en /en/)
npm run build
```

## Hero

Reproduce el sistema de partículas "volume particles" de igloo.inc con el logo CR
(notas en `../ingenieria-inversa/igloo/notas/informe.md`):

- `src/scripts/hero.ts` arranca la escena en un Web Worker con OffscreenCanvas
  (o en el hilo principal si el navegador no lo soporta) y gestiona el preloader.
- `src/scripts/stage/stage.ts` — 150 000 partículas (70 000 en móvil) simuladas
  en la GPU (posición y velocidad en texturas float, MRT) dentro de la caja. Caen
  hacia la superficie del SDF del logo, las empuja el fluido de Rust en espacio de
  pantalla y se dibujan como esferas iluminadas en plata.
- `src/scripts/stage/shaders.ts` — todos los shaders.

### Efecto del cursor

- El cursor pinta un trazo continuo en el fluido (`Fluid::stroke`, desde la
  posición anterior), que fija su velocidad: no depende de los FPS y es redondo
  en cualquier proporción de pantalla. El fluido usa pocas iteraciones de presión
  (8) para que las partículas se abran en nube, y se apaga despacio
  (`FLUID_DAMPING`).
- Cada partícula responde distinto (unas apenas se mueven, otras salen lejos) y
  lo revuelto se arremolina: la forma se deshace en polvo.
- Fuerza como en igloo: el fluido va unas 2,4 veces más rápido que el cursor y,
  donde es fuerte, la atracción hacia la forma se invierte (`invFluidStrength`
  hasta -0,6): el trazo abre un canal que atraviesa la forma entera.
- `vel.w` guarda lo revuelta que está (0..1): sube al instante y se apaga en algo
  más de un segundo. Mientras tanto planea, se ve como niebla clara (mismo color)
  y vuelve a su sitio poco a poco.

## Entrada en la caja

El hero está fijado dentro de un bloque de 440vh (`[data-hero-pin]`). El avance del
scroll se envía a la escena: la cámara entra en la caja, el logo se deshace en
polvo y se recorre un túnel de marcos con palabras en techo, suelo y paredes
(`src/scripts/stage/tunnel.ts`; idea estudiada en santalarch.com). Al fondo del
túnel aparece la cabecera de "Trabajos Seleccionados" (`SectionHead.astro`, copia
decorativa dentro del hero) y crece hasta su sitio. Los proyectos se solapan con
la última pantalla del bloque fijado (`margin-top: -100vh`), así que su cabecera
real coincide al píxel con la que llega y el escenario 3D sube por debajo. Tramos en
`stage.ts` (cámara) y `hero.ts` (`ARRIVE_START`/`ARRIVE_END`). Las palabras están
en `src/i18n.ts` (`tunnelFloor`, `tunnelSide`).

## Figuras del hero

El logo se alterna con cuatro modelos 3D animados hechos de partículas: un mate
de baloncesto, un perro que da la pata, un mini teclado que se pulsa solo y un
bailarín de salsa (desde el segundo 4 del clip: opción `start` del pipeline).

`../asset-pipeline/generate-figures.mjs` los convierte en el ordenador (los GLB,
en `../modelos`, no se publican): 16 384 puntos de la superficie con su tono
(textura y sombra de contacto) y las matrices de sus huesos a 20 fps, en
`public/figures/<nombre>.{json,gzbin}` (~1,2 MB con gzip las cuatro). Encuadre,
giro, clip y segundos en pantalla están en `FIGURES`; `preview-baked.mjs`
dibuja los datos sin abrir el navegador.

El mate (`basket.glb`, 70 MB) tiene su propio montaje en `scene-basket.mjs`: su
animación viene guardada vértice a vértice (299 morph targets), que
`fit-bones.mjs` convierte en 56 huesos virtuales (error medio 0,1 % de la altura
del jugador, 361 KB); se quita la corona, la pausa en el aire se acorta, la vista
sigue al jugador y el aro está aplastado en el suelo hasta que salta hacia él.
El balón hace su recorrido original hasta pasar por el aro y solo después cae
junto al jugador. En esta figura las partículas, además de acercarse a su punto,
viajan lo mismo que él en cada fotograma (`carry` en su `.json`); sin eso, los
movimientos rápidos se estiran y el balón parece saltar.
Los tiempos, giros y repartos son las constantes del principio del archivo.

```sh
cd ../asset-pipeline && node generate-figures.mjs
```

En el navegador, `stage/figures.ts` las descarga de una en una después de la
entrada, interpola las matrices en cada fotograma y un pase de GPU coloca los
puntos (skinning); la simulación hace que las partículas los sigan, así que el
cursor las sigue apartando. En cada cambio se sueltan de una forma y gotean
hacia la siguiente. Tiempos en `stage.ts` (`MORPH_SECONDS`, `MORPH_SWITCH`,
`LOGO_HOLD_SECONDS`). Con movimiento reducido no se descargan y el logo queda
quieto. El logo sigue siendo un campo de distancias cocinado en Rust.

Autores (citados en el pie de la web): "LeBron James" de
[MadCatD](https://sketchfab.com/MadCatD), "Animated Dog, Shiba Inu" de
[quander](https://sketchfab.com/quander) y "Stylized Keyboard" de
[Begle](https://sketchfab.com/begle) y "Salsa Dancing" de
[Rio.Jah](https://sketchfab.com/Rio.Jah), los cuatro CC BY 4.0. Algunos GLB de
Sketchfab traen materiales specular-glossiness: `readDocument` (figures-lib.mjs)
los pasa a metallic-roughness al leerlos. Las formas anteriores, dibujadas por código,
están archivadas en `../asset-pipeline/archivo/formas-procedurales/`.

Rendimiento: el papel milimetrado lo pinta el CSS (canvas transparente), el
hero va a 60 FPS como máximo y el MSAA solo se usa con densidad < 1,5. Con
`?perf` el panel muestra el tiempo de GPU por pase.

## Experiencia

`src/components/Experience.astro` + `src/scripts/experience.ts`: riel fijo con una
regla de años (cada puesto es un segmento clicable; en móvil, barra horizontal
fija arriba) y la lista de puestos con sus logros. El puesto que cruza la mitad de
la pantalla se resalta en la lista y en la regla, con transiciones suaves: los
años giran como un contador (solo los dígitos que cambian, en el sentido del
scroll), empresa y duración se recomponen letra a letra, un indicador único se
desliza y se estira por la regla (transform) y se encienden los años del periodo.

## Formación

`src/components/Education.astro` + `src/scripts/education.ts`: titulaciones en orden
cronológico unidas por una cota técnica (los años entre una y otra) que se dibuja
al entrar en pantalla; en móvil la cota es vertical (subgrid, mide de un año al
otro). Idiomas como escala A1–C2.
Al entrar en pantalla: la medida de la cota cuenta de 00 a los años mientras se
dibuja, cada año sube dígito a dígito cuando la cota llega a él, luego su texto,
y la escala de idiomas se llena casilla a casilla. El contador y la recomposición
de textos son compartidos (`src/scripts/text-motion.ts`).

En desarrollo, `?accent=naranja` (o `?accent=<hex sin #>`) prueba otro color de
acento; no llega al build.

## Intro

`src/scripts/intro/` — en cada carga (o una vez por sesión con `ONCE_PER_SESSION`
en `Intro.astro`), en cuanto el preloader termina de
cargar el hero (y antes de revelarlo): 200 000 partículas (80 000 en móvil) con el mismo sistema que el logo se condensan en
tres arcos rotos (SDF analítico en `shaders.ts`) y la cámara los atraviesa
(idea estudiada en la escena de portales de igloo.inc). Se salta con el botón o
con Esc, y nunca aparece con movimiento reducido.
La web empieza a fundirse cuando el último arco está pasando (`EXIT_Z`, en
`intro.ts`) y la intro sigue dibujando durante el fundido: subir `EXIT_Z` hace
que la web entre antes, bajarlo que entre después.

## De Experiencia a Formación

`src/components/Road.astro` + `src/scripts/road/` — un viaje ligado al scroll,
en 220svh sin contenido entre las dos secciones. La regla de años se deshace en
partículas (se desenrolla de arriba abajo), la página se funde a papel y las
partículas forman una carretera en perspectiva: línea discontinua, bordes, hitos,
grano del asfalto y polvo. La cámara baja hasta la calzada, se inclina en dos
curvas y despega. La meta es el título «Formación y Trayectoria»: nace en el
horizonte y crece hasta quedar de cabecera (es una copia decorativa; la real toma
el relevo al llegar), mientras las partículas trazan la cota, que arranca el
contador, los años y la nota.

El cursor remueve las partículas con el mismo fluido (Rust/WASM) y las mismas
fuerzas que las figuras de la portada: cada una guarda su desvío y su velocidad
en la GPU (*transform feedback*). WebGL2 sin librería, 32 000 puntos (16 000 en
móvil), cargado en diferido. Sin JS, sin WebGL o con movimiento reducido el tramo
no existe, y el título y la cota se ven como siempre.

## Trabajos seleccionados

`src/components/Work.astro` + `src/scripts/work/` — los proyectos son tarjetas de
cristal en hélice alrededor de una columna de partículas (idea estudiada en
activetheory.net/work), en un escenario fijo mientras se recorren. Va en
monocromo sobre el papel claro de la web: tinta, grises y petróleo.

- La entrada va en tres tiempos, ligada al scroll, en los últimos 80svh del
  túnel: con el título quieto se forma la columna (las partículas suben en
  remolino), después las tarjetas llegan de una en una mientras el título se
  aparta, y al final aparecen los controles. Al soltar a medias se completa o se
  deshace, hacia donde iba el gesto. El enlace del menú lleva a la entrada ya
  completa.
- La salida convierte la columna en la regla de años de Experiencia, durante la
  pantalla de scroll que ya separaba las dos secciones: las tarjetas se van hacia
  arriba, las partículas forman un hilo (las de abajo primero) y el hilo se posa
  en la regla, que aparece al recibirlo (`--landed`). Mientras tanto el lienzo
  queda fijo sobre la página y no recibe el ratón. En móvil el hilo se tumba,
  como la regla. Se deshace al subir.
- El scroll hace girar la hélice (45svh por proyecto) y al soltarlo se acomoda en
  el siguiente, hacia donde iba el gesto. La hélice da la vuelta: siempre hay
  tarjetas a los dos lados.
- Cada tarjeta es una losa con bisel y sombra, con el título grande. Sin
  capturas. Al girar, el título sufre una interferencia.
- El cristal va en dos pasadas: primero se pinta a media resolución, con
  mipmaps, lo que queda detrás (la cuadrícula del papel, la columna y las
  tarjetas lejanas); cada tarjeta lo muestrea con refracción, relieve de vidrio
  martillado, borde de lente, algo de desenfoque y una separación de color
  mínima. No hay imágenes de entorno ni texturas descargadas.
- La columna son tres hebras trenzadas de las mismas esferas que el hero, con
  polvo suelto alrededor (26 000; 12 000 en móvil).
- El cursor inclina la cámara, aparta las partículas y hace una onda en la
  tarjeta, donde aparece "Ver web". Clic en la de delante abre la web; en otra,
  la trae delante.
- Controles: anterior/siguiente (y flechas del teclado), filtro por categoría y
  nombre, tecnologías y enlace del proyecto de delante.
- La lista de proyectos está en el DOM: es lo que leen buscadores y lectores de
  pantalla, el tabulador trae cada tarjeta delante, y es lo que se ve como
  rejilla sin WebGL o con movimiento reducido (no se descarga la escena).
- `work.ts` se importa cuando el hero ya está listo y dibuja un primer fotograma
  fuera de pantalla, para que la GPU no dé un tirón al llegar. 60 FPS como máximo
  (30 en reposo) y densidad tope 1,5; después, fuera de pantalla no dibuja.

## Rust / WASM

`rust/fluid` tiene dos piezas: el fluido (stable fluids de Jos Stam con solver
Jacobi vectorizado) y el bake del campo de distancias 3D del logo (transformada
de distancia euclídea exacta de Felzenszwalb y Huttenlocher, `src/volume.rs`).
Se compila a `src/wasm/fluid/`. El resultado está versionado, así que el build
de la web no necesita Rust.

```sh
npm run test:rust
npm run wasm       # necesita rustup en el PATH: /opt/homebrew/opt/rustup/bin
```

## Datos del logo

`public/logo/logo.{json,bin}` (150 KB) salen del modelo 3D (GLB, 84 MB) con
`../asset-pipeline/generate-logo.mjs`: voxeliza el modelo en columnas (profundidad
delantera y trasera) y saca el color de su textura.

```sh
cd ../asset-pipeline && node generate-logo.mjs ~/Downloads/logo.glb ../portfolio/public/logo
```

El script del retrato (`generate-hero.mjs`) sigue en el pipeline; sus texturas
están en `../asset-pipeline/salida/hero/`.

Los textos vienen de `src/data/{es,en}/*.json` (copiados de portfolio-2026).

## Stack

Matriz de celdas numeradas (01–28) por categoría, el lenguaje de las casillas del
loader: las herramientas principales llevan la celda de acento. Al entrar en
pantalla las celdas se encienden en petróleo con el mismo tramado Bayer 4×4 que
el loader y se apagan a su estado (solo CSS). La fila Rust · WASM enseña métricas
reales de esta misma web (fluido ms/paso, SDF del logo, formas en bucle,
partículas), que manda la escena del hero; se refrescan con el contador de
`text-motion.ts` cada 1,5 s solo mientras la tarjeta está a la vista.

## Contacto

El cierre de la web (`Contact.astro` + `scripts/contact.ts`): estado "disponible"
con su casilla latiendo y la hora de Madrid en vivo (con el contador de
`text-motion.ts`; el desfase UTC+1/UTC+2 se lee del huso, y solo corre a la
vista). El correo en grande entra letra a letra, se subraya en petróleo al pasar
y tiene botón de copiar (anunciado a lectores de pantalla); si no cabe, se parte
por la @. Los canales son un índice con barrido de fondo y la casilla de acento.
El pie lleva la matriz 4×4 del loader, que se llena con el mismo orden Bayer
según se baja hasta el final: la web empieza y acaba con las mismas casillas.

## Notas a mano

Comentarios al margen con humor (`Note.astro` + `scripts/notes.ts`), en petróleo
y en mayúsculas de boli. La letra es EMS Tech (SIL OFL, versión de un solo trazo
de Architects Daughter; licencia en `src/assets/fonts/ems-tech/OFL.txt`):
`src/lib/handwriting.ts` maqueta el texto en el build y lo convierte en trazos
SVG con su momento y duración (velocidad de boli), así que cada nota se dibuja
trazo a trazo como si se escribiera, y después su flecha, que sale de debajo del
texto (`arrow={{ from, to: [dx, dy] }}`; la punta se calcula con la tangente).
La de la referencia (jorgerieraflores.com) es "Casual Human" de tomatstudio,
comercial y sin tildes ni ñ, por eso no se usa. Textos en `src/i18n.ts`
(`notes`, ES/EN, `\n` = salto de línea). Ocultas por debajo de 900 px; sin JS o
con movimiento reducido se ven ya escritas; los lectores de pantalla leen la
frase entera.
