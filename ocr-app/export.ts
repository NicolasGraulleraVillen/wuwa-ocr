// Format of the file the OCR saves: the same one the website exports (user data with
// schemaVersion), so it is imported with "Import file".
import type { ImportedEcho } from "../src/ocr/importer.ts";

/** Must match the data version the optimizer website imports. */
export const SCHEMA_VERSION = 1;

export interface OcrExport {
  schemaVersion: number;
  /** Tells the website the file comes from the OCR, so it merges instead of replacing. */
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

/** File name with the date, without characters Windows does not allow. */
export function exportFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `echoes-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}.json`;
}
