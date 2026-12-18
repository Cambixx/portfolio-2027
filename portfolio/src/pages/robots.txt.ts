import type { APIRoute } from 'astro';
import { absolute } from '../seo';

// Todo indexable, también para los rastreadores de IA.
export const GET: APIRoute = ({ site }) =>
  new Response(['User-agent: *', 'Allow: /', '', `Sitemap: ${absolute(site, '/sitemap.xml')}`, ''].join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
