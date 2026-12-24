// O1/O2: coherencia entre nombre y set según el catálogo (fallos de la importación real del usuario).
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

describe("O1: nombre corregido por el set (Fantasma:)", () => {
  it("«Fantasma: Constructo Guardia» con Resolución helada es «Constructo Guardia»", () => {
    const r = reconcileNameAndSet({ name: "Fantasma: Constructo Guardia", cost: 4, set: "Resolución helada", ranked: [], catalog });
    expect(r.name).toBe("Constructo Guardia");
    expect(r.set).toBe("Resolución helada");
    expect(r.issues[0]).toMatch(/^Nombre corregido por el set/);
  });
  it("y al revés: «Constructo Guardia» con Trueno vacío es el Fantasma", () => {
    const r = reconcileNameAndSet({ name: "Constructo Guardia", cost: 4, set: "Trueno vacío", ranked: [], catalog });
    expect(r.name).toBe("Fantasma: Constructo Guardia");
  });
  it("no toca un nombre cuyo set encaja", () => {
    const r = reconcileNameAndSet({ name: "Fantasma: Constructo Guardia", cost: 4, set: "Trueno vacío", ranked: [], catalog });
    expect(r).toEqual({ name: "Fantasma: Constructo Guardia", set: "Trueno vacío", issues: [] });
  });
});

describe("O2: set corregido por el catálogo", () => {
  const ranked = (...names: string[]) => names.map((name, i) => ({ name, distance: 10 + i * 5 }));
  it("una sola opción compatible: se usa con aviso", () => {
    const only = catalog.find((e) => e.name === "Polilla de Vacío")!;
    expect(only.sets).toHaveLength(1);
    const r = reconcileNameAndSet({ name: only.name, cost: 3, set: "Grieta fundida", ranked: ranked("Grieta fundida", only.sets[0]), catalog });
    expect(r.set).toBe(only.sets[0]);
    expect(r.issues[0]).toMatch(/Set corregido.*único posible/);
  });
  it("varias compatibles: la de menor distancia", () => {
    // «Saurio Viridblaze» admite Grieta fundida y Nubes iluminadas; el icono se parece más a Nubes.
    const r = reconcileNameAndSet({
      name: "Saurio Viridblaze",
      cost: 3,
      set: "Trueno vacío",
      ranked: ranked("Trueno vacío", "Nubes iluminadas", "Grieta fundida"),
      catalog,
    });
    expect(r.set).toBe("Nubes iluminadas");
    expect(r.issues[0]).toMatch(/el más parecido entre los posibles/);
  });
  it("sin icono y con un único set posible, se deduce con aviso", () => {
    const only = catalog.find((e) => e.name === "Polilla de Vacío")!;
    const r = reconcileNameAndSet({ name: only.name, cost: 3, set: null, ranked: [], catalog });
    expect(r.set).toBe(only.sets[0]);
    expect(r.issues[0]).toMatch(/No se vio el icono/);
  });
  it("sin icono y con varios sets posibles, se deja vacío", () => {
    expect(reconcileNameAndSet({ name: "Saurio Viridblaze", cost: 3, set: null, ranked: [], catalog }).set).toBeNull();
  });
});

describe("integración con capturas reales", () => {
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

  it("el nombre se corrige cuando solo su variante admite el set del icono", async () => {
    const cat = [
      { name: NAME, cost: 4, sets: ["Trueno vacío"] },
      { name: `Fantasma: ${NAME}`, cost: 4, sets: [SET] },
    ];
    const e = await recognizeEcho(img(), engine, { setMatcher, knownEchoNames: known.echoes, echoCatalog: cat });
    expect(e.name).toBe(`Fantasma: ${NAME}`);
    expect(e.set).toBe(SET);
    expect(e.doubtful).toBe(true);
    expect(e.issues.some((i) => /Nombre corregido por el set/.test(i))).toBe(true);
  }, 30_000);

  it("el set se corrige si el icono da uno imposible y no hay variante", async () => {
    const cat = [{ name: NAME, cost: 4, sets: ["Trueno vacío", "Resolución helada"] }];
    const e = await recognizeEcho(img(), engine, { setMatcher, knownEchoNames: known.echoes, echoCatalog: cat });
    expect(e.name).toBe(NAME);
    const ranked = setMatcher.rank(splitLevelAndSet(img()).icon!);
    expect(e.set).toBe(ranked.find((r) => cat[0].sets.includes(r.name))!.name);
    expect(e.issues.some((i) => /Set corregido/.test(i))).toBe(true);
  }, 30_000);

  it("un icono que no se encuentra se deduce del catálogo si solo hay un set posible", async () => {
    const im = img();
    // Borra la zona del icono del set (fondo negro).
    const s = im.height / 1080;
    for (let y = Math.round(188 * s); y < Math.round(236 * s); y++) {
      for (let x = Math.round(1386 * s); x < Math.round(1436 * s); x++) im.data.fill(0, (y * im.width + x) * 4, (y * im.width + x) * 4 + 3);
    }
    const cat = [{ name: NAME, cost: 4, sets: [SET] }];
    const e = await recognizeEcho(im, engine, { setMatcher, knownEchoNames: known.echoes, echoCatalog: cat });
    expect(e.set).toBe(SET);
    expect(e.issues.join(" ")).toMatch(/No se vio el icono|No se encontró el icono/);
  }, 30_000);
});
