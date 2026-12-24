import { describe, expect, it } from "vitest";
import { buildExport, exportFileName, SCHEMA_VERSION } from "../ocr-app/export";
import type { ImportedEcho } from "../src/ocr/importer";

const echo: ImportedEcho = {
  instanceId: "ocr-1",
  name: "Pabellón de los Mil Títeres",
  equippedBy: "Suisui",
  doubtful: false,
  issues: [],
  setId: "33",
  cost: 4,
  level: 25,
  primaryMainStat: { stat: "CRIT_DAMAGE", value: 0.44 },
  secondaryMainStat: { stat: "ATK", value: 150 },
  subStats: [{ stat: "CRIT_RATE", value: 0.063 }],
};

describe("exportación del programa de OCR", () => {
  it("genera el formato que importa la web (esquema 1, origen wuwa-ocr)", () => {
    expect(SCHEMA_VERSION).toBe(1);
    const file = buildExport([echo], new Date("2026-12-22T10:00:00Z"));
    expect(file).toMatchObject({ schemaVersion: 1, source: "wuwa-ocr", builds: [] });
    expect(file.echoes).toEqual([echo]);
  });

  it("el nombre del fichero no tiene caracteres prohibidos en Windows", () => {
    expect(exportFileName(new Date(2026, 11, 22, 9, 5))).toBe("echoes-2026-12-22_0905.json");
  });
});
