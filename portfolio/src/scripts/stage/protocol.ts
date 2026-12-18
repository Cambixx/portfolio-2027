// Mensajes entre la página y la escena del hero (worker o hilo principal).

/** Distancia máxima (en vóxeles) codificada en los SDF del logo y las formas. */
export const SDF_RANGE_VOXELS = 48;

export type StageColors = {
  paper: string;
  ink: string;
  accent: string;
  line: string;
};

export type StageInit = {
  type: 'init';
  canvas: OffscreenCanvas | HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
  reducedMotion: boolean;
  /** Con ?perf: mide la GPU por pase. */
  perf?: boolean;
  colors: StageColors;
  assets: { logoMeta: string; logoData: string };
};

export type ToStage =
  | StageInit
  | { type: 'resize'; width: number; height: number; dpr: number }
  | { type: 'pointer'; x: number; y: number }
  | { type: 'pointer-leave' }
  | { type: 'visible'; value: boolean }
  | { type: 'reveal' }
  /** Avance de la entrada en la caja con el scroll, de 0 a 1. */
  | { type: 'enter'; value: number }
  | { type: 'words'; atlas: TunnelWords }
  /** Figuras animadas que el logo alterna (figures.ts), por su URL sin extensión. */
  | { type: 'figures'; urls: string[] };

/** Palabras del túnel pintadas en una imagen: una por fila. */
export type TunnelWords = {
  bitmap: ImageBitmap;
  rowHeight: number; // px de cada fila
  entries: { text: string; width: number; wall: 'floor' | 'side' }[]; // width en px
};

export type FromStage =
  | { type: 'progress'; value: number }
  | { type: 'ready' }
  | { type: 'error'; message: string }
  /** Esquina superior izquierda de la caja, en px CSS del canvas. */
  | { type: 'anchor'; x: number; y: number }
  | { type: 'stats'; stepMs: number; fps: number; grid: number; energy: number; bakeMs: number; particles: number; figures: number; gpu?: { sim: number; scene: number } };
