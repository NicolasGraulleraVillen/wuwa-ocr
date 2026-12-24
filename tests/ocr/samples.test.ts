// A5: reconocimiento completo sobre las capturas guardadas en samples/ocr.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTesseractEngine, type TextEngine } from "../../src/ocr/engine.ts";
import { loadKnownNames, loadSetIconMatcher } from "../../src/ocr/assets.ts";
import { loadExpected, runSample } from "./accuracy.ts";

let engine: TextEngine;
beforeAll(async () => {
  engine = await createTesseractEngine();
}, 60_000);
afterAll(async () => {
  await engine?.close();
});

describe("OCR sobre capturas reales (A2, A5)", () => {
  const known = loadKnownNames();
const opts = { setMatcher: loadSetIconMatcher(), knownEchoNames: known.echoes, knownCharacters: known.characters };
  for (const s of loadExpected()) {
    it(s.file, async () => {
      const r = await runSample(s, engine, opts);
      const wrong = r.fields.filter((f) => !f.ok);
      expect(wrong).toEqual([]);
      // Las lecturas correctas pasan la validación (A4) sin marcarse como dudosas.
      expect(r.echo.issues).toEqual([]);
    }, 30_000);
  }
});

describe("OCR a otras resoluciones 16:9 (capturas reescaladas)", () => {
  const known = loadKnownNames();
  const opts = { setMatcher: loadSetIconMatcher(), knownEchoNames: known.echoes, knownCharacters: known.characters };
  for (const size of [{ width: 1280, height: 720 }, { width: 2560, height: 1440 }]) {
    it(`${size.width}x${size.height}`, async () => {
      for (const s of loadExpected()) {
        const r = await runSample(s, engine, opts, size);
        expect(r.fields.filter((f) => !f.ok), s.file).toEqual([]);
      }
    }, 60_000);
  }
});
