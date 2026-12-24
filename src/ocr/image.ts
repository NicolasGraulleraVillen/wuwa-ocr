// Utilidades mínimas de imagen RGBA en JS puro (sin dependencias nativas),
// para recortar, escalar y binarizar capturas antes del OCR.
import { PNG } from "pngjs";

export interface RgbaImage {
  width: number;
  height: number;
  /** RGBA, 4 bytes por píxel, fila a fila */
  data: Uint8Array;
}

/** Rectángulo en coordenadas relativas (0..1) respecto al tamaño de la captura. */
export interface RelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function decodePng(buf: Uint8Array): RgbaImage {
  const png = PNG.sync.read(Buffer.from(buf));
  return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
}

export function encodePng(img: RgbaImage): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength).copy(png.data);
  return PNG.sync.write(png);
}

export function toPx(img: { width: number; height: number }, r: RelRect): PxRect {
  const x = Math.max(0, Math.round(r.x * img.width));
  const y = Math.max(0, Math.round(r.y * img.height));
  const w = Math.min(img.width - x, Math.round(r.w * img.width));
  const h = Math.min(img.height - y, Math.round(r.h * img.height));
  return { x, y, w, h };
}

export function crop(img: RgbaImage, r: PxRect): RgbaImage {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const w = Math.max(1, Math.min(img.width - x0, Math.floor(r.w)));
  const h = Math.max(1, Math.min(img.height - y0, Math.floor(r.h)));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const src = ((y0 + y) * img.width + x0) * 4;
    out.set(img.data.subarray(src, src + w * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
}

export function cropRel(img: RgbaImage, r: RelRect): RgbaImage {
  return crop(img, toPx(img, r));
}

/** Escalado bilineal. */
export function resize(img: RgbaImage, w: number, h: number): RgbaImage {
  const out = new Uint8Array(w * h * 4);
  const sx = img.width / w;
  const sy = img.height / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(img.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(img.height - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(img.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(img.width - 1, x0 + 1);
      const tx = fx - x0;
      for (let c = 0; c < 4; c++) {
        const a = img.data[(y0 * img.width + x0) * 4 + c];
        const b = img.data[(y0 * img.width + x1) * 4 + c];
        const d = img.data[(y1 * img.width + x0) * 4 + c];
        const e = img.data[(y1 * img.width + x1) * 4 + c];
        out[(y * w + x) * 4 + c] = Math.round(
          (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty,
        );
      }
    }
  }
  return { width: w, height: h, data: out };
}

export function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Cuánto "parece texto" un píxel. Por defecto, su brillo. */
export type Textness = (r: number, g: number, b: number) => number;

/** Para el texto dorado/amarillo del juego (nombre del echo, "En uso"): ignora el arte de fondo. */
export const goldTextness: Textness = (r, g, b) => Math.max(0, Math.min(r, g) - b) * 2;

/**
 * Prepara una línea de texto claro sobre fondo oscuro para Tesseract sin
 * binarizar: escala, y con contraste automático deja el fondo blanco y el
 * texto negro conservando el antialiasing (ayuda a distinguir 9/3 u 8/6).
 */
export function prepareGray(img: RgbaImage, scale = 3, textness: Textness = luminance): RgbaImage {
  const big = scale === 1 ? img : resize(img, img.width * scale, img.height * scale);
  const n = big.width * big.height;
  const t = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) t[p] = textness(big.data[i], big.data[i + 1], big.data[i + 2]);
  const sorted = Float32Array.from(t).sort();
  const bg = sorted[Math.floor(n * 0.5)];
  const fg = Math.max(bg + 30, sorted[Math.min(n - 1, Math.floor(n * 0.995))]);
  const out = new Uint8Array(n * 4);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const k = Math.max(0, Math.min(1, (t[p] - bg) / (fg - bg)));
    const v = Math.round(255 * (1 - k));
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = 255;
  }
  return { width: big.width, height: big.height, data: out };
}

/** Añade un margen de color uniforme (Tesseract lee peor el texto pegado al borde). */
export function pad(img: RgbaImage, px: number, value = 255): RgbaImage {
  const w = img.width + px * 2;
  const h = img.height + px * 2;
  const out = new Uint8Array(w * h * 4).fill(value);
  for (let y = 0; y < img.height; y++) {
    out.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), ((y + px) * w + px) * 4);
  }
  return { width: w, height: h, data: out };
}

/** Distancia media absoluta por canal RGB entre dos imágenes del mismo tamaño (0..255). */
export function meanAbsDiff(a: RgbaImage, b: RgbaImage): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    sum +=
      Math.abs(a.data[i] - b.data[i]) +
      Math.abs(a.data[i + 1] - b.data[i + 1]) +
      Math.abs(a.data[i + 2] - b.data[i + 2]);
    n += 3;
  }
  return n ? sum / n : 0;
}

/** Recorta horizontalmente a la zona con contenido (columnas con algún píxel de "texto"). */
export function trimColumns(img: RgbaImage, textness: Textness = luminance, threshold = 170, margin = 6): RgbaImage {
  let x0 = -1;
  let x1 = -1;
  for (let x = 0; x < img.width; x++) {
    let on = false;
    for (let y = 0; y < img.height && !on; y++) {
      const i = (y * img.width + x) * 4;
      on = textness(img.data[i], img.data[i + 1], img.data[i + 2]) >= threshold;
    }
    if (on) {
      if (x0 < 0) x0 = x;
      x1 = x;
    }
  }
  if (x0 < 0) return img;
  return crop(img, { x: Math.max(0, x0 - margin), y: 0, w: x1 - x0 + 1 + margin * 2, h: img.height });
}
