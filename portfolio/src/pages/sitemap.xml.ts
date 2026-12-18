import type { APIRoute } from 'astro';
import { locales } from '../i18n';
import { absolute, paths } from '../seo';

// Una entrada por idioma, cada una con sus alternativas (hreflang) y x-default.
export const GET: APIRoute = ({ site }) => {
  const alternates = [
    ...locales.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${absolute(site, paths[l])}"/>`),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${absolute(site, paths.es)}"/>`,
  ].join('\n');
  const lastmod = new Date().toISOString().slice(0, 10);
  const urls = locales
    .map((l) => `  <url>\n    <loc>${absolute(site, paths[l])}</loc>\n    <lastmod>${lastmod}</lastmod>\n${alternates}\n  </url>`)
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
