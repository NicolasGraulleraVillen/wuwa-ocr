// Text recognition engine. The OCR logic only depends on the TextEngine interface,
// so tests or another platform can swap Tesseract for a different engine.
//
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { createWorker, PSM, type Worker } from "tesseract.js";
import { encodePng, goldTextness, luminance, pad, prepareGray, trimColumns, type RgbaImage } from "./image.ts";

export type TextKind =
  /** Free text in the game's language (names, stat labels) */
  | "text"
  /** A number with optional decimals and %, e.g. "7.9%" or "2280" */
  | "number"
  /** Gold text (echo name, "Equipped by ...") over background art */
  | "gold"
  /** Short text with digits and capital letters, e.g. "+25" or "COST 4" */
  | "short";

export interface TextEngine {
  /** Reads a single line of light text on a dark background. */
  readLine(img: RgbaImage, kind: TextKind): Promise<string>;
  close(): Promise<void>;
}

function langDir(pkg: string): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve(`${pkg}/package.json`)), "4.0.0_best_int");
}

export interface TesseractOptions {
  /** Game language (default: Spanish) */
  lang?: "es" | "en";
  /** Folders with spa.traineddata.gz and eng.traineddata.gz (default: the ones in node_modules) */
  spaLangPath?: string;
  engLangPath?: string;
  /** Tesseract worker script (for the packaged program, where it is not in node_modules) */
  workerPath?: string;
  /** Workers of each kind (default: based on the number of cores) */
  workers?: number;
}

/** Spreads tasks over several workers: each one handles one read at a time. */
function pool<T>(items: T[]): <R>(task: (item: T) => Promise<R>) => Promise<R> {
  const free = [...items];
  const waiting: Array<(item: T) => void> = [];
  return async (task) => {
    const item = free.pop() ?? (await new Promise<T>((r) => waiting.push(r)));
    try {
      return await task(item);
    } finally {
      const next = waiting.shift();
      if (next) next(item);
      else free.push(item);
    }
  };
}

/** Workers of each kind: some cores are left free for the game, which is running too. */
export const defaultWorkers = (cores = availableParallelism()): number => Math.min(3, Math.max(1, Math.floor(cores / 3)));

/**
 * Tesseract with two groups of workers: the game's language for text, and English with a
 * digit whitelist for numbers (the English model reads this font's digits better).
 * The lines of an echo are read in parallel.
 */
export async function createTesseractEngine(opts: TesseractOptions = {}): Promise<TextEngine> {
  const common = { gzip: true, cacheMethod: "none" as const, ...(opts.workerPath ? { workerPath: opts.workerPath } : {}) };
  const english = opts.lang === "en";
  const count = opts.workers ?? defaultWorkers();
  const create = async (lang: string, langPath: string): Promise<Worker> => {
    const w = await createWorker(lang, 1, { ...common, langPath });
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
    return w;
  };
  const engPath = () => opts.engLangPath ?? langDir("@tesseract.js-data/eng");
  const many = <T>(make: () => Promise<T>) => Promise.all(Array.from({ length: count }, make));
  const txt = await many(() => (english ? create("eng", engPath()) : create("spa", opts.spaLangPath ?? langDir("@tesseract.js-data/spa"))));
  const num = await many(async () => ({ worker: await create("eng", engPath()), mode: null as "number" | "short" | null }));
  const withTxt = pool(txt);
  const withNum = pool(num);

  return {
    async readLine(img, kind) {
      const textness = kind === "gold" ? goldTextness : luminance;
      const trimmed = trimColumns(img, textness, kind === "gold" ? 120 : 170);
      const prepared = encodePng(pad(prepareGray(trimmed, 3, textness), 12));
      if (kind === "text" || kind === "gold") {
        return withTxt(async (w) => (await w.recognize(prepared)).data.text.trim());
      }
      return withNum(async (n) => {
        if (n.mode !== kind) {
          await n.worker.setParameters({
            tessedit_char_whitelist: kind === "number" ? "0123456789.%" : "+0123456789COST ",
          });
          n.mode = kind;
        }
        return (await n.worker.recognize(prepared)).data.text.trim();
      });
    },
    async close() {
      await Promise.all([...txt, ...num.map((n) => n.worker)].map((w) => w.terminate()));
    },
  };
}
