// SEO y GEO: datos estructurados (schema.org) y textos para buscadores y
// asistentes de IA, generados a partir del mismo contenido que la página.
import { getContent, locales, type Locale } from './i18n';

export const paths: Record<Locale, string> = { es: '/', en: '/en/' };
export const ogLocale: Record<Locale, string> = { es: 'es_ES', en: 'en_US' };

const FULL_NAME = 'Carlos Miguel Rábago Torcates';

export function absolute(site: URL | undefined, path: string) {
  return site ? new URL(path, site).href : path;
}

/** Person + WebSite + ProfilePage en un solo @graph. */
export function structuredData(locale: Locale, site: URL | undefined) {
  const { site: meta, hero, contact, experience, education, stack } = getContent(locale);
  const url = absolute(site, paths[locale]);
  const home = absolute(site, '/');
  const personId = `${home}#person`;
  const linkedin = contact.social.find((s: { url: string }) => s.url.includes('linkedin'))?.url;
  const current = experience.items[0];
  const skills = stack.categories.flatMap((c: { skills: { name: string }[] }) => c.skills.map((s) => s.name));

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Person',
        '@id': personId,
        name: meta.brand.replace(/\b(\p{L})(\p{L}*)/gu, (_: string, a: string, b: string) => a + b.toLowerCase()),
        alternateName: FULL_NAME,
        jobTitle: hero.subtitle,
        description: hero.description,
        url: home,
        image: absolute(site, '/og-image.jpg'),
        email: `mailto:${contact.email}`,
        address: { '@type': 'PostalAddress', addressLocality: 'Madrid', addressCountry: 'ES' },
        sameAs: linkedin ? [linkedin] : [],
        worksFor: current ? { '@type': 'Organization', name: 'Doers DF', url: 'https://doersdf.com/' } : undefined,
        alumniOf: education.items.map((e: { school: string }) => ({ '@type': 'EducationalOrganization', name: e.school })),
        knowsAbout: [...new Set([...skills, 'Three.js', 'WebGL', 'Rust', 'WebAssembly', 'Astro'])],
        knowsLanguage: education.languages.items.map((l: string) => l.split(' — ')[0]),
      },
      {
        '@type': 'WebSite',
        '@id': `${home}#website`,
        url: home,
        name: meta.brand,
        inLanguage: locales.map((l) => (l === 'es' ? 'es-ES' : 'en-US')),
        publisher: { '@id': personId },
      },
      {
        '@type': 'ProfilePage',
        '@id': `${url}#profile`,
        url,
        inLanguage: locale === 'es' ? 'es-ES' : 'en-US',
        isPartOf: { '@id': `${home}#website` },
        mainEntity: { '@id': personId },
      },
    ],
  };
}

/** /llms.txt: resumen en Markdown para asistentes de IA (https://llmstxt.org). */
export function llmsText(site: URL | undefined) {
  const es = getContent('es');
  const en = getContent('en');
  const linkedin = en.contact.social.find((s: { url: string }) => s.url.includes('linkedin'))?.url;
  const lines = [
    `# Carlos Rábago (${FULL_NAME})`,
    '',
    `> ${en.hero.subtitle} based in Madrid, Spain. ${en.hero.description}`,
    '',
    `Portfolio in Spanish (${absolute(site, '/')}) and English (${absolute(site, '/en/')}).`,
    `Availability: ${en.contact.availability}.`,
    '',
    '## Contact',
    '',
    `- Email: ${en.contact.email}`,
    linkedin ? `- LinkedIn: ${linkedin}` : '',
    `- CV (PDF, Spanish): ${absolute(site, en.contact.cv.url)}`,
    '',
    '## Experience',
    '',
    ...en.experience.items.map(
      (i: { title: string; company: string; period: string; description: string }) =>
        `- **${i.title}**, ${i.company} (${i.period}): ${i.description}`,
    ),
    '',
    '## Selected work',
    '',
    ...en.projects.items.map(
      (p: { title: string; url: string; year: string; category: string; description: string; tech: string[] }) =>
        `- [${p.title}](${p.url}) — ${p.category}, ${p.year}. ${p.description} (${p.tech.join(', ')})`,
    ),
    '',
    '## Education',
    '',
    ...en.education.items.map((e: { title: string; school: string; period: string }) => `- ${e.title}, ${e.school} (${e.period})`),
    `- Languages: ${en.education.languages.items.join(', ')}`,
    '',
    '## Skills',
    '',
    ...en.stack.categories.map(
      (c: { label: string; skills: { name: string }[] }) => `- ${c.label}: ${c.skills.map((s) => s.name).join(', ')}`,
    ),
    '',
    '## About this site',
    '',
    '- Built with Astro, Three.js and Rust compiled to WebAssembly (fluid simulation and the 3D distance field of the logo).',
    '',
    '## Resumen en español',
    '',
    `${es.hero.subtitle} en Madrid. ${es.hero.description}`,
    '',
  ];
  return lines.filter((l, i, all) => !(l === '' && all[i - 1] === '')).join('\n');
}
