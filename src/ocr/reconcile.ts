// Consistency of name, cost and set according to the echo catalog.
//
// Of the three, the set icon is the most reliable and the title the least (the art
// cuts it or adds letters). When they disagree, the name is fixed first and, if no
// other echo fits, the set.

import { englishEcho, englishSet } from "./english.ts";

/** Warnings are in English even when the game (and the set templates) are in Spanish. */
export interface CatalogEntry {
  name: string;
  cost: number;
  sets: string[];
}

export interface RankedSet {
  name: string;
  distance: number;
}

export interface ReconcileInput {
  name: string;
  cost: number | null;
  /** Set read from the icon (closest match), or null when the icon was not seen */
  set: string | null;
  /** Templates sorted from most to least similar (empty if there are none) */
  ranked: RankedSet[];
  catalog: CatalogEntry[];
}

export interface ReconcileResult {
  name: string;
  set: string | null;
  /** Warnings for the user; if there are any, the echo is marked as doubtful */
  issues: string[];
}

/** "Fantasma: Constructo Guardia" → "Constructo Guardia". */
const baseEchoName = (name: string) => name.replace(/^(Fantasma|Pesadilla|Phantom|Nightmare):\s*/i, "");

/** Other echoes with the same base name and cost ("X" versus "Fantasma: X"). */
function nameVariants(entry: CatalogEntry, catalog: CatalogEntry[]): CatalogEntry[] {
  const base = baseEchoName(entry.name);
  return catalog.filter((e) => e !== entry && e.name !== entry.name && e.cost === entry.cost && baseEchoName(e.name) === base);
}

export function reconcileNameAndSet(input: ReconcileInput): ReconcileResult {
  const { catalog, ranked } = input;
  const name = input.name;
  let set = input.set;
  const issues: string[] = [];
  const same = catalog.filter((e) => e.name === name);
  const entry = same.find((e) => input.cost === null || e.cost === input.cost) ?? same[0];
  if (!entry) return { name, set, issues };

  /** Possible sets that also have an icon template (all of them if there are no templates). */
  const options = (e: CatalogEntry) => (ranked.length ? e.sets.filter((s) => ranked.some((r) => r.name === s)) : e.sets);
  const distanceOf = (s: string) => ranked.find((r) => r.name === s)?.distance ?? Infinity;

  if (set === null) {
    // No icon: if the echo can only have one set, assume it.
    if (entry.sets.length === 1) {
      set = entry.sets[0];
      issues.push(`Set icon not visible: assumed "${englishSet(set)}", the only one possible for ${englishEcho(name)}.`);
    }
    return { name, set, issues };
  }
  if (entry.sets.includes(set)) return { name, set, issues };

  // The name may be wrong (e.g. a missing or extra "Fantasma:") if another variant fits the set.
  const alt = nameVariants(entry, catalog).find((v) => v.sets.includes(set!));
  if (alt) {
    issues.push(`Name corrected from the set: "${englishEcho(name)}" → "${englishEcho(alt.name)}" (the ${englishSet(set)} set is not possible for "${englishEcho(name)}").`);
    return { name: alt.name, set, issues };
  }

  // The icon gives a set this echo cannot have: pick among the possible ones.
  const opts = options(entry);
  if (opts.length === 1) {
    issues.push(`Set corrected: the icon looked like "${englishSet(set)}", impossible for ${englishEcho(name)}; using "${englishSet(opts[0])}", the only possible one.`);
    set = opts[0];
  } else if (opts.length > 1) {
    const best = [...opts].sort((a, b) => distanceOf(a) - distanceOf(b))[0];
    issues.push(`Set corrected: the icon looked like "${englishSet(set)}", impossible for ${englishEcho(name)}; using "${englishSet(best)}", the closest among the possible ones (${opts.map(englishSet).join(", ")}).`);
    set = best;
  } else {
    issues.push(`The ${englishSet(set)} set is not possible for ${englishEcho(name)} (possible: ${entry.sets.map(englishSet).join(", ")}).`);
  }
  return { name, set, issues };
}
