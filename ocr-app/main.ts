// Programa de consola «WuWa OCR»: lee los echoes del juego y guarda un .json para la web.
// Uso: WuWa-OCR.exe [--all] [--out carpeta] [--help]. Todo lo que ve el usuario va en inglés.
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
import { englishEcho, englishSet } from "../src/ocr/english.ts";
import { buildExport, exportFileName } from "./export.ts";

const VERSION = process.env.WUWA_OCR_VERSION ?? "dev";
const DIR = process.env.WUWA_OCR_DIR; // carpeta donde el cargador dejó los recursos (solo en el .exe)

const HELP = `WuWa OCR ${VERSION}
Reads your echoes from the game and saves a .json file that you import on the website.

  WuWa-OCR.exe                 reads your echoes and stops at the first one that is not +25
  --all                        also import echoes that are not +25
  --game-lang <en|es>          language of the game (asked if not given; default: en)
  --out <folder>               where to save the .json (default: next to the program)
  --test <screenshot.png>      read one echo from a screenshot and print it (to check it works)
  --help                       show this help`;

// Las opciones antiguas en español siguen funcionando.
const ALIASES: Record<string, string> = { "--todos": "--all", "--idioma": "--game-lang", "--salida": "--out", "--probar": "--test", "--ayuda": "--help", "-h": "--help", "--sin-pausa": "--no-pause" };
const args = process.argv.slice(2).map((a) => ALIASES[a] ?? a);
if (args.includes("--help")) {
  console.log(HELP);
  process.exit(0);
}
const includeLowLevel = args.includes("--all");
const outIdx = args.indexOf("--out");
const outDir = resolve(outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : process.env.WUWA_OCR_DIR ? dirname(process.execPath) : process.cwd());

const langIdx = args.indexOf("--game-lang");
const langArg = langIdx >= 0 ? args[langIdx + 1]?.toLowerCase() : undefined;
if (langIdx >= 0 && langArg !== "es" && langArg !== "en") {
  console.log("--game-lang accepts \"en\" or \"es\".");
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
  if (isTTY && !args.includes("--no-pause")) await ask(dim("\nPress Enter to close. "));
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
const probeIdx = args.indexOf("--test");
  if (probeIdx >= 0) {
    const lang: GameLang = langArg === "es" ? "es" : "en";
    const engine = await engineFor(lang);
    const names = loadNames(lang);
    const r = await recognizeEcho(decodePng(readFileSync(args[probeIdx + 1])), engine, { setMatcher: loadSetIconMatcher(), lang, translate: names, knownEchoNames: names.knownEchoNames, knownCharacters: names.knownCharacters, echoCatalog: names.echoCatalog });
    await engine.close();
    console.log(JSON.stringify({ ...r, name: englishEcho(r.name), set: r.set && englishSet(r.set), raw: undefined }, null, 2));
    return;
  }
console.log(`${c(1, `WuWa OCR ${VERSION}`)}  ·  import your Wuthering Waves echoes\n`);
console.log("Before you start:");
console.log("  1. Open the game (1920x1080 or any 16:9) on the Echoes screen.");
console.log("  2. Sort your echoes by Level, highest first, and leave the first one selected.");
console.log(`  3. Come back here and press Enter. To cancel: ${c(1, "Esc")} or ${c(1, "F8")}.\n`);
if (isTTY) await ask("Press Enter to start. ");

const ctrl = new AbortController();
process.on("SIGINT", () => ctrl.abort());

const lang: GameLang = (langArg as GameLang | undefined) ?? (isTTY && /^(2|es|sp)/i.test(await ask("Game language: [1] English  [2] Spanish (Enter = 1) ")) ? "es" : "en");

let engine: Awaited<ReturnType<typeof createTesseractEngine>>;
try {
  engine = await engineFor(lang);
} catch (e) {
  console.log(red(`Could not start text recognition: ${(e as Error).message}`));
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
    const line = `${String(n).padStart(4)}. ${englishEcho(e.name)} +${e.level}`;
    console.log(e.doubtful ? yellow(`${line}  ⚠ ${e.issues.join(" ")}`) : line);
  },
});
await engine.close();

console.log("");
if (result.stopReason === "error") {
  console.log(red(result.message ?? "Unknown error."));
  if (result.needsAdmin && isTTY) {
    const a = await ask("Restart as administrator? (y/n) ");
    if (/^y/i.test(a)) {
      relaunchAsAdmin();
      process.exit(0);
    }
  }
} else {
  console.log(green(result.message ?? "Done."));
  if (result.stopEcho) console.log(dim(`Stopped at: ${englishEcho(result.stopEcho.name)} +${result.stopEcho.level} (not imported).`));
}

if (n > 1) console.log(dim(`Speed: ${((lastAt - firstAt) / 1000 / (n - 1)).toFixed(2)} s per echo.`));

if (result.imported.length) {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, exportFileName());
  writeFileSync(file, JSON.stringify(buildExport(result.imported), null, 2));
  console.log(`\n${green(`${result.imported.length} echoes saved`)} to:\n  ${file}`);
  if (doubtful) console.log(yellow(`${doubtful} with uncertain readings: review them on the website.`));
  console.log("\nNext step: on the website, open the Echoes tab → \"Import file\" and pick that .json.");
}
await finish(result.imported.length ? 0 : 1);
}

main().catch(async (e) => {
  console.log(red(`Unexpected error: ${(e as Error).stack ?? e}`));
  await finish(1);
});
