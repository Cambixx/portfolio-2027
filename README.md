# Portfolio 2027 — Carlos Rábago

Portfolio hecho con Astro y Three.js, con una simulación de fluido en Rust
compilada a WebAssembly.

| Carpeta | Qué hay |
|---|---|
| `portfolio/` | La web. Detalles en su [README](portfolio/README.md) y medidas en [PERFORMANCE.md](portfolio/PERFORMANCE.md) |
| `asset-pipeline/` | Scripts que convierten el logo y los modelos 3D en los datos del hero |
| `sonidos/` | Pruebas de sonido, aparcadas |

## Arrancar

```sh
cd portfolio
npm install
npm run dev
```

El WebAssembly ya compilado está en el repositorio: Rust solo hace falta para
volver a compilarlo (`npm run wasm`).

## Netlify

Al conectar el repositorio, pon `portfolio` como *Base directory*.

## No incluido

Los modelos 3D originales (`modelos/`) solo hacen falta para regenerar las
figuras. Sus autores, todos con licencia CC BY 4.0, están citados en el
[README de la web](portfolio/README.md) y en el pie de la página.
