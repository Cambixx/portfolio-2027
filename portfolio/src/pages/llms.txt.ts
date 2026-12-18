import type { APIRoute } from 'astro';
import { llmsText } from '../seo';

// Resumen para asistentes de IA (GEO), generado del mismo contenido que la web.
export const GET: APIRoute = ({ site }) =>
  new Response(llmsText(site), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
