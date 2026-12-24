// Segmentación por proyecciones: encuentra filas y columnas de píxeles claros
// (texto o iconos claros sobre fondo oscuro).
import { luminance, type RgbaImage } from "./image.ts";

export interface Band {
  start: number;
  /** exclusivo */
  end: number;
}

function brightMask(img: RgbaImage, minLum: number): Uint8Array {
  const m = new Uint8Array(img.width * img.height);
  for (let i = 0, p = 0; p < m.length; i += 4, p++) {
    m[p] = luminance(img.data[i], img.data[i + 1], img.data[i + 2]) >= minLum ? 1 : 0;
  }
  return m;
}

function bandsFromProfile(profile: number[], minCount: number, maxGap: number, minSize: number): Band[] {
  const raw: Band[] = [];
  let start = -1;
  for (let i = 0; i <= profile.length; i++) {
    const on = i < profile.length && profile[i] >= minCount;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      raw.push({ start, end: i });
      start = -1;
    }
  }
  const merged: Band[] = [];
  for (const b of raw) {
    const last = merged[merged.length - 1];
    if (last && b.start - last.end <= maxGap) last.end = b.end;
    else merged.push({ ...b });
  }
  return merged.filter((b) => b.end - b.start >= minSize);
}

/** Bandas horizontales (filas de texto). */
export function rowBands(
  img: RgbaImage,
  opts: { minLum?: number; minCount?: number; maxGap?: number; minHeight?: number } = {},
): Band[] {
  const { minLum = 170, minCount = 2, maxGap = 3, minHeight = 10 } = opts;
  const m = brightMask(img, minLum);
  const profile: number[] = [];
  for (let y = 0; y < img.height; y++) {
    let c = 0;
    for (let x = 0; x < img.width; x++) c += m[y * img.width + x];
    profile.push(c);
  }
  return bandsFromProfile(profile, minCount, maxGap, minHeight);
}

/** Bandas verticales (glifos o bloques separados por huecos). */
export function columnBands(
  img: RgbaImage,
  opts: { minLum?: number; minCount?: number; maxGap?: number; minWidth?: number } = {},
): Band[] {
  const { minLum = 170, minCount = 1, maxGap = 0, minWidth = 1 } = opts;
  const m = brightMask(img, minLum);
  const profile: number[] = [];
  for (let x = 0; x < img.width; x++) {
    let c = 0;
    for (let y = 0; y < img.height; y++) c += m[y * img.width + x];
    profile.push(c);
  }
  return bandsFromProfile(profile, minCount, maxGap, minWidth);
}
