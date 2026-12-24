// Geometría de la cuadrícula de echoes y medida del desplazamiento al girar la
// rueda del ratón.
//
// Con la cuadrícula arriba del todo, la fila k tiene su centro en
// firstRowCenterY + k * rowPitch. Tras desplazar, se mide cuánto se ha movido
// el contenido comparando dos capturas, y se lleva la cuenta del desplazamiento
// acumulado. Así no hace falta reconocer las tarjetas, que tienen arte variado.
import { luminance, type RgbaImage } from "./image.ts";
import { BASE_HEIGHT, BASE_WIDTH, GRID } from "./layout.ts";

/** Centro de la imagen de la tarjeta de la primera fila con la cuadrícula arriba (px a 1080p). */
const FIRST_ROW_CENTER_Y = 212;
const ROW_PITCH = 212;
/** Media altura de la zona donde es seguro hacer clic dentro de la tarjeta. */
const CLICK_HALF_HEIGHT = 60;

export interface GridGeometry {
  scaleX: number;
  scaleY: number;
}

export function geometryFor(img: { width: number; height: number }): GridGeometry {
  return { scaleX: img.width / BASE_WIDTH, scaleY: img.height / BASE_HEIGHT };
}

/** Punto de clic (px de la captura) de la celda `index` con `offset` px (a 1080p) de desplazamiento. */
export function cellPoint(index: number, offset: number, g: GridGeometry): { x: number; y: number; visible: boolean } {
  const col = index % 6;
  const row = Math.floor(index / 6);
  const y1080 = FIRST_ROW_CENTER_Y + row * ROW_PITCH - offset;
  const top = GRID.visibleTop * BASE_HEIGHT;
  const bottom = GRID.visibleBottom * BASE_HEIGHT;
  const visible = y1080 - CLICK_HALF_HEIGHT >= top && y1080 + CLICK_HALF_HEIGHT <= bottom;
  return {
    x: Math.round(GRID.columnCentersX[col] * BASE_WIDTH * g.scaleX),
    y: Math.round(y1080 * g.scaleY),
    visible,
  };
}

/** Columnas centrales de la cuadrícula en gris, reducidas para comparar rápido. */
function gridStrip(img: RgbaImage): { w: number; h: number; px: Float32Array; scaleY: number } {
  const g = geometryFor(img);
  const x0 = Math.round(180 * g.scaleX);
  const x1 = Math.round(1200 * g.scaleX);
  const y0 = Math.round(GRID.visibleTop * img.height);
  const y1 = Math.round(GRID.visibleBottom * img.height);
  const step = 4;
  const w = Math.floor((x1 - x0) / step);
  const h = y1 - y0;
  const px = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * img.width + x0 + x * step) * 4;
      px[y * w + x] = luminance(img.data[i], img.data[i + 1], img.data[i + 2]);
    }
  }
  return { w, h, px, scaleY: g.scaleY };
}

export interface ShiftResult {
  /** Desplazamiento del contenido hacia arriba, en px a 1080p (positivo = se bajó en la lista) */
  shift: number;
  /** Diferencia media en el mejor desplazamiento (bajo = fiable) */
  error: number;
}

/**
 * Mide cuánto se movió el contenido de la cuadrícula entre dos capturas.
 * Busca el desplazamiento vertical s que mejor hace coincidir after[y] con before[y + s].
 */
export function measureShift(before: RgbaImage, after: RgbaImage, maxShift = 600): ShiftResult {
  const a = gridStrip(before);
  const b = gridStrip(after);
  const max = Math.min(Math.round(maxShift * a.scaleY), a.h - 40);
  let best = { s: 0, err: Infinity };
  const rowStep = 2;
  for (let s = -max; s <= max; s++) {
    let sum = 0;
    let n = 0;
    for (let y = Math.max(0, -s); y < Math.min(b.h, a.h - s); y += rowStep) {
      const ra = (y + s) * a.w;
      const rb = y * b.w;
      for (let x = 0; x < a.w; x += 2) {
        sum += Math.abs(a.px[ra + x] - b.px[rb + x]);
        n++;
      }
    }
    // Exigir un solape mínimo para que no gane un desplazamiento enorme por azar.
    if (n < (a.w / 2) * (a.h / rowStep) * 0.25) continue;
    const err = sum / n;
    if (err < best.err) best = { s, err };
  }
  return { shift: best.s / a.scaleY, error: best.err };
}
