// Motor de reconocimiento de texto. La lógica del OCR depende solo de la
// interfaz TextEngine, así que en los tests o en otra plataforma se puede
// cambiar Tesseract por otro motor.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createWorker, PSM, type Worker } from "tesseract.js";
import { encodePng, goldTextness, luminance, pad, prepareGray, trimColumns, type RgbaImage } from "./image.ts";

export type TextKind =
  /** Texto libre en español (nombres, etiquetas de estadísticas) */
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
  /** Carpetas con spa.traineddata.gz y eng.traineddata.gz (por defecto, las de node_modules) */
  spaLangPath?: string;
  engLangPath?: string;
  /** Script del worker de Tesseract (para el programa empaquetado, donde no está en node_modules) */
  workerPath?: string;
}

/**
 * Tesseract con dos workers: español para texto y inglés con lista blanca de
 * dígitos para números (el modelo inglés lee mejor los dígitos de esta fuente).
 */
export async function createTesseractEngine(opts: TesseractOptions = {}): Promise<TextEngine> {
  const common = { gzip: true, cacheMethod: "none" as const, ...(opts.workerPath ? { workerPath: opts.workerPath } : {}) };
  const spa: Worker = await createWorker("spa", 1, {
    ...common,
    langPath: opts.spaLangPath ?? langDir("@tesseract.js-data/spa"),
  });
  const num: Worker = await createWorker("eng", 1, {
    ...common,
    langPath: opts.engLangPath ?? langDir("@tesseract.js-data/eng"),
  });
  await spa.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  await num.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  let numMode: "number" | "short" | null = null;

  return {
    async readLine(img, kind) {
      const textness = kind === "gold" ? goldTextness : luminance;
      const trimmed = trimColumns(img, textness, kind === "gold" ? 120 : 170);
      const prepared = encodePng(pad(prepareGray(trimmed, 3, textness), 12));
      if (kind === "text" || kind === "gold") {
        const { data } = await spa.recognize(prepared);
        return data.text.trim();
      }
      if (numMode !== kind) {
        await num.setParameters({
          tessedit_char_whitelist: kind === "number" ? "0123456789.%" : "+0123456789COST ",
        });
        numMode = kind;
      }
      const { data } = await num.recognize(prepared);
      return data.text.trim();
    },
    async close() {
      await Promise.all([spa.terminate(), num.terminate()]);
    },
  };
}
