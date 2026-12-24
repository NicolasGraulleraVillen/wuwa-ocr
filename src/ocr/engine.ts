// Motor de reconocimiento de texto. La lógica del OCR depende solo de la
// interfaz TextEngine, así que en los tests o en otra plataforma se puede
// cambiar Tesseract por otro motor.
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { createWorker, PSM, type Worker } from "tesseract.js";
import { encodePng, goldTextness, luminance, pad, prepareGray, trimColumns, type RgbaImage } from "./image.ts";

export type TextKind =
  /** Texto libre en el idioma del juego (nombres, etiquetas de estadísticas) */
  | "text"
  /** Un número con decimales y % opcional, p. ej. "7.9%" o "2280" */
  | "number"
  /** Texto en español de color dorado (nombre del echo, "En uso: ...") sobre arte de fondo */
  | "gold"
  /** Texto corto con dígitos y letras mayúsculas, p. ej. "+25" o "COST 4" */
  | "short";

export interface TextEngine {
  /** Reconoce una sola línea de texto claro sobre fondo oscuro. */
  readLine(img: RgbaImage, kind: TextKind): Promise<string>;
  close(): Promise<void>;
}

function langDir(pkg: string): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve(`${pkg}/package.json`)), "4.0.0_best_int");
}

export interface TesseractOptions {
  /** Idioma del juego (por defecto, español) */
  lang?: "es" | "en";
  /** Carpetas con spa.traineddata.gz y eng.traineddata.gz (por defecto, las de node_modules) */
  spaLangPath?: string;
  engLangPath?: string;
  /** Script del worker de Tesseract (para el programa empaquetado, donde no está en node_modules) */
  workerPath?: string;
  /** Workers de cada tipo (por defecto, según los núcleos del equipo) */
  workers?: number;
}

/** Reparte tareas entre varios workers: cada uno atiende una lectura a la vez. */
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

/** Workers de cada tipo: se dejan núcleos libres para el juego, que está abierto a la vez. */
export const defaultWorkers = (cores = availableParallelism()): number => Math.min(3, Math.max(1, Math.floor(cores / 3)));

/**
 * Tesseract con dos grupos de workers: el idioma del juego para texto y inglés con lista
 * blanca de dígitos para números (el modelo inglés lee mejor los dígitos de esta fuente).
 * Las líneas de un echo se leen en paralelo.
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
