import { snapName } from "../../src/ocr/recognize.ts";
// Nombre del echo con ayuda del coste leído (fallo visto en la importación real del usuario).
import { describe, expect, it } from "vitest";
import { pickEchoName } from "../../src/ocr/recognize.ts";
import echoList from "../../src/data/game/echoes.json" with { type: "json" };

const echoCatalog = echoList.echoes.map((e) => ({ name: e.name.es, cost: e.cost, sets: [] as string[] }));
const knownEchoNames = echoCatalog.map((e) => e.name);

describe("nombre del echo según el coste", () => {
  it("«León Neblinoso» leído en un echo de coste 1 es «León Neblinoso: Cabeza» o «Cuerpo», no el de coste 3", () => {
    const n = pickEchoName("León Neblinoso", 1, { knownEchoNames, echoCatalog });
    expect(n).toMatch(/^León Neblinoso: /);
  });
  it("«Saurio Viridblaze» de coste 1 es el Bebé", () => {
    expect(pickEchoName("Saurio Viridblaze", 1, { knownEchoNames, echoCatalog })).toBe("Saurio Viridblaze Bebé");
  });
  it("«Flotán» de coste 1 es una de sus partes, no el de coste 3; con el set se elige la que lo admite", () => {
    const cat = echoList.echoes.map((e) => ({ name: e.name.es, cost: e.cost, sets: e.sets.map(String) }));
    const known = cat.map((e) => e.name);
    expect(pickEchoName("Flotán", 1, { knownEchoNames: known, echoCatalog: cat })).toMatch(/^Flotán: /);
    // «Testa» es la única de coste 1 con el set 11.
    expect(pickEchoName("Flotán", 1, { knownEchoNames: known, echoCatalog: cat }, "11")).toBe("Flotán: Testa");
  });
  it("«León Neblinoso» de coste 1 con el título cortado nunca es el de coste 3", () => {
    for (const raw of ["León Neblinoso", "Leon Neblinoso", "León Neblin"]) {
      expect(pickEchoName(raw, 1, { knownEchoNames, echoCatalog }), raw).toMatch(/^León Neblinoso: (Cabeza|Cuerpo)$/);
    }
  });
  it("sin coste leído se usa la lista completa", () => {
    expect(pickEchoName("Polilla de Vacio", null, { knownEchoNames, echoCatalog })).toBe("Polilla de Vacío");
  });
});

describe("nombres muy cortos", () => {
  it("«Jué» se reconoce aunque el arte añada letras al final", () => {
    expect(snapName("Jue py", ["Jué", "Jefemico"])).toBe("Jué");
  });
});
