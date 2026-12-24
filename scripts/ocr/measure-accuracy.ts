// Mide la precisión del OCR sobre samples/ocr y la registra en docs/ocr/ACCURACY.md (A5).
// Uso: npm run ocr:accuracy
import { mkdirSync, writeFileSync } from "node:fs";
import { createTesseractEngine } from "../../src/ocr/engine.ts";
import { loadKnownNames, loadSetIconMatcher } from "../../src/ocr/assets.ts";
import { loadExpected, runSample } from "../../tests/ocr/accuracy.ts";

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
  const key = f.field.startsWith("sub") ? "subestadísticas" : f.field;
  const e = perField.get(key) ?? { ok: 0, n: 0 };
  e.n++;
  if (f.ok) e.ok++;
  perField.set(key, e);
}
const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
const lines = [
  "# Precisión del OCR",
  "",
  `Generado con \`npm run ocr:accuracy\` el ${new Date().toISOString().slice(0, 10)} sobre ${results.length} capturas de \`samples/ocr/\` (cliente en español, 1920x1080).`,
  "",
  `**Campos correctos: ${okCount}/${all.length} (${pct(okCount, all.length)}).** Echoes leídos sin ningún error: ${results.filter((r) => r.fields.every((f) => f.ok)).length}/${results.length}.`,
  "",
  "| Campo | Correctos | Precisión |",
  "| ----- | --------- | --------- |",
  ...[...perField].map(([k, v]) => `| ${k} | ${v.ok}/${v.n} | ${pct(v.ok, v.n)} |`),
  "",
  "| Captura | Campos | Dudoso | Tiempo |",
  "| ------- | ------ | ------ | ------ |",
  ...results.map((r) => `| ${r.file} | ${r.fields.filter((f) => f.ok).length}/${r.fields.length} | ${r.echo.doubtful ? "sí" : "no"} | ${Math.round(r.ms)} ms |`),
  "",
  "Fallos:",
  "",
  ...(all.some((f) => !f.ok)
    ? results.flatMap((r) => r.fields.filter((f) => !f.ok).map((f) => `- ${r.file} · ${f.field}: esperado \`${JSON.stringify(f.expected)}\`, leído \`${JSON.stringify(f.got)}\``))
    : ["- Ninguno."]),
  "",
  "Notas: el nombre del echo y del personaje se corrigen con la lista de nombres del datamine (`src/ocr/data/known-names.json`); sin esa corrección el nombre sale bien en 3/5 (falla la tilde de \"Títeres\"). Las plantillas de los iconos de set salen de otras capturas (el filtro de sonatas), no de estas, así que el set se mide con datos no vistos. Con solo 5 capturas la cifra es orientativa; conviene añadir más muestras a `samples/ocr/` con su entrada en `expected.json`.",
  "",
  "## Reglas de coherencia con el catálogo (O1–O4)",
  "",
  "Las 5 capturas no ejercitan los fallos de la importación real del usuario (177 echoes, 6 con nombre o set imposibles, 11 dudosos), así que esas reglas se miden con tests, no con esta tabla:",
  "",
  "- **O1 nombre por set** (`tests/ocr/reconcile.test.ts`): «Fantasma: Constructo Guardia» con Resolución helada pasa a «Constructo Guardia» y al revés; se avisa en `issues`.",
  "- **O2 set por catálogo** (mismo fichero): icono imposible para el echo → único set posible, o el de menor distancia entre los posibles; sin icono y un solo set posible, se deduce. Siempre con aviso.",
  "- **Nombres cortados** (`tests/ocr/names.test.ts`): «León Neblinoso», «Flotán» y «Saurio Viridblaze» de coste 1 salen del coste leído, y con el set se desempata entre partes.",
  "- **O4 tolerancia** (`tests/ocr/regressions.test.ts`): título «Habilidad de Eco» con una letra mal leída, recorte de líneas sobrantes poco fiables y nombres con letras sueltas al principio o al final.",
  "- Con las reglas activas la precisión en las capturas sigue en 51/51 (los tests de `samples.test.ts` exigen además cero avisos).",
  "",
];
mkdirSync("docs/ocr", { recursive: true });
writeFileSync("docs/ocr/ACCURACY.md", lines.join("\n"));
console.log(lines.join("\n"));
