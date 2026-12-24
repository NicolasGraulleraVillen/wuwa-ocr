// Formato del fichero que guarda el programa de OCR: el mismo que exporta la web
// (datos de usuario con schemaVersion), así que se importa con «Importar fichero».
import type { ImportedEcho } from "../src/ocr/importer.ts";

/** Debe coincidir con la versión de datos que importa la web del optimizer. */
export const SCHEMA_VERSION = 1;

export interface OcrExport {
  schemaVersion: number;
  /** Para que la web sepa que viene del OCR y pueda fusionar en vez de sustituir. */
  source: "wuwa-ocr";
  exportedAt: string;
  echoes: ImportedEcho[];
  builds: [];
  characterSettings: Record<string, never>;
  roster: Record<string, never>;
  weaponRanks: Record<string, never>;
}

export function buildExport(echoes: ImportedEcho[], now = new Date()): OcrExport {
  return {
    schemaVersion: SCHEMA_VERSION,
    source: "wuwa-ocr",
    exportedAt: now.toISOString(),
    echoes,
    builds: [],
    characterSettings: {},
    roster: {},
    weaponRanks: {},
  };
}

/** Nombre de fichero con fecha, sin caracteres que Windows no admite. */
export function exportFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `echoes-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}.json`;
}
