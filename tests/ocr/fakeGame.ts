// Simulación mínima de la pantalla de echoes para probar el recorrido sin el juego:
// una cuadrícula de 6 columnas con textura única por fila (para medir el
// desplazamiento) y un panel de detalle que cambia según el echo seleccionado.
import type { RgbaImage } from "../../src/ocr/image.ts";
import type { ScanDriver } from "../../src/ocr/scanner.ts";

export interface FakeGameOptions {
  levels: number[];
  /** px que baja la lista por muesca (el recorrido no lo conoce) */
  pxPerNotch?: number;
  startOffset?: number;
  /** Llamado tras cada acción (para simular que el usuario cancela o mueve el ratón) */
  onAction?(game: FakeGame): void;
}

const W = 1920;
const H = 1080;
const TOP = 125;
const BOTTOM = 905;
const COLS = [245, 421, 597, 773, 949, 1125];

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) & 255;
}

export class FakeGame implements ScanDriver {
  offset: number;
  selected = -1;
  clicks: Array<{ x: number; y: number }> = [];
  /** Celda pulsada en cada clic (-1 si fuera de una tarjeta) */
  clickedCells: number[] = [];
  cursorPos = { x: 0, y: 0 };
  readonly levels: number[];
  private readonly pxPerNotch: number;
  private readonly maxOffset: number;
  private readonly onAction?: (g: FakeGame) => void;

  constructor(o: FakeGameOptions) {
    this.levels = o.levels;
    this.pxPerNotch = o.pxPerNotch ?? 97;
    this.offset = o.startOffset ?? 0;
    const rows = Math.ceil(o.levels.length / 6);
    this.maxOffset = Math.max(0, 140 + rows * 212 - (BOTTOM - TOP) - 40);
    this.onAction = o.onAction;
  }

  /** Índice de la celda bajo un punto de pantalla, o -1. */
  cellAt(x: number, y: number): number {
    const col = COLS.findIndex((cx) => Math.abs(cx - x) <= 70);
    if (col < 0 || y < TOP || y > BOTTOM) return -1;
    const contentY = y + this.offset - 140;
    const row = Math.floor(contentY / 212);
    if (contentY - row * 212 > 175) return -1; // hueco entre filas
    const i = row * 6 + col;
    return i < this.levels.length ? i : -1;
  }

  async capture(): Promise<RgbaImage> {
    const data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        let v = 20;
        if (x >= 170 && x < 1210 && y >= TOP && y < BOTTOM) {
          const cy = y + this.offset;
          const filled = this.cellAt(x, y) >= 0 || Math.floor((cy - 140) / 212) * 6 < this.levels.length;
          v = filled ? 40 + (hash(x >> 3, cy >> 2) >> 1) : 20;
        } else if (x >= 1306 && y >= 108 && y < 918) {
          v = this.selected < 0 ? 10 : (this.selected * 37) % 200 + 30; // panel de detalle
        }
        data[i] = data[i + 1] = data[i + 2] = v;
        data[i + 3] = 255;
      }
    }
    return { width: W, height: H, data };
  }

  async click(x: number, y: number) {
    this.clicks.push({ x, y });
    this.cursorPos = { x, y };
    const c = this.cellAt(x, y);
    this.clickedCells.push(c);
    if (c >= 0) this.selected = c;
    this.onAction?.(this);
  }

  async scroll(x: number, y: number, notches: number) {
    this.cursorPos = { x, y };
    this.offset = Math.max(0, Math.min(this.maxOffset, this.offset + notches * this.pxPerNotch));
    this.onAction?.(this);
  }

  async sleep() {}

  async cursor() {
    return this.cursorPos;
  }

  /** Lo que "leería" el OCR: el echo seleccionado. */
  recognizeSelected(img: RgbaImage) {
    const v = img.data[(500 * W + 1500) * 4];
    const idx = this.levels.findIndex((_, i) => (i * 37) % 200 + 30 === v);
    const level = idx >= 0 ? this.levels[idx] : null;
    return {
      name: `echo ${idx}`, level, cost: 4 as const, set: null, main: null, secondary: null, subs: [],
      equippedBy: null, issues: [] as string[], doubtful: false,
      raw: { name: "", rawLevel: "", level, rawCost: "", cost: 4 as const, lines: [], rawEquipped: "", equippedBy: null },
    };
  }
}
