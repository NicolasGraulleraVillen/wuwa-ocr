// Casos de la primera importación real (177 echoes, 11 dudosos), reproducidos
// sobre las capturas de muestra.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTesseractEngine, type TextEngine } from "../../src/ocr/engine.ts";
import { loadKnownNames, loadSetIconMatcher } from "../../src/ocr/assets.ts";
import { decodePng, toPx, type RgbaImage } from "../../src/ocr/image.ts";
import { DETAIL } from "../../src/ocr/layout.ts";
import { isSectionTitle, readEchoPanel, splitLevelAndSet, trimExtraLines } from "../../src/ocr/readEcho.ts";
import { recognizeEcho, snapName } from "../../src/ocr/recognize.ts";

const load = (f: string) => decodePng(readFileSync(new URL(`../../samples/ocr/${f}`, import.meta.url)));
const known = loadKnownNames();

/** Aplica fn a cada píxel de un rectángulo (px a 1080p). */
function paint(img: RgbaImage, x: number, y: number, w: number, h: number, fn: (p: number[]) => number[]) {
  const s = img.height / 1080;
  for (let yy = Math.round(y * s); yy < Math.round((y + h) * s); yy++) {
    for (let xx = Math.round(x * s); xx < Math.round((x + w) * s); xx++) {
      const i = (yy * img.width + xx) * 4;
      const [r, g, b] = fn([img.data[i], img.data[i + 1], img.data[i + 2]]);
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
    }
  }
}

let engine: TextEngine;
beforeAll(async () => {
  engine = await createTesseractEngine();
}, 60_000);
afterAll(async () => {
  await engine?.close();
});

describe("regresiones de la importación real", () => {
  it("el título «Habilidad de Eco» no se cuela como sexta subestadística", async () => {
    expect(isSectionTitle("abilidad de Eco: Contraataqu:")).toBe(true);
    expect(isSectionTitle("Bonif. de Habilidad de resonancia")).toBe(false);
    // Simula la línea decorativa del título llegando a la columna de valores.
    const img = load("echo_cost4_pabellon_25.png");
    const v = toPx(img, DETAIL.statValues);
    paint(img, v.x / (img.width / 1920), 846, 120, 3, () => [235, 235, 235]);
    const r = await readEchoPanel(img, engine);
    expect(r.lines).toHaveLength(7);
    expect(r.lines.at(-1)?.label?.text).toBe("Prob. CRIT");
  }, 30_000);

  it("encuentra el icono del set aunque su anillo sea oscuro", () => {
    const img = load("echo_cost4_pabellon_25.png");
    const before = splitLevelAndSet(img).icon!;
    expect(before).toBeTruthy();
    // Oscurecer la zona del icono (como los sets de anillo rojo o morado).
    paint(img, 1390, 192, 40, 40, ([r, g, b]) => [r * 0.5, g * 0.5, b * 0.5]);
    const after = splitLevelAndSet(img).icon;
    expect(after).toBeTruthy();
    expect(loadSetIconMatcher().match(after!)?.name).toBe("Canción de trazaplumas");
  });

  it("corrige nombres con letras sueltas del arte al final", () => {
    expect(snapName("Snip Snap Na EA", known.echoes)).toBe("Snip Snap");
    expect(snapName("Pabellón de los Mil Titeres", known.echoes)).toBe("Pabellón de los Mil Títeres");
    expect(snapName("Polilla", known.echoes)).toBeNull();
  });
});

describe("O4: tolerancia de lectura (los 11 dudosos de la importación real)", () => {
  it("reconoce el título «Habilidad de Eco» aunque el OCR falle alguna letra", () => {
    for (const raw of ["Habilidad de Eco", "Hablidad de Eco", "Habilidad de Fco", "labilidad de Eco: Contraataque", "A Habilidad de Eco", "abilidad de Eco: Contraataqu:"]) {
      expect(isSectionTitle(raw), raw).toBe(true);
    }
    for (const raw of ["Bonif. de Habilidad de resonancia", "Bonif. de Liberación de resonancia", "Daño CRIT", "Bonif. de ataque básico", "Regen. de energía", ""]) {
      expect(isSectionTitle(raw), raw).toBe(false);
    }
  });

  it("quita de sobra solo las líneas poco fiables del final (6.ª subestadística falsa)", () => {
    const good = (n: number) => ({ labelScore: 1, value: n });
    // +25: 2 + 5 = 7 líneas; la 8.ª es el título mal leído.
    const lines = [...Array.from({ length: 7 }, (_, i) => good(i)), { labelScore: 0.4, value: 0.31 }];
    expect(trimExtraLines(lines, 25)).toHaveLength(7);
    // +20: 6 líneas; una 7.ª sin valor sobra.
    expect(trimExtraLines([...Array.from({ length: 6 }, (_, i) => good(i)), { labelScore: 0.9, value: null }], 20)).toHaveLength(6);
    // Una lectura buena de más no se quita: que la marque la validación.
    expect(trimExtraLines(Array.from({ length: 7 }, (_, i) => good(i)), 20)).toHaveLength(7);
    // Sin nivel no se toca nada.
    expect(trimExtraLines(lines, null)).toHaveLength(8);
  });

  it("las muestras no pierden líneas buenas con el recorte", async () => {
    const r = await readEchoPanel(load("echo_cost4_pabellon_25.png"), engine);
    expect(r.lines).toHaveLength(7);
  }, 30_000);

  it("nombres con letras sueltas del arte, al principio o al final", () => {
    const cases: Array<[string, string]> = [
      ["Snip Snap Na EA", "Snip Snap"],
      ["Snip Snap Ea", "Snip Snap"],
      ["Junroca Fisión Ww", "Junroca Fisión"],
      ["a Polilla de Vacío", "Polilla de Vacío"],
      ["Polilla de Vacio Il", "Polilla de Vacío"],
      ["Pabellón de los Mil Titeres Y", "Pabellón de los Mil Títeres"],
    ];
    for (const [raw, expected] of cases) expect(snapName(raw, known.echoes), raw).toBe(expected);
    // Una palabra suelta no basta para dar un nombre largo.
    expect(snapName("Polilla", known.echoes)).toBeNull();
  });

  it("sin icono (anillo ilegible) el set no se inventa, pero el echo se marca dudoso", async () => {
    const img = load("echo_cost4_pabellon_25.png");
    paint(img, 1386, 188, 50, 48, () => [0, 0, 0]);
    const e = await recognizeEcho(img, engine, { setMatcher: loadSetIconMatcher(), knownEchoNames: known.echoes });
    expect(e.set).toBeNull();
    expect(e.doubtful).toBe(true);
    expect(e.issues.join(" ")).toMatch(/icono del set/);
  }, 30_000);
});
