// Recognises the sonata set from its icon (the echo panel only shows the set as an
// icon). It is compared with templates taken from the game's sonata filter
// (src/ocr/data/set-icons.png).
import { crop, resize, type RgbaImage } from "./image.ts";

const SIZE = 20;

/** Pixel that belongs to the icon (coloured ring or light drawing). */
const isIconPixel = (r: number, g: number, b: number) => Math.max(r, g, b) >= 70;

/** Crops to the icon outline and scales it to SIZE x SIZE. */
function normalizeIcon(img: RgbaImage): RgbaImage {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (isIconPixel(img.data[i], img.data[i + 1], img.data[i + 2])) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const box = x1 < 0 ? img : crop(img, { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  return normalizeBrightness(resize(box, SIZE, SIZE));
}

/**
 * Evens out brightness: the icon in the panel may look darker or lighter than the
 * template depending on the background. Scaled so its brightest pixels reach 230.
 */
function normalizeBrightness(img: RgbaImage): RgbaImage {
  const peaks: number[] = [];
  for (let i = 0; i < img.data.length; i += 4) peaks.push(Math.max(img.data[i], img.data[i + 1], img.data[i + 2]));
  peaks.sort((a, b) => a - b);
  const p = peaks[Math.floor(peaks.length * 0.95)] || 1;
  const k = Math.min(3, Math.max(0.5, 230 / p));
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.min(255, img.data[i] * k);
    data[i + 1] = Math.min(255, img.data[i + 1] * k);
    data[i + 2] = Math.min(255, img.data[i + 2] * k);
    data[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data };
}

/** Mean RGB distance inside the icon circle (the background outside may differ). */
function iconDistance(a: RgbaImage, b: RgbaImage): number {
  const c = (SIZE - 1) / 2;
  const r2 = (SIZE / 2) * (SIZE / 2);
  let sum = 0;
  let n = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if ((x - c) ** 2 + (y - c) ** 2 > r2) continue;
      const i = (y * SIZE + x) * 4;
      sum += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
      n += 3;
    }
  }
  return sum / n;
}

export interface SetTemplate {
  name: string;
  icon: RgbaImage;
}

export interface SetMatch {
  name: string;
  distance: number;
  /** Difference with the second candidate: if small, the result is doubtful */
  margin: number;
}

export class SetIconMatcher {
  private readonly templates: SetTemplate[];
  constructor(templates: SetTemplate[]) {
    this.templates = templates.map((t) => ({ name: t.name, icon: normalizeIcon(t.icon) }));
  }

  /** All templates sorted from most to least similar. */
  rank(icon: RgbaImage): Array<{ name: string; distance: number }> {
    const n = normalizeIcon(icon);
    return this.templates
      .map((t) => ({ name: t.name, distance: iconDistance(n, t.icon) }))
      .sort((a, b) => a.distance - b.distance);
  }

  match(icon: RgbaImage): SetMatch | null {
    const scored = this.rank(icon);
    if (!scored.length) return null;
    return { ...scored[0], margin: (scored[1]?.distance ?? Infinity) - scored[0].distance };
  }
}

/**
 * Templates are stored in a single image (a horizontal strip of square cells)
 * plus the list of names in the same order.
 */
export function splitSprite(sprite: RgbaImage, names: string[]): SetTemplate[] {
  const cell = sprite.height;
  return names.map((name, i) => ({ name, icon: crop(sprite, { x: i * cell, y: 0, w: cell, h: cell }) }));
}
