// Programa de consola «WuWa OCR»: lee los echoes del juego y guarda un .json para la web.
// Uso: WuWa-OCR.exe [--todos] [--salida carpeta] [--ayuda]
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, join, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { decodePng } from "../src/ocr/image.ts";
import { recognizeEcho } from "../src/ocr/recognize.ts";
import { loadSetIconMatcher } from "../src/ocr/assets.ts";
import { loadNames, type GameLang } from "../src/ocr/language.ts";
import { importEchoesFromGame } from "../src/ocr/importer.ts";
import { createTesseractEngine } from "../src/ocr/engine.ts";
import { buildExport, exportFileName } from "./export.ts";

const VERSION = process.env.WUWA_OCR_VERSION ?? "dev";
const DIR = process.env.WUWA_OCR_DIR; // carpeta donde el cargador dejó los recursos (solo en el .exe)

const HELP = `WuWa OCR ${VERSION}
Lee tus echoes del juego y guarda un fichero .json que se importa en la web.

  WuWa-OCR.exe             recorre los echoes y se para en el primero que no está a +25
  --todos                  importa también los echoes que no están a +25
  --idioma <es|en>         idioma del juego (si no se indica, se pregunta; por defecto, es)
  --salida <carpeta>       dónde guardar el .json (por defecto, junto al programa)
  --probar <captura.png>   lee un echo de una captura y lo muestra (para comprobar que funciona)
  --ayuda                  muestra esta ayuda`;

const args = process.argv.slice(2);
if (args.includes("--ayuda") || args.includes("-h")) {
  console.log(HELP);
  process.exit(0);
}
const includeLowLevel = args.includes("--todos");
const outIdx = args.indexOf("--salida");
const outDir = resolve(outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : process.env.WUWA_OCR_DIR ? dirname(process.execPath) : process.cwd());

const langIdx = args.indexOf("--idioma");
const langArg = langIdx >= 0 ? args[langIdx + 1]?.toLowerCase() : undefined;
if (langIdx >= 0 && langArg !== "es" && langArg !== "en") {
  console.log("--idioma admite «es» o «en».");
  process.exit(1);
}

const engineFor = (lang: GameLang) =>
  createTesseractEngine({ lang, ...(DIR ? { spaLangPath: join(DIR, "lang", "spa"), engLangPath: join(DIR, "lang", "eng"), workerPath: join(DIR, "worker.cjs") } : {}) });

const isTTY = Boolean(process.stdout.isTTY);
const c = (code: number, t: string) => (isTTY ? `\x1b[${code}m${t}\x1b[0m` : t);
const green = (t: string) => c(32, t);
const yellow = (t: string) => c(33, t);
const red = (t: string) => c(31, t);
const dim = (t: string) => c(2, t);

function ask(q: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((r) => rl.question(q, (a) => (rl.close(), r(a.trim()))));
}

async function finish(code: number): Promise<never> {
  if (isTTY && !args.includes("--sin-pausa")) await ask(dim("\nPulsa Intro para cerrar. "));
  process.exit(code);
}

function relaunchAsAdmin(): void {
  const exe = process.execPath;
  const extra = DIR ? "" : ` -ArgumentList '${process.argv.slice(1).join(" ").replace(/'/g, "''")}'`;
  spawn("powershell.exe", ["-NoProfile", "-Command", `Start-Process -FilePath '${exe.replace(/'/g, "''")}'${extra} -Verb RunAs`], {
    detached: true, stdio: "ignore", windowsHide: true,
  }).unref();
}

async function main(): Promise<void> {
if (process.platform === "win32") spawnSync("chcp.com", ["65001"], { stdio: "ignore" });
const probeIdx = args.indexOf("--probar");
  if (probeIdx >= 0) {
    const lang: GameLang = langArg === "en" ? "en" : "es";
    const engine = await engineFor(lang);
    const names = loadNames(lang);
    const r = await recognizeEcho(decodePng(readFileSync(args[probeIdx + 1])), engine, { setMatcher: loadSetIconMatcher(), lang, translate: names, knownEchoNames: names.knownEchoNames, knownCharacters: names.knownCharacters, echoCatalog: names.echoCatalog });
    await engine.close();
    console.log(JSON.stringify({ ...r, raw: undefined }, null, 2));
    return;
  }
console.log(`${c(1, `WuWa OCR ${VERSION}`)}  ·  importa tus echoes de Wuthering Waves\n`);
console.log("Antes de empezar:");
console.log("  1. Abre el juego (1920x1080 o cualquier 16:9) en la pantalla de Echoes.");
console.log("  2. Ordena los echoes por Nivel, de mayor a menor, y deja seleccionado el primero.");
console.log(`  3. Vuelve aquí y pulsa Intro. Para cancelar: ${c(1, "Esc")} o ${c(1, "F8")} (o mueve el ratón).\n`);
if (isTTY) await ask("Pulsa Intro para empezar. ");

const ctrl = new AbortController();
process.on("SIGINT", () => ctrl.abort());

const lang: GameLang = (langArg as GameLang | undefined) ?? (isTTY && /^(2|en)/i.test(await ask("Idioma del juego: [1] Español  [2] English (Intro = 1) ")) ? "en" : "es");

let engine: Awaited<ReturnType<typeof createTesseractEngine>>;
try {
  engine = await engineFor(lang);
} catch (e) {
  console.log(red(`No se pudo iniciar el reconocimiento de texto: ${(e as Error).message}`));
  return finish(1);
}

let n = 0;
let doubtful = 0;
let firstAt = 0;
let lastAt = 0;
const result = await importEchoesFromGame({
  signal: ctrl.signal,
  engine,
  lang,
  includeLowLevel,
  onStatus: (t) => console.log(dim(t)),
  onEcho: (e, i) => {
    n = i + 1;
    lastAt = Date.now();
    firstAt ||= lastAt;
    if (e.doubtful) doubtful++;
    const line = `${String(n).padStart(4)}. ${e.name} +${e.level}`;
    console.log(e.doubtful ? yellow(`${line}  ⚠ ${e.issues.join(" ")}`) : line);
  },
});
await engine.close();

console.log("");
if (result.stopReason === "error") {
  console.log(red(result.message ?? "Error desconocido."));
  if (result.needsAdmin && isTTY) {
    const a = await ask("¿Reiniciar como administrador? (s/n) ");
    if (/^s/i.test(a)) {
      relaunchAsAdmin();
      process.exit(0);
    }
  }
} else {
  console.log(green(result.message ?? "Terminado."));
  if (result.stopEcho) console.log(dim(`Se paró en: ${result.stopEcho.name} +${result.stopEcho.level} (no se importa).`));
}

if (n > 1) console.log(dim(`Velocidad: ${((lastAt - firstAt) / 1000 / (n - 1)).toFixed(2)} s por echo.`));

if (result.imported.length) {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, exportFileName());
  writeFileSync(file, JSON.stringify(buildExport(result.imported), null, 2));
  console.log(`\n${green(`${result.imported.length} echoes guardados`)} en:\n  ${file}`);
  if (doubtful) console.log(yellow(`${doubtful} con lecturas dudosas: revísalos en la web (filtro «dudosos»).`));
  console.log("\nSiguiente paso: en la web, pestaña Echoes → «Importar fichero» y elige ese .json.");
}
await finish(result.imported.length ? 0 : 1);
}

main().catch(async (e) => {
  console.log(red(`Error inesperado: ${(e as Error).stack ?? e}`));
  await finish(1);
});
