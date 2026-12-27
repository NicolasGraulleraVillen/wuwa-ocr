import { describe, expect, it } from "vitest";
import { parseCost, parseEquipped, parseLevel, parseValue, pairStatRows, toStatRoll } from "../../src/ocr/readEcho.ts";
import { matchLabel, STAT_LABELS } from "../../src/ocr/labels.ts";

describe("parseValue", () => {
  it("reads percentages and flat values", () => {
    expect(parseValue("7.9%")).toEqual({ value: 0.079, isPercent: true });
    expect(parseValue("44.0%")).toEqual({ value: 0.44, isPercent: true });
    expect(parseValue("2280")).toEqual({ value: 2280, isPercent: false });
  });
  it("puts back a lost decimal point in percentages", () => {
    expect(parseValue("63%")).toEqual({ value: 0.063, isPercent: true });
    expect(parseValue("440%")).toEqual({ value: 0.44, isPercent: true });
  });
  it("rejects junk", () => {
    expect(parseValue("").value).toBeNull();
    expect(parseValue("7%").value).toBeNull();
    expect(parseValue("1.5").value).toBeNull();
  });
});

describe("level, cost and equipped", () => {
  it("level", () => {
    expect(parseLevel("+25")).toBe(25);
    expect(parseLevel("+0")).toBe(0);
    expect(parseLevel("+5 (")).toBe(5);
    expect(parseLevel("+99")).toBeNull();
  });
  it("cost", () => {
    expect(parseCost("COST 4")).toBe(4);
    expect(parseCost("COST 2")).toBeNull();
  });
  it("equipped by", () => {
    expect(parseEquipped("En uso: Guardacostas ————")).toBe("Guardacostas");
    expect(parseEquipped("En uso: Lucy")).toBe("Lucy");
    expect(parseEquipped("Inflige Daño Destrucción")).toBeNull();
  });
});

describe("labels", () => {
  it("tolerates icon junk and typos", () => {
    expect(matchLabel(">> Daño CRIT")?.item.text).toBe("Daño CRIT");
    expect(matchLabel("' Regen. de energia")?.item.text).toBe("Regen. de energía");
    expect(matchLabel("Bonif. de Habilidad de ' resonancia")?.item.text).toBe("Bonif. de Habilidad de resonancia");
    expect(matchLabel("Bonif. de Daño Espectro")?.item.element).toBe("SPECTRO");
  });
  it("% tells ATQ from ATQ%", () => {
    const atq = STAT_LABELS.find((l) => l.text === "ATQ")!;
    expect(toStatRoll(atq, 150, false)).toEqual({ stat: "ATK", value: 150 });
    expect(toStatRoll(atq, 0.079, true)).toEqual({ stat: "ATK_PERCENT", value: 0.079 });
  });
});

describe("pairStatRows", () => {
  it("joins two-line labels and stops at the next title", () => {
    const values = [{ start: 0, end: 20 }, { start: 45, end: 65 }, { start: 90, end: 110 }];
    const labels = [
      { start: 0, end: 20 },
      { start: 45, end: 65 },
      { start: 70, end: 90 }, // "resonancia" (continuation)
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
