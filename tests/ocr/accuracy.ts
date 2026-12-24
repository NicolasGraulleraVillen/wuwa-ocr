// Compara lo que lee el OCR con los valores transcritos a mano de las muestras.
import { readFileSync } from "node:fs";
import { decodePng, resize } from "../../src/ocr/image.ts";
import type { TextEngine } from "../../src/ocr/engine.ts";
import { recognizeEcho, type OcrEcho } from "../../src/ocr/recognize.ts";
import type { RecognizeOptions } from "../../src/ocr/recognize.ts";

export interface ExpectedSample {
  file: string;
  name: string;
  level: number;
  cost: number;
  set: string | null;
  main: { stat: string; value: number; element?: string };
  secondary: { stat: string; value: number };
  subs: Array<{ stat: string; value: number }>;
  equippedBy: string | null;
  import: boolean;
}

export interface FieldResult {
  field: string;
  expected: unknown;
  got: unknown;
  ok: boolean;
}

export interface SampleResult {
  file: string;
  fields: FieldResult[];
  echo: OcrEcho;
  ms: number;
}

const SAMPLES_DIR = new URL("../../samples/ocr/", import.meta.url);

export function loadExpected(): ExpectedSample[] {
  return JSON.parse(readFileSync(new URL("expected.json", SAMPLES_DIR), "utf8")).samples;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const roll = (r: { stat: string; value: number; element?: string } | null) =>
  r && { stat: r.stat, value: Math.round(r.value * 1000) / 1000, ...(r.element ? { element: r.element } : {}) };

export async function runSample(s: ExpectedSample, engine: TextEngine, opts: RecognizeOptions, size?: { width: number; height: number }): Promise<SampleResult> {
  const original = decodePng(readFileSync(new URL(s.file, SAMPLES_DIR)));
  const img = size ? resize(original, size.width, size.height) : original;
  const t0 = performance.now();
  const echo = await recognizeEcho(img, engine, opts);
  const ms = performance.now() - t0;
  const fields: FieldResult[] = [];
  const add = (field: string, expected: unknown, got: unknown) => fields.push({ field, expected, got, ok: same(expected, got) });
  add("nombre", s.name, echo.name);
  add("nivel", s.level, echo.level);
  add("coste", s.cost, echo.cost);
  add("set", s.set, echo.set);
  add("principal", roll(s.main), roll(echo.main));
  add("secundaria", roll(s.secondary), roll(echo.secondary));
  const n = Math.max(s.subs.length, echo.subs.length);
  for (let i = 0; i < n; i++) add(`sub ${i + 1}`, roll(s.subs[i] ?? null), roll(echo.subs[i] ?? null));
  add("equipado", s.equippedBy, echo.equippedBy);
  return { file: s.file, fields, echo, ms };
}
