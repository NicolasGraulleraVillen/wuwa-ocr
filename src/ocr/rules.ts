// Reglas de echoes 5★ para validar lecturas del OCR (criterio A4).
// Los valores salen de src/data/game/echo-stats.json (datamine 3.7 + tabla
// oficial KR de subestadísticas), los mismos datos que usa el optimizer.
import type { StatRoll, StatType } from "../domain/models/stat.ts";
import echoStats from "../data/game/echo-stats.json" with { type: "json" };

export type Cost = 1 | 3 | 4;

interface MainDef {
  stat: StatType;
  element?: string;
  byLevel: number[];
}

const mains = echoStats.mainStats as unknown as Record<string, { primary: MainDef[]; secondary: MainDef }>;

/** Valores del main primario por nivel (byLevel[n] = valor a +n). */
export function primaryByLevel(cost: Cost, stat: StatType): number[] | null {
  return mains[cost]?.primary.find((m) => m.stat === stat)?.byLevel ?? null;
}

function secondaryDef(cost: Cost): MainDef {
  return mains[cost].secondary;
}

/** Valores posibles de cada sub stat. */
const SUB_VALUES: Partial<Record<StatType, readonly number[]>> = Object.fromEntries(
  (echoStats.subStats as Array<{ stat: StatType; values: number[] }>).map((s) => [s.stat, s.values]),
);

const subCountForLevel = (level: number) => Math.floor(level / 5);

const isPercentStat = (s: StatType) => !["HP", "ATK", "DEF"].includes(s);

/** Tolerancia: el juego muestra % con un decimal y planos sin decimales. */
function close(a: number, b: number, percent: boolean): boolean {
  return Math.abs(a - b) <= (percent ? 0.0006 : 1.01);
}

export interface EchoToValidate {
  level: number | null;
  cost: Cost | null;
  main: StatRoll | null;
  secondary: StatRoll | null;
  subs: Array<StatRoll | null>;
}

/** Devuelve la lista de problemas (vacía si todo cuadra). */
export function validateEcho(e: EchoToValidate): string[] {
  const issues: string[] = [];
  if (e.level === null) issues.push("No se pudo leer el nivel.");
  if (e.cost === null) issues.push("No se pudo leer el coste.");
  if (!e.main) issues.push("No se pudo leer la estadística principal.");
  if (!e.secondary) issues.push("No se pudo leer la estadística secundaria fija.");
  if (e.level === null || e.cost === null) return issues;

  if (e.main) {
    const byLevel = primaryByLevel(e.cost, e.main.stat);
    if (!byLevel) {
      issues.push(`${e.main.stat} no puede ser estadística principal en coste ${e.cost}.`);
    } else {
      const expected = byLevel[e.level];
      if (!close(e.main.value, expected, true)) {
        issues.push(
          `Principal ${e.main.stat} = ${e.main.value}, esperado ${expected.toFixed(4)} a +${e.level}.`,
        );
      }
    }
  }
  if (e.secondary) {
    const sec = secondaryDef(e.cost);
    if (e.secondary.stat !== sec.stat) {
      issues.push(`La secundaria de coste ${e.cost} debe ser ${sec.stat}, no ${e.secondary.stat}.`);
    } else {
      const expected = sec.byLevel[e.level];
      if (!close(e.secondary.value, expected, false)) {
        issues.push(`Secundaria ${sec.stat} = ${e.secondary.value}, esperado ~${Math.round(expected)} a +${e.level}.`);
      }
    }
  }

  const expectedSubs = subCountForLevel(e.level);
  if (e.subs.length !== expectedSubs) {
    issues.push(`Hay ${e.subs.length} subestadísticas y a +${e.level} deberían ser ${expectedSubs}.`);
  }
  const seen = new Set<string>();
  e.subs.forEach((s, i) => {
    if (!s) {
      issues.push(`Subestadística ${i + 1} ilegible.`);
      return;
    }
    const allowed = SUB_VALUES[s.stat];
    if (!allowed) {
      issues.push(`${s.stat} no puede ser subestadística.`);
      return;
    }
    if (!allowed.some((v) => close(s.value, v, isPercentStat(s.stat)))) {
      issues.push(`Subestadística ${s.stat} = ${s.value} no es un valor posible.`);
    }
    if (seen.has(s.stat)) issues.push(`Subestadística ${s.stat} repetida.`);
    seen.add(s.stat);
  });
  return issues;
}
