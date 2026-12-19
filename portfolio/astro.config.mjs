// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  // Dominio público: URLs absolutas para canonical, hreflang, Open Graph y sitemap.
  site: 'https://carlos-rabago-portfolio.netlify.app',
  i18n: {
    locales: ['es', 'en'],
    defaultLocale: 'es',
    routing: { prefixDefaultLocale: false },
  },
  vite: {
    // El worker del hero importa el módulo WASM con import.meta.url. La carretera
    // lo usa desde la página: con el mismo patrón de nombre se descarga una vez.
    worker: { format: 'es', rollupOptions: { output: { assetFileNames: '_astro/[name].[hash][extname]' } } },
    build: {
      // Rendimiento: las fuentes nunca se incrustan en base64 dentro del CSS
      // (bloquearía el render); se descargan solo las que use la página.
      assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
    },
  },
});
