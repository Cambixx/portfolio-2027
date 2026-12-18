// Formas que el hero alterna con el logo (desarrollo y creatividad). Se dibujan
// en 2D con las fuentes de la web, en la misma rejilla que el volumen del logo
// (una celda = un vóxel), y se mandan a cocinar a Rust (baker.ts).

export type ShapeMask = { name: string; mask: Uint8Array };

// Huella del logo en su rejilla de 176×123: las formas ocupan lo mismo.
const AREA = { x: 22, y: 16, w: 132, h: 90 };
const SUPERSAMPLE = 4;
const STROKE = 9.5; // grosor de trazo, como los anillos del logo

type Draw = (ctx: CanvasRenderingContext2D) => void;

/** Texto centrado y escalado para llenar la huella del logo. */
const text =
  (content: string, font: string, fill = 0.98): Draw =>
  (ctx) => {
    ctx.font = `700 100px ${font}`;
    const m = ctx.measureText(content);
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const s = Math.min((AREA.w * fill) / w, (AREA.h * fill) / h);
    ctx.save();
    ctx.translate(AREA.x + AREA.w / 2, AREA.y + AREA.h / 2);
    ctx.scale(s, s);
    ctx.fillText(content, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    ctx.restore();
  };

const bulb: Draw = (ctx) => {
  ctx.lineWidth = STROKE;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const cx = 88;
  const cy = 45;
  const r = 28;
  const ex = Math.cos(Math.PI / 4) * r;
  ctx.beginPath();
  ctx.moveTo(cx - 12, 80);
  ctx.lineTo(cx - ex, cy + ex);
  ctx.arc(cx, cy, r, 0.75 * Math.PI, 2.25 * Math.PI);
  ctx.lineTo(cx + 12, 80);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 13, 88);
  ctx.lineTo(cx + 13, 88);
  ctx.moveTo(cx - 8, 100);
  ctx.lineTo(cx + 8, 100);
  ctx.stroke();
};

const cursor: Draw = (ctx) => {
  ctx.lineWidth = STROKE;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(68, 19);
  ctx.lineTo(68, 93);
  ctx.lineTo(87, 76);
  ctx.lineTo(99, 102);
  ctx.lineTo(111, 96);
  ctx.lineTo(99, 71);
  ctx.lineTo(124, 71);
  ctx.closePath();
  ctx.stroke();
};

// Lápiz en diagonal: goma, cuerpo, madera afilada y mina, con huecos entre
// las piezas para que se lean.
const pencil: Draw = (ctx) => {
  ctx.save();
  ctx.translate(88, 61);
  ctx.rotate(-Math.PI / 6);
  const half = 12;
  ctx.fillRect(-74, -half, 16, half * 2); // goma
  ctx.fillRect(-52, -half, 78, half * 2); // cuerpo
  ctx.beginPath(); // madera
  ctx.moveTo(32, -half);
  ctx.lineTo(56, -4.5);
  ctx.lineTo(56, 4.5);
  ctx.lineTo(32, half);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath(); // mina
  ctx.moveTo(62, -3.5);
  ctx.lineTo(74, 0);
  ctx.lineTo(62, 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

const terminal: Draw = (ctx) => {
  ctx.lineWidth = STROKE + 1;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(40, 26);
  ctx.lineTo(76, 61);
  ctx.lineTo(40, 96);
  ctx.moveTo(92, 96);
  ctx.lineTo(134, 96);
  ctx.stroke();
};

// Engranaje: aro del grosor del trazo del logo, con dientes y eje.
const gear: Draw = (ctx) => {
  const cx = 88;
  const cy = 61;
  const teeth = 8;
  ctx.lineWidth = STROKE + 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < teeth; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((i / teeth) * Math.PI * 2);
    ctx.fillRect(-7, -45, 14, 14);
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 7, 0, Math.PI * 2);
  ctx.fill();
};

/** Dibuja las formas y devuelve su máscara (1 = dentro) en la rejilla nx×ny. */
export async function drawShapes(nx: number, ny: number): Promise<ShapeMask[]> {
  const display = '"Geist Variable", system-ui, sans-serif';
  await document.fonts.load(`700 100px ${display}`, '</>{}').catch(() => {});

  const shapes: [string, Draw][] = [
    ['code', text('</>', display)],
    ['idea', bulb],
    ['braces', text('{ }', display)],
    ['cursor', cursor],
    ['pencil', pencil],
    ['terminal', terminal],
    ['gear', gear],
  ];

  const canvas = document.createElement('canvas');
  canvas.width = nx * SUPERSAMPLE;
  canvas.height = ny * SUPERSAMPLE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  return shapes.map(([name, draw]) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(SUPERSAMPLE, 0, 0, SUPERSAMPLE, 0, 0);
    ctx.fillStyle = '#000';
    ctx.strokeStyle = '#000';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    draw(ctx);
    // Media de cada bloque SUPERSAMPLE² y umbral al 50 %.
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const mask = new Uint8Array(nx * ny);
    const limit = SUPERSAMPLE * SUPERSAMPLE * 255 * 0.5;
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        let sum = 0;
        for (let j = 0; j < SUPERSAMPLE; j++) {
          const row = ((y * SUPERSAMPLE + j) * canvas.width + x * SUPERSAMPLE) * 4 + 3;
          for (let i = 0; i < SUPERSAMPLE; i++) sum += data[row + i * 4];
        }
        // El volumen tiene la Y hacia arriba; el canvas, hacia abajo.
        mask[x + nx * (ny - 1 - y)] = sum > limit ? 1 : 0;
      }
    }
    return { name, mask };
  });
}
