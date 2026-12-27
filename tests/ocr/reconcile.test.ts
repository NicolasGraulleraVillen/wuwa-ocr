// Name and set must agree with the echo catalog.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import echoList from "../../src/data/game/echoes.json" with { type: "json" };
import sonataSets from "../../src/data/game/sonata-sets.json" with { type: "json" };
import { loadKnownNames, loadSetIconMatcher } from "../../src/ocr/assets.ts";
import { createTesseractEngine, type TextEngine } from "../../src/ocr/engine.ts";
import { decodePng, type RgbaImage } from "../../src/ocr/image.ts";
import { recognizeEcho } from "../../src/ocr/recognize.ts";
import { splitLevelAndSet } from "../../src/ocr/readEcho.ts";
import { reconcileNameAndSet } from "../../src/ocr/reconcile.ts";

const setName = new Map((sonataSets.sets as Array<{ id: number; name: { es: string } }>).map((s) => [s.id, s.name.es]));
const catalog = (echoList.echoes as Array<{ name: { es: string }; cost: number; sets: number[] }>).map((e) => ({
  name: e.name.es,
  cost: e.cost,
  sets: e.sets.map((id) => setName.get(id) ?? String(id)),
}));

describe("name corrected from the set (Fantasma:)", () => {
  it("\"Fantasma: Constructo Guardia\" with Resolución helada is \"Constructo Guardia\"", () => {
    const r = reconcileNameAndSet({ name: "Fantasma: Constructo Guardia", cost: 4, set: "Resolución helada", ranked: [], catalog });
    expect(r.name).toBe("Constructo Guardia");
    expect(r.set).toBe("Resolución helada");
    expect(r.issues[0]).toMatch(/^Name corrected from the set/);
  });
  it("and the other way round: \"Constructo Guardia\" with Trueno vacío is the Fantasma", () => {
    const r = reconcileNameAndSet({ name: "Constructo Guardia", cost: 4, set: "Trueno vacío", ranked: [], catalog });
    expect(r.name).toBe("Fantasma: Constructo Guardia");
  });
  it("leaves a name whose set fits untouched", () => {
    const r = reconcileNameAndSet({ name: "Fantasma: Constructo Guardia", cost: 4, set: "Trueno vacío", ranked: [], catalog });
    expect(r).toEqual({ name: "Fantasma: Constructo Guardia", set: "Trueno vacío", issues: [] });
  });
});

describe("set corrected from the catalog", () => {
  const ranked = (...names: string[]) => names.map((name, i) => ({ name, distance: 10 + i * 5 }));
  it("a single compatible option: used, with a warning", () => {
    const only = catalog.find((e) => e.name === "Polilla de Vacío")!;
    expect(only.sets).toHaveLength(1);
    const r = reconcileNameAndSet({ name: only.name, cost: 3, set: "Grieta fundida", ranked: ranked("Grieta fundida", only.sets[0]), catalog });
    expect(r.set).toBe(only.sets[0]);
    expect(r.issues[0]).toMatch(/Set corrected.*only possible/);
  });
  it("several compatible ones: the closest", () => {
    // "Saurio Viridblaze" allows Grieta fundida and Nubes iluminadas; the icon looks more like Nubes.
    const r = reconcileNameAndSet({
      name: "Saurio Viridblaze",
      cost: 3,
      set: "Trueno vacío",
      ranked: ranked("Trueno vacío", "Nubes iluminadas", "Grieta fundida"),
      catalog,
    });
    expect(r.set).toBe("Nubes iluminadas");
    expect(r.issues[0]).toMatch(/closest among the possible/);
  });
  it("no icon and a single possible set: assumed, with a warning", () => {
    const only = catalog.find((e) => e.name === "Polilla de Vacío")!;
    const r = reconcileNameAndSet({ name: only.name, cost: 3, set: null, ranked: [], catalog });
    expect(r.set).toBe(only.sets[0]);
    expect(r.issues[0]).toMatch(/Set icon not visible/);
  });
  it("no icon and several possible sets: left empty", () => {
    expect(reconcileNameAndSet({ name: "Saurio Viridblaze", cost: 3, set: null, ranked: [], catalog }).set).toBeNull();
  });
});

describe("integration with real captures", () => {
  let engine: TextEngine;
  beforeAll(async () => {
    engine = await createTesseractEngine();
  }, 60_000);
  afterAll(async () => {
    await engine?.close();
  });
  const img = (): RgbaImage => decodePng(readFileSync(new URL("../../samples/ocr/echo_cost4_pabellon_25.png", import.meta.url)));
  const known = loadKnownNames();
  const setMatcher = loadSetIconMatcher();
  const NAME = "Pabellón de los Mil Títeres";
  const SET = "Canción de trazaplumas";

  it("the name is corrected when only its variant allows the icon's set", async () => {
    const cat = [
      { name: NAME, cost: 4, sets: ["Trueno vacío"] },
      { name: `Fantasma: ${NAME}`, cost: 4, sets: [SET] },
    ];
    const e = await recognizeEcho(img(), engine, { setMatcher, knownEchoNames: known.echoes, echoCatalog: cat });
    expect(e.name).toBe(`Fantasma: ${NAME}`);
    expect(e.set).toBe(SET);
    expect(e.doubtful).toBe(true);
    expect(e.issues.some((i) => /Name corrected from the set/.test(i))).toBe(true);
  }, 30_000);

  it("the set is corrected when the icon gives an impossible one and there is no variant", async () => {
    const cat = [{ name: NAME, cost: 4, sets: ["Trueno vacío", "Resolución helada"] }];
    const e = await recognizeEcho(img(), engine, { setMatcher, knownEchoNames: known.echoes, echoCatalog: cat });
    expect(e.name).toBe(NAME);
    const ranked = setMatcher.rank(splitLevelAndSet(img()).icon!);
    expect(e.set).toBe(ranked.find((r) => cat[0].sets.includes(r.name))!.name);
    expect(e.issues.some((i) => /Set corrected/.test(i))).toBe(true);
  }, 30_000);

  it("an icon that is not found is deduced from the catalog if only one set is possible", async () => {
    const im = img();
    // Erase the set icon area (black background).
    const s = im.height / 1080;
    for (let y = Math.round(188 * s); y < Math.round(236 * s); y++) {
      for (let x = Math.round(1386 * s); x < Math.round(1436 * s); x++) im.data.fill(0, (y * im.width + x) * 4, (y * im.width + x) * 4 + 3);
    }
    const cat = [{ name: NAME, cost: 4, sets: [SET] }];
    const e = await recognizeEcho(im, engine, { setMatcher, knownEchoNames: known.echoes, echoCatalog: cat });
    expect(e.set).toBe(SET);
    expect(e.issues.join(" ")).toMatch(/Set icon not (visible|found)/);
  }, 30_000);
});
