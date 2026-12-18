// Letra a mano de un solo trazo para las notas (Note.astro). Se calcula en el
// build: cada letra de EMS Tech (OFL, versión "de plóter" de Architects
// Daughter) es un conjunto de trazos abiertos, así que se pueden dibujar como
// con un boli, trazo a trazo, animando stroke-dashoffset. Aquí se maqueta el
// texto, se pasan los trazos a píxeles y se calcula cuánto tarda cada uno a
// velocidad de mano.
import fontSource from '../assets/fonts/ems-tech/EMSTech.svg?raw';

type Glyph = { d: string; advance: number };
export type Stroke = { d: string; at: number; duration: number };
export type Lettering = { strokes: Stroke[]; width: number; height: number; duration: number };

const decode = (value: string) =>
  value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const font = (() => {
  const defaultAdvance = Number(fontSource.match(/<font\b[^>]*horiz-adv-x="([\d.]+)"/)?.[1] ?? 400);
  const capHeight = Number(fontSource.match(/cap-height="([\d.]+)"/)?.[1] ?? 500);
  const glyphs = new Map<string, Glyph>();
  for (const match of fontSource.matchAll(/<glyph\b([\s\S]*?)\/>/g)) {
    const attrs = match[1];
    const unicode = attrs.match(/unicode="([^"]*)"/);
    if (!unicode) continue;
    glyphs.set(decode(unicode[1]), {
      d: attrs.match(/\sd="([^"]*)"/)?.[1] ?? '',
      advance: Number(attrs.match(/horiz-adv-x="([\d.]+)"/)?.[1] ?? defaultAdvance),
    });
  }
  // La fuente no trae apóstrofo recto: se usa el tipográfico si existe.
  const curly = glyphs.get('\u2019');
  if (!glyphs.has("'") && curly) glyphs.set("'", curly);
  return { glyphs, capHeight, defaultAdvance };
})();

// Velocidad del boli (px/s) y pausas al levantarlo.
const PEN_SPEED = 900;
const MIN_STROKE = 0.03;
const LIFT = 0.012;
const WORD_GAP = 0.06;
const LINE_GAP = 0.1;

// Tildes de mayúsculas: trazos que empiezan por encima de esto (unidades de la
// fuente) se bajan ACCENT_DROP.
const ACCENT_FLOOR = 760;
const ACCENT_DROP = 150;

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Maqueta `text` (saltos con \n) a `size` px de cuerpo y devuelve los trazos ya
 * en píxeles, con su momento de inicio y duración.
 */
export function letter(text: string, size = 30, lineHeight = 1.15, tracking = 0.04): Lettering {
  const scale = size / 1000;
  const lineAdvance = font.capHeight * scale * 2 * lineHeight;
  const strokes: Stroke[] = [];
  let time = 0;
  let width = 0;
  const lines = text.split('\n');

  lines.forEach((line, row) => {
    const baseline = font.capHeight * scale * 1.35 + row * lineAdvance;
    let pen = 0;
    if (row > 0) time += LINE_GAP;
    for (const char of line) {
      const glyph = font.glyphs.get(char) ?? font.glyphs.get(char.toLowerCase());
      if (char === ' ' || !glyph) {
        pen += (glyph?.advance ?? font.defaultAdvance) * scale;
        time += WORD_GAP;
        continue;
      }
      // Cada "M" empieza un trazo nuevo: se levanta el boli.
      for (const part of glyph.d.split(/(?=M)/).filter((p) => p.trim())) {
        const numbers = (part.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
        const commands = part.match(/[MLC]/g) ?? [];
        // En esta fuente las tildes de las mayúsculas flotan muy altas y
        // chocan con la línea de arriba: se bajan hacia la letra.
        const ys = numbers.filter((_, i) => i % 2 === 1);
        const lift = char !== char.toLowerCase() && Math.min(...ys) > ACCENT_FLOOR ? ACCENT_DROP : 0;
        const points: [number, number][] = [];
        for (let i = 0; i < numbers.length; i += 2) {
          points.push([round(pen + numbers[i] * scale), round(baseline - (numbers[i + 1] - lift) * scale)]);
        }
        // Reconstruye el path con las mismas órdenes y los puntos transformados.
        let cursor = 0;
        let d = '';
        let length = 0;
        let last: [number, number] | null = null;
        for (const command of commands) {
          const count = command === 'C' ? 3 : 1;
          const segment = points.slice(cursor, cursor + count);
          cursor += count;
          d += `${command}${segment.map((p) => p.join(' ')).join(' ')}`;
          for (const point of segment) {
            if (last && command !== 'M') length += Math.hypot(point[0] - last[0], point[1] - last[1]);
            last = point;
          }
        }
        const duration = Math.max(MIN_STROKE, length / PEN_SPEED);
        strokes.push({ d, at: round(time), duration: round(duration) });
        time += duration + LIFT;
      }
      pen += (glyph.advance + 1000 * tracking) * scale;
    }
    width = Math.max(width, pen);
  });

  const height = font.capHeight * scale * 1.35 + (lines.length - 1) * lineAdvance + font.capHeight * scale * 0.45;
  return { strokes, width: round(width), height: round(height), duration: round(time) };
}

/**
 * Flecha a mano desde (x, y) hasta (x + dx, y + dy): sale hacia abajo, gira y
 * llega casi en horizontal (o recta si apunta abajo). Devuelve el trazo y la
 * punta, calculada con la tangente final.
 */
export function arrow(x: number, y: number, dx: number, dy: number, wobble = 6) {
  const end: [number, number] = [x + dx, y + dy];
  const c1: [number, number] = [x + wobble, y + dy * 0.7];
  const c2: [number, number] = [end[0] - dx * 0.45, end[1] - dy * 0.12];
  const shaft = `M${round(x)} ${round(y)}C${c1.map(round).join(' ')} ${c2.map(round).join(' ')} ${end.map(round).join(' ')}`;
  const angle = Math.atan2(end[1] - c2[1], end[0] - c2[0]);
  const wing = (turn: number) => {
    const a = angle + Math.PI + turn;
    return [round(end[0] + Math.cos(a) * 9), round(end[1] + Math.sin(a) * 9)].join(' ');
  };
  const head = `M${wing(0.5)}L${end.map(round).join(' ')}L${wing(-0.5)}`;
  return { shaft, head, box: { x: Math.min(x, end[0]) - 12, y: Math.min(y, end[1]) - 12, w: Math.abs(dx) + 24, h: Math.abs(dy) + 24 } };
}
