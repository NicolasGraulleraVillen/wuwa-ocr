// Los iconos rojos oscuros casi no tienen luminancia: se pegan sobre una captura real, atenuados.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadSetIconMatcher } from "../../src/ocr/assets.ts";
import { crop, cropRel, decodePng, resize, type RgbaImage } from "../../src/ocr/image.ts";
import { DETAIL } from "../../src/ocr/layout.ts";
import { splitLevelAndSet } from "../../src/ocr/readEcho.ts";

const sprite = decodePng(readFileSync("src/ocr/data/set-icons.png"));
const { names } = JSON.parse(readFileSync("src/ocr/data/set-icons.json", "utf8")) as { names: string[] };

/** La plantilla recortada al contorno del anillo. */
function template(name: string): RgbaImage {
  const cell = crop(sprite, { x: names.indexOf(name) * sprite.height, y: 0, w: sprite.height, h: sprite.height });
  let x0 = cell.width, y0 = cell.height, x1 = 0, y1 = 0;
  for (let y = 0; y < cell.height; y++) {
    for (let x = 0; x < cell.width; x++) {
      const i = (y * cell.width + x) * 4;
      if (Math.max(cell.data[i], cell.data[i + 1], cell.data[i + 2]) < 70) continue;
      x0 = Math.min(x0, x), x1 = Math.max(x1, x), y0 = Math.min(y0, y), y1 = Math.max(y1, y);
    }
  }
  return crop(cell, { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
}

function withIcon(name: string, dim: number): RgbaImage {
  const img = decodePng(readFileSync("samples/ocr/echo_cost1_junroca_25.png"));
  const region = cropRel(img, DETAIL.levelAndSet);
  const old = splitLevelAndSet(img).icon!;
  const same = (x: number, y: number) => crop(region, { x, y, w: old.width, h: old.height }).data.every((v, i) => v === old.data[i]);
  let at: [number, number] | null = null;
  for (let y = 0; !at && y <= region.height - old.height; y++) {
    for (let x = 0; !at && x <= region.width - old.width; x++) if (same(x, y)) at = [x, y];
  }
  const x0 = Math.round(DETAIL.levelAndSet.x * img.width) + at![0];
  const y0 = Math.round(DETAIL.levelAndSet.y * img.height) + at![1];
  const icon = resize(template(name), old.width, old.height);
  for (let y = 0; y < icon.height; y++) {
    for (let x = 0; x < icon.width; x++) {
      const i = (y * icon.width + x) * 4;
      const o = ((y0 + y) * img.width + x0 + x) * 4;
      for (let c = 0; c < 3; c++) img.data[o + c] = icon.data[i + c] * dim;
    }
  }
  return img;
}

describe("iconos de set rojos", () => {
  const matcher = loadSetIconMatcher();
  for (const name of ["Melodías perdurables", "Sombra de sueños rotos"]) {
    for (const dim of [1, 0.8, 0.65]) {
      it(`${name} al ${dim * 100}% de brillo`, () => {
        const { icon } = splitLevelAndSet(withIcon(name, dim));
        expect(icon && matcher.match(icon)?.name).toBe(name);
      });
    }
  }
});
