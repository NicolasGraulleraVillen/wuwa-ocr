// Maps the game's stat labels to StatType, with fuzzy matching to tolerate
// OCR mistakes.
import type { Element, StatType } from "../domain/models/stat.ts";

import type { GameLang } from "./language.ts";

export interface LabelDef {
  /** Text exactly as the game shows it */
  text: string;
  /** Stat when the value is flat (no %) */
  flat?: StatType;
  /** Stat when the value has a % */
  percent?: StatType;
  element?: Element;
}

/** Element names in the Spanish client. "Gelio" is accepted as an alias of Glacio. */
const ELEMENTS: Array<[string, Element]> = [
  ["Aero", "AERO"],
  ["Electro", "ELECTRO"],
  ["Fusión", "FUSION"],
  ["Glacio", "GLACIO"],
  ["Gelio", "GLACIO"],
  ["Destrucción", "HAVOC"],
  ["Espectro", "SPECTRO"],
];

export const STAT_LABELS: LabelDef[] = [
  { text: "PS", flat: "HP", percent: "HP_PERCENT" },
  { text: "ATQ", flat: "ATK", percent: "ATK_PERCENT" },
  { text: "DEF", flat: "DEF", percent: "DEF_PERCENT" },
  { text: "Prob. CRIT", percent: "CRIT_RATE" },
  { text: "Daño CRIT", percent: "CRIT_DAMAGE" },
  { text: "Regen. de energía", percent: "ENERGY_REGEN" },
  { text: "Bonif. de curación", percent: "HEALING_BONUS" },
  { text: "Bonif. de ataque básico", percent: "BASIC_ATTACK_DMG_BONUS" },
  { text: "Bonif. de ataque cargado", percent: "HEAVY_ATTACK_DMG_BONUS" },
  { text: "Bonif. de Habilidad de resonancia", percent: "RESONANCE_SKILL_DMG_BONUS" },
  { text: "Bonif. de Liberación de resonancia", percent: "RESONANCE_LIBERATION_DMG_BONUS" },
  ...ELEMENTS.map(([name, element]) => ({
    text: `Bonif. de Daño ${name}`,
    percent: "ELEMENTAL_DMG" as const,
    element,
  })),
];

/** Labels of the English client (Textmaps/en of the datamine). */
const STAT_LABELS_EN: LabelDef[] = [
  { text: "HP", flat: "HP", percent: "HP_PERCENT" },
  { text: "ATK", flat: "ATK", percent: "ATK_PERCENT" },
  { text: "DEF", flat: "DEF", percent: "DEF_PERCENT" },
  { text: "Crit. Rate", percent: "CRIT_RATE" },
  { text: "Crit. DMG", percent: "CRIT_DAMAGE" },
  { text: "Energy Regen", percent: "ENERGY_REGEN" },
  { text: "Healing Bonus", percent: "HEALING_BONUS" },
  { text: "Basic Attack DMG Bonus", percent: "BASIC_ATTACK_DMG_BONUS" },
  { text: "Heavy Attack DMG Bonus", percent: "HEAVY_ATTACK_DMG_BONUS" },
  { text: "Resonance Skill DMG Bonus", percent: "RESONANCE_SKILL_DMG_BONUS" },
  { text: "Resonance Liberation DMG Bonus", percent: "RESONANCE_LIBERATION_DMG_BONUS" },
  ...ELEMENTS.filter(([name]) => name !== "Gelio").map(([, element]) => ({
    text: `${element[0]}${element.slice(1).toLowerCase()} DMG Bonus`,
    percent: "ELEMENTAL_DMG" as const,
    element,
  })),
];

/** First word of each label, to skip the junk left by the icon. */
const FIRST_WORDS: Record<GameLang, string[]> = {
  es: ["ps", "atq", "def", "prob", "dano", "regen", "bonif"],
  en: ["hp", "atk", "def", "crit", "energy", "healing", "basic", "heavy", "resonance", "aero", "electro", "fusion", "glacio", "havoc", "spectro"],
};

/** Lowercase, no accents, nothing but letters and digits. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Similarity 0..1 of two normalised texts. */
export function similarity(a: string, b: string): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na.length && !nb.length) return 1;
  return 1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
}

export interface Match<T> {
  item: T;
  score: number;
}

/** Best candidate by similarity. */
function bestMatch<T>(raw: string, items: T[], key: (t: T) => string): Match<T> | null {
  let best: Match<T> | null = null;
  for (const item of items) {
    const score = similarity(raw, key(item));
    if (!best || score > best.score) best = { item, score };
  }
  return best;
}

/**
 * Removes junk the OCR reads from the icon on the left
 * (e.g. ">> Daño CRIT" or "X ATQ").
 */
function cleanLabel(raw: string, lang: GameLang): string {
  const s = raw.replace(/\s+/g, " ").trim();
  // If it contains a known label, start at its first word.
  const words = s.split(" ");
  for (let i = 0; i < words.length; i++) {
    const w = normalize(words[i]);
    if (FIRST_WORDS[lang].includes(w)) {
      return words.slice(i).join(" ");
    }
  }
  return s;
}

export function matchLabel(raw: string, lang: GameLang = "es"): Match<LabelDef> | null {
  return bestMatch(cleanLabel(raw, lang), lang === "en" ? STAT_LABELS_EN : STAT_LABELS, (l) => l.text);
}
