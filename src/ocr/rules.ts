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
  if (e.level === null) issues.push("Could not read the level.");
  if (e.cost === null) issues.push("Could not read the cost.");
  if (!e.main) issues.push("Could not read the main stat.");
  if (!e.secondary) issues.push("Could not read the fixed secondary stat.");
  if (e.level === null || e.cost === null) return issues;

  if (e.main) {
    const byLevel = primaryByLevel(e.cost, e.main.stat);
    if (!byLevel) {
      issues.push(`${e.main.stat} cannot be a main stat at cost ${e.cost}.`);
    } else {
      const expected = byLevel[e.level];
      if (!close(e.main.value, expected, true)) {
        issues.push(
          `Main stat ${e.main.stat} = ${e.main.value}, expected ${expected.toFixed(4)} at +${e.level}.`,
        );
      }
    }
  }
  if (e.secondary) {
    const sec = secondaryDef(e.cost);
    if (e.secondary.stat !== sec.stat) {
      issues.push(`The secondary stat at cost ${e.cost} must be ${sec.stat}, not ${e.secondary.stat}.`);
    } else {
      const expected = sec.byLevel[e.level];
      if (!close(e.secondary.value, expected, false)) {
        issues.push(`Secondary ${sec.stat} = ${e.secondary.value}, expected ~${Math.round(expected)} at +${e.level}.`);
      }
    }
  }

  const expectedSubs = subCountForLevel(e.level);
  if (e.subs.length !== expectedSubs) {
    issues.push(`Found ${e.subs.length} substats, but at +${e.level} there should be ${expectedSubs}.`);
  }
  const seen = new Set<string>();
  e.subs.forEach((s, i) => {
    if (!s) {
      issues.push(`Substat ${i + 1} is unreadable.`);
      return;
    }
    const allowed = SUB_VALUES[s.stat];
    if (!allowed) {
      issues.push(`${s.stat} cannot be a substat.`);
      return;
    }
    if (!allowed.some((v) => close(s.value, v, isPercentStat(s.stat)))) {
      issues.push(`Substat ${s.stat} = ${s.value} is not a possible value.`);
    }
    if (seen.has(s.stat)) issues.push(`Substat ${s.stat} is repeated.`);
    seen.add(s.stat);
  });
  return issues;
}
