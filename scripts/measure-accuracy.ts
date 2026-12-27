// Measures OCR accuracy on samples/ocr and writes it to docs/ACCURACY.md.
// Usage: npm run accuracy
import { mkdirSync, writeFileSync } from "node:fs";
import { createTesseractEngine } from "../src/ocr/engine.ts";
import { loadKnownNames, loadSetIconMatcher } from "../src/ocr/assets.ts";
import { loadExpected, runSample } from "../tests/ocr/accuracy.ts";

const engine = await createTesseractEngine();
const known = loadKnownNames();
const opts = { setMatcher: loadSetIconMatcher(), knownEchoNames: known.echoes, knownCharacters: known.characters };
const results = [];
for (const s of loadExpected()) results.push(await runSample(s, engine, opts));
await engine.close();

const all = results.flatMap((r) => r.fields);
const okCount = all.filter((f) => f.ok).length;
const perField = new Map<string, { ok: number; n: number }>();
for (const f of all) {
  const key = f.field.startsWith("sub ") ? "substats" : f.field;
  const e = perField.get(key) ?? { ok: 0, n: 0 };
  e.n++;
  if (f.ok) e.ok++;
  perField.set(key, e);
}
const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
const lines = [
  "# OCR accuracy",
  "",
  `Generated with \`npm run accuracy\` on ${new Date().toISOString().slice(0, 10)} from ${results.length} captures in \`samples/ocr/\` (Spanish client).`,
  "",
  `**Correct fields: ${okCount}/${all.length} (${pct(okCount, all.length)}).** Echoes read without any mistake: ${results.filter((r) => r.fields.every((f) => f.ok)).length}/${results.length}.`,
  "",
  "| Field | Correct | Accuracy |",
  "| ----- | ------- | -------- |",
  ...[...perField].map(([k, v]) => `| ${k} | ${v.ok}/${v.n} | ${pct(v.ok, v.n)} |`),
  "",
  "| Capture | Fields | Doubtful | Time |",
  "| ------- | ------ | -------- | ---- |",
  ...results.map((r) => `| ${r.file} | ${r.fields.filter((f) => f.ok).length}/${r.fields.length} | ${r.echo.doubtful ? "yes" : "no"} | ${Math.round(r.ms)} ms |`),
  "",
  "Mistakes:",
  "",
  ...(all.some((f) => !f.ok)
    ? results.flatMap((r) => r.fields.filter((f) => !f.ok).map((f) => `- ${r.file} · ${f.field}: expected \`${JSON.stringify(f.expected)}\`, read \`${JSON.stringify(f.got)}\``))
    : ["- None."]),
  "",
  "Echo and character names are corrected against the game's name list (`src/ocr/data/known-names.json`). Set icon templates come from the game's sonata filter, not from these captures, so sets are measured on unseen data. With this few captures the figures are only indicative: more samples are welcome (see `CONTRIBUTING.md`).",
  "",
  "Name/set consistency rules and tolerance to misreads are covered by tests (`tests/ocr/reconcile.test.ts`, `names.test.ts`, `regressions.test.ts`), not by this table.",
  "",
];
mkdirSync("docs", { recursive: true });
writeFileSync("docs/ACCURACY.md", lines.join("\n"));
console.log(lines.join("\n"));
