// Geometry of the echo grid, and measurement of how far it moves when the mouse
// wheel is turned.
//
// With the grid scrolled to the top, row k is centred at
// FIRST_ROW_CENTER_Y + k * ROW_PITCH. After scrolling, the movement of the content is
// measured by comparing two captures, and the total offset is tracked. This way the
// cards, which have very varied art, never need to be recognised.
import { luminance, type RgbaImage } from "./image.ts";
import { BASE_HEIGHT, BASE_WIDTH, GRID } from "./layout.ts";

/** Centre of the card image in the first row with the grid at the top (px at 1080p). */
const FIRST_ROW_CENTER_Y = 212;
const ROW_PITCH = 212;
/** Half height of the area of a card that is safe to click. */
const CLICK_HALF_HEIGHT = 60;

export interface GridGeometry {
  scaleX: number;
  scaleY: number;
}

export function geometryFor(img: { width: number; height: number }): GridGeometry {
  return { scaleX: img.width / BASE_WIDTH, scaleY: img.height / BASE_HEIGHT };
}

/** Click point (capture px) of cell `index` with `offset` px (at 1080p) of scroll. */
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

/** Central columns of the grid in grey, downsampled for fast comparison. */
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
  /** How far the content moved up, in px at 1080p (positive = scrolled down the list) */
  shift: number;
  /** Mean difference at the best shift (low = reliable) */
  error: number;
}

/**
 * Measures how far the grid content moved between two captures.
 * Finds the vertical shift s that best matches after[y] with before[y + s].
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
    // Require a minimum overlap so a huge shift cannot win by chance.
    if (n < (a.w / 2) * (a.h / rowStep) * 0.25) continue;
    const err = sum / n;
    if (err < best.err) best = { s, err };
  }
  return { shift: best.s / a.scaleY, error: best.err };
}
