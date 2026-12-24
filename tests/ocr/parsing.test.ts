import { describe, expect, it } from "vitest";
import { parseCost, parseEquipped, parseLevel, parseValue, pairStatRows, toStatRoll } from "../../src/ocr/readEcho.ts";
import { matchLabel, STAT_LABELS } from "../../src/ocr/labels.ts";

describe("parseValue", () => {
  it("lee porcentajes y planos", () => {
    expect(parseValue("7.9%")).toEqual({ value: 0.079, isPercent: true });
    expect(parseValue("44.0%")).toEqual({ value: 0.44, isPercent: true });
    expect(parseValue("2280")).toEqual({ value: 2280, isPercent: false });
  });
  it("recoloca el punto decimal perdido en porcentajes", () => {
    expect(parseValue("63%")).toEqual({ value: 0.063, isPercent: true });
    expect(parseValue("440%")).toEqual({ value: 0.44, isPercent: true });
  });
  it("rechaza basura", () => {
    expect(parseValue("").value).toBeNull();
    expect(parseValue("7%").value).toBeNull();
    expect(parseValue("1.5").value).toBeNull();
  });
});

describe("nivel, coste y equipado", () => {
  it("nivel", () => {
    expect(parseLevel("+25")).toBe(25);
    expect(parseLevel("+0")).toBe(0);
    expect(parseLevel("+5 (")).toBe(5);
    expect(parseLevel("+99")).toBeNull();
  });
  it("coste", () => {
    expect(parseCost("COST 4")).toBe(4);
    expect(parseCost("COST 2")).toBeNull();
  });
  it("En uso", () => {
    expect(parseEquipped("En uso: Guardacostas ————")).toBe("Guardacostas");
    expect(parseEquipped("En uso: Lucy")).toBe("Lucy");
    expect(parseEquipped("Inflige Daño Destrucción")).toBeNull();
  });
});

describe("etiquetas", () => {
  it("tolera basura del icono y erratas", () => {
    expect(matchLabel(">> Daño CRIT")?.item.text).toBe("Daño CRIT");
    expect(matchLabel("' Regen. de energia")?.item.text).toBe("Regen. de energía");
    expect(matchLabel("Bonif. de Habilidad de ' resonancia")?.item.text).toBe("Bonif. de Habilidad de resonancia");
    expect(matchLabel("Bonif. de Daño Espectro")?.item.element).toBe("SPECTRO");
  });
  it("% decide entre ATQ y ATQ%", () => {
    const atq = STAT_LABELS.find((l) => l.text === "ATQ")!;
    expect(toStatRoll(atq, 150, false)).toEqual({ stat: "ATK", value: 150 });
    expect(toStatRoll(atq, 0.079, true)).toEqual({ stat: "ATK_PERCENT", value: 0.079 });
  });
});

describe("pairStatRows", () => {
  it("une etiquetas de dos líneas y para en el título siguiente", () => {
    const values = [{ start: 0, end: 20 }, { start: 45, end: 65 }, { start: 90, end: 110 }];
    const labels = [
      { start: 0, end: 20 },
      { start: 45, end: 65 },
      { start: 70, end: 90 }, // "resonancia" (continuación)
      { start: 92, end: 110 },
      { start: 160, end: 180 }, // "Habilidad de Eco"
      { start: 200, end: 220 },
    ];
    const pairs = pairStatRows(values, labels, 20);
    expect(pairs).toHaveLength(3);
    expect(pairs[1].labels).toHaveLength(2);
    expect(pairs[2].labels).toHaveLength(1);
  });
});
