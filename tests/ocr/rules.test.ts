import { describe, expect, it } from "vitest";
import { primaryByLevel, validateEcho } from "../../src/ocr/rules.ts";

const ok = {
  level: 25,
  cost: 4 as const,
  main: { stat: "CRIT_DAMAGE" as const, value: 0.44 },
  secondary: { stat: "ATK" as const, value: 150 },
  subs: [
    { stat: "ATK_PERCENT" as const, value: 0.079 },
    { stat: "BASIC_ATTACK_DMG_BONUS" as const, value: 0.079 },
    { stat: "RESONANCE_SKILL_DMG_BONUS" as const, value: 0.079 },
    { stat: "DEF" as const, value: 60 },
    { stat: "CRIT_RATE" as const, value: 0.063 },
  ],
};

describe("validateEcho (A4)", () => {
  it("acepta un echo correcto", () => {
    expect(validateEcho(ok)).toEqual([]);
  });
  it("usa el main por nivel de los datos (muestras +0 y +5)", () => {
    expect(primaryByLevel(4, "CRIT_RATE")![5]).toBeCloseTo(0.0792, 4);
    expect(validateEcho({ level: 5, cost: 4, main: { stat: "CRIT_RATE", value: 0.079 }, secondary: { stat: "ATK", value: 54 }, subs: [{ stat: "HEAVY_ATTACK_DMG_BONUS", value: 0.094 }] })).toEqual([]);
    expect(validateEcho({ level: 0, cost: 4, main: { stat: "CRIT_RATE", value: 0.044 }, secondary: { stat: "ATK", value: 30 }, subs: [] })).toEqual([]);
  });
  it("marca un sub con valor imposible", () => {
    const bad = { ...ok, subs: [...ok.subs.slice(0, 4), { stat: "CRIT_RATE" as const, value: 0.63 }] };
    expect(validateEcho(bad).join()).toMatch(/not a possible value/);
  });
  it("marca un main que no corresponde al coste", () => {
    expect(validateEcho({ ...ok, cost: 1 }).join()).toMatch(/cannot be a main stat/);
  });
  it("marca un main con valor incorrecto para el nivel", () => {
    expect(validateEcho({ ...ok, main: { stat: "CRIT_DAMAGE", value: 0.4 } }).join()).toMatch(/expected/);
  });
  it("marca número de subs incorrecto, repetidos y daño elemental como sub", () => {
    expect(validateEcho({ ...ok, subs: ok.subs.slice(0, 3) }).join()).toMatch(/should be 5/);
    expect(validateEcho({ ...ok, subs: [...ok.subs.slice(0, 4), { stat: "DEF", value: 50 }] }).join()).toMatch(/repeated/);
    expect(validateEcho({ ...ok, subs: [...ok.subs.slice(0, 4), { stat: "ELEMENTAL_DMG", value: 0.1, element: "AERO" }] }).join()).toMatch(/cannot be a substat/);
  });
  it("marca lecturas que faltan", () => {
    expect(validateEcho({ ...ok, main: null, subs: [...ok.subs.slice(0, 4), null] }).length).toBe(2);
  });
});
