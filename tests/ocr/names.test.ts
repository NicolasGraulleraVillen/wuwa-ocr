import { snapName } from "../../src/ocr/recognize.ts";
// Echo names with help from the cost that was read.
import { describe, expect, it } from "vitest";
import { pickEchoName } from "../../src/ocr/recognize.ts";
import echoList from "../../src/data/game/echoes.json" with { type: "json" };

const echoCatalog = echoList.echoes.map((e) => ({ name: e.name.es, cost: e.cost, sets: [] as string[] }));
const knownEchoNames = echoCatalog.map((e) => e.name);

describe("echo name by cost", () => {
  it("\"León Neblinoso\" read on a cost 1 echo is \"León Neblinoso: Cabeza\" or \"Cuerpo\", not the cost 3 one", () => {
    const n = pickEchoName("León Neblinoso", 1, { knownEchoNames, echoCatalog });
    expect(n).toMatch(/^León Neblinoso: /);
  });
  it("\"Saurio Viridblaze\" at cost 1 is the Bebé", () => {
    expect(pickEchoName("Saurio Viridblaze", 1, { knownEchoNames, echoCatalog })).toBe("Saurio Viridblaze Bebé");
  });
  it("\"Flotán\" at cost 1 is one of its parts, not the cost 3 one; the set picks the one that allows it", () => {
    const cat = echoList.echoes.map((e) => ({ name: e.name.es, cost: e.cost, sets: e.sets.map(String) }));
    const known = cat.map((e) => e.name);
    expect(pickEchoName("Flotán", 1, { knownEchoNames: known, echoCatalog: cat })).toMatch(/^Flotán: /);
    // "Testa" is the only cost 1 one with set 11.
    expect(pickEchoName("Flotán", 1, { knownEchoNames: known, echoCatalog: cat }, "11")).toBe("Flotán: Testa");
  });
  it("\"León Neblinoso\" at cost 1 with a cut-off title is never the cost 3 one", () => {
    for (const raw of ["León Neblinoso", "Leon Neblinoso", "León Neblin"]) {
      expect(pickEchoName(raw, 1, { knownEchoNames, echoCatalog }), raw).toMatch(/^León Neblinoso: (Cabeza|Cuerpo)$/);
    }
  });
  it("without a cost the whole list is used", () => {
    expect(pickEchoName("Polilla de Vacio", null, { knownEchoNames, echoCatalog })).toBe("Polilla de Vacío");
  });
});

describe("very short names", () => {
  it("\"Jué\" is recognised even when the art adds letters at the end", () => {
    expect(snapName("Jue py", ["Jué", "Jefemico"])).toBe("Jué");
  });
});
