import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodePng, type RgbaImage } from "../../src/ocr/image.ts";
import { cellPoint, geometryFor, measureShift } from "../../src/ocr/grid.ts";

const img = decodePng(readFileSync(new URL("../../samples/ocr/echo_cost4_pabellon_25.png", import.meta.url)));

/** Simula haber bajado la lista s px: el contenido sube. */
function scrolled(src: RgbaImage, s: number): RgbaImage {
  const row = src.width * 4;
  const d = new Uint8Array(src.data.length);
  for (let y = 0; y < src.height; y++) {
    const sy = Math.min(src.height - 1, y + s);
    d.set(src.data.subarray(sy * row, (sy + 1) * row), y * row);
  }
  return { ...src, data: d };
}

describe("cuadrícula", () => {
  it("mide el desplazamiento entre capturas reales", () => {
    for (const s of [0, 40, 137, 212, 380]) {
      expect(measureShift(img, scrolled(img, s)).shift).toBeCloseTo(s * (1080 / img.height), 0);
    }
  });
  it("los puntos de clic de la primera fila caen en las tarjetas de la captura (arriba del todo)", () => {
    const g = geometryFor(img);
    const p0 = cellPoint(0, 0, g);
    const p5 = cellPoint(5, 0, g);
    expect(p0.visible).toBe(true);
    expect(Math.abs(p0.x - 245)).toBeLessThan(10);
    expect(Math.abs(p0.y - 211)).toBeLessThan(10);
    expect(Math.abs(p5.x - 1126)).toBeLessThan(10);
    // la cuarta fila está cortada: hay que desplazar antes de pulsarla
    expect(cellPoint(18, 0, g).visible).toBe(false);
    expect(cellPoint(18, 212, g).visible).toBe(true);
  });
});
