// Juego en inglés. La captura es sintética (scripts/ocr/make-english-sample.py): la real en español
// con los textos repintados en inglés. No mide la precisión con la fuente del juego en inglés.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadSetIconMatcher } from "../../src/ocr/assets.ts";
import { createTesseractEngine } from "../../src/ocr/engine.ts";
import { decodePng } from "../../src/ocr/image.ts";
import { matchLabel } from "../../src/ocr/labels.ts";
import { loadNames } from "../../src/ocr/language.ts";
import { isSectionTitle, parseEquipped } from "../../src/ocr/readEcho.ts";
import { recognizeEcho } from "../../src/ocr/recognize.ts";

describe("juego en inglés", () => {
  it("entiende las etiquetas, el título de sección y «Equipped by»", () => {
    expect(matchLabel(">> Crit. DMG", "en")?.item.percent).toBe("CRIT_DAMAGE");
    expect(matchLabel("Glacio DMG Bonus", "en")?.item.element).toBe("GLACIO");
    expect(matchLabel("Resonance Liberation DMG Bonus", "en")?.item.percent).toBe("RESONANCE_LIBERATION_DMG_BONUS");
    expect(isSectionTitle("Echo Skill", "en")).toBe(true);
    expect(isSectionTitle("Resonance Skill DMG Bonus", "en")).toBe(false);
    expect(parseEquipped("Equipped by Jiyan", "en")).toBe("Jiyan");
    expect(parseEquipped("Jiyan Equipped", "en")).toBe("Jiyan");
  });

  it("lee la captura y devuelve los nombres en español, que es lo que importa la web", async () => {
    const engine = await createTesseractEngine({ lang: "en" });
    const names = loadNames("en");
    const img = decodePng(readFileSync(new URL("../../samples/ocr-en/synthetic_pavilion_25.png", import.meta.url)));
    const r = await recognizeEcho(img, engine, { setMatcher: loadSetIconMatcher(), lang: "en", translate: names, knownEchoNames: names.knownEchoNames, knownCharacters: names.knownCharacters, echoCatalog: names.echoCatalog });
    await engine.close();
    expect(r.issues).toEqual([]);
    expect(r).toMatchObject({ name: "Pabellón de los Mil Títeres", level: 25, cost: 4, set: "Canción de trazaplumas", equippedBy: "Suisui" });
    expect(r.main).toEqual({ stat: "CRIT_DAMAGE", value: 0.44 });
    expect(r.subs.map((s) => s.stat)).toEqual(["ATK_PERCENT", "BASIC_ATTACK_DMG_BONUS", "RESONANCE_SKILL_DMG_BONUS", "DEF", "CRIT_RATE"]);
  }, 60_000);
});
