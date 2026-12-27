// OCR entry point: finds the game, walks through the echoes and returns the result
// ready to be saved.
import type { EchoInstance } from "../domain/models/echo.ts";
import sonataSets from "../data/game/sonata-sets.json" with { type: "json" };
import { loadSetIconMatcher } from "./assets.ts";
import { loadNames, type GameLang } from "./language.ts";
import { createTesseractEngine, type TextEngine } from "./engine.ts";
import type { OcrEcho } from "./recognize.ts";
import { recognizeEcho } from "./recognize.ts";
import { scanEchoes, type ScanDriver, type ScanResult } from "./scanner.ts";
import { cropRel, type RgbaImage } from "./image.ts";
import { DETAIL } from "./layout.ts";

/** Imported echo: the inventory model plus what the screen shows. */
export interface ImportedEcho extends EchoInstance {
  name: string;
  equippedBy: string | null;
  /** true when a reading does not match the game data: the user should review it */
  doubtful: boolean;
  issues: string[];
}

export interface ImportResult extends ScanResult {
  imported: ImportedEcho[];
  /** The game runs as administrator and this program does not: it must be run as administrator */
  needsAdmin?: boolean;
}

export interface GameDriver extends ScanDriver {
  findGame(): Promise<{ width: number; height: number } | null>;
  focusGame(): Promise<void>;
  gameInForeground?(): Promise<{ ok: boolean; other?: string }>;
  elevation?(): Promise<{ self: string; game: string }>;
  close(): void;
}

const ADMIN_MESSAGE =
  "The game is running as administrator (usually because the launcher opens it that way) and Windows does not let another program click on it without the same permissions. Run this program as administrator (right click → Run as administrator) and try again.";

export interface ImportOptions {
  /** Game language (default: Spanish) */
  lang?: GameLang;
  signal?: AbortSignal;
  onStatus?(text: string): void;
  onEcho?(echo: ImportedEcho, index: number): void;
  /** Default: the Windows driver */
  driver?: GameDriver;
  engine?: TextEngine;
  /** Detailed log of every step */
  log?(text: string): void;
  /** Key captures for troubleshooting (first one, where it stops, unrecognised screen) */
  onCapture?(label: string, img: RgbaImage): void;
  /** Also import echoes that are not +25 (by default it stops at the first one) */
  includeLowLevel?: boolean;
  /** Seconds to wait for the game to come to the foreground */
  focusTimeoutSec?: number;
}

const setIdByName = new Map(
  (sonataSets.sets as Array<{ id: number; name: { es: string } }>).map((s) => [s.name.es, String(s.id)]),
);

function toImported(e: OcrEcho, index: number): ImportedEcho {
  const issues = [...e.issues];
  const setId = e.set ? setIdByName.get(e.set) : undefined;
  if (!setId) issues.push("Unknown set.");
  return {
    instanceId: `ocr-${Date.now().toString(36)}-${index}`,
    setId: setId ?? "",
    cost: e.cost ?? 1,
    level: e.level ?? 0,
    primaryMainStat: e.main ?? { stat: "ATK", value: 0 },
    secondaryMainStat: e.secondary ?? { stat: "ATK", value: 0 },
    subStats: e.subs,
    name: e.name,
    equippedBy: e.equippedBy,
    doubtful: issues.length > 0,
    issues,
  };
}

const fail = (message: string): ImportResult => ({ echoes: [], imported: [], stopReason: "error", message });

export async function importEchoesFromGame(opts: ImportOptions = {}): Promise<ImportResult> {
  const log = (t: string) => opts.log?.(t);
  const say = (t: string) => {
    log(t);
    opts.onStatus?.(t);
  };
  say("Starting the OCR…");
  let driver: GameDriver;
  try {
    driver = opts.driver ?? (await (await import("./platform/windows.ts")).createWindowsDriver());
  } catch (e) {
    log(`Could not start the Windows helper: ${(e as Error).stack ?? e}`);
    return fail(`Could not start screen and mouse control (PowerShell): ${(e as Error).message}`);
  }
  let engine: TextEngine | null = null;
  try {
    engine = opts.engine ?? (await createTesseractEngine({ lang: opts.lang }));
    const ocr = engine;
    const lang = opts.lang ?? "es";
    const names = loadNames(lang);
    const setMatcher = loadSetIconMatcher();

    const game = await driver.findGame();
    log(`Game window: ${game ? `${game.width}x${game.height}` : "not found"}`);
    if (!game) return fail("Wuthering Waves window not found. Open the game on the Echoes screen and try again.");
    if (Math.abs(game.width / game.height - 16 / 9) > 0.02) {
      return fail(`The game is at ${game.width}x${game.height}; the OCR needs a 16:9 resolution (e.g. 1920x1080).`);
    }

    // If the game runs as administrator and we do not, Windows silently drops our
    // clicks: warn before starting.
    const elev = await driver.elevation?.();
    if (elev) {
      log(`Administrator rights: this program=${elev.self}, game=${elev.game}`);
      if (elev.game === "yes" && elev.self !== "yes") return { ...fail(ADMIN_MESSAGE), needsAdmin: true };
    }

    // Bring the game to the front and wait for it: never click on another window.
    say("Switching to the game…");
    await driver.focusGame();
    if (driver.gameInForeground) {
      const deadline = Date.now() + (opts.focusTimeoutSec ?? 20) * 1000;
      let f = await driver.gameInForeground();
      if (!f.ok) say("Click on the game window to start (Esc or F8 to cancel).");
      while (!f.ok) {
        if (opts.signal?.aborted || (await driver.cancelRequested?.())) return fail("Cancelled before starting.");
        if (Date.now() > deadline) {
          log(`The game never came to the foreground; in front: ${f.other ?? "?"}`);
          return fail(`The game did not come to the foreground${f.other ? ` (in front: ${f.other})` : ""}. Open the game, leave the Echoes screen visible and try again.`);
        }
        await driver.sleep(250);
        f = await driver.gameInForeground();
      }
    }
    log("The game is in the foreground.");
    await driver.sleep(600);

    // Make sure the Echoes screen is visible before clicking anything.
    const first = await driver.capture();
    const costText = await ocr.readLine(cropRel(first, DETAIL.cost), "short");
    log(`Screen check: cost area = "${costText}"`);
    if (!/COST/i.test(costText.replace(/\s/g, ""))) {
      opts.onCapture?.("screen-not-recognized", first);
      return fail("The Echoes screen is not visible in the game (no \"COST\" on the right panel). Open Echoes with an echo selected, in 16:9, fullscreen or borderless, and try again.");
    }

    say("Reading echoes… press Esc or F8 to cancel at any time.");
    const imported: ImportedEcho[] = [];
    const result = await scanEchoes(driver, {
      signal: opts.signal,
      includeLowLevel: opts.includeLowLevel,
      onStatus: opts.onStatus,
      log,
      onCapture: opts.onCapture,
      recognize: (img) => recognizeEcho(img, ocr, { setMatcher, lang, translate: names, knownEchoNames: names.knownEchoNames, knownCharacters: names.knownCharacters, echoCatalog: names.echoCatalog }),
      onEcho: (e, i) => {
        const imp = toImported(e, i);
        imported.push(imp);
        opts.onEcho?.(imp, i);
      },
    });
    const doubtful = imported.filter((e) => e.doubtful).length;
    const summary = `${imported.length} echoes read${doubtful ? `, ${doubtful} to review` : ""}.`;
    log(`End: ${result.stopReason} · ${result.message} · ${summary}`);
    if (result.clicksIgnored && elev?.self !== "yes") {
      // The clicks did not arrive: almost always a permissions problem.
      return { ...result, imported, needsAdmin: true, message: `${ADMIN_MESSAGE} ${summary}` };
    }
    return { ...result, imported, message: `${result.message} ${summary}` };
  } catch (e) {
    log(`Error: ${(e as Error).stack ?? e}`);
    return fail(`Unexpected OCR error: ${(e as Error).message}`);
  } finally {
    driver.close();
    if (!opts.engine) await engine?.close();
  }
}
