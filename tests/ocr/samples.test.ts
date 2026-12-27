// Full recognition of the captures stored in samples/ocr.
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

describe("OCR on real captures", () => {
  const known = loadKnownNames();
const opts = { setMatcher: loadSetIconMatcher(), knownEchoNames: known.echoes, knownCharacters: known.characters };
  for (const s of loadExpected()) {
    it(s.file, async () => {
      const r = await runSample(s, engine, opts);
      const wrong = r.fields.filter((f) => !f.ok);
      expect(wrong).toEqual([]);
      // Correct readings pass validation without being marked doubtful.
      expect(r.echo.issues).toEqual([]);
    }, 30_000);
  }
});

describe("OCR at other 16:9 resolutions (rescaled captures)", () => {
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
