// Coherencia entre nombre, coste y set según el catálogo de echoes (O1 y O2).
//
// De los tres datos, el icono del set es el más fiable y el título el menos (el arte
// lo corta o le añade letras). Si no encajan, se corrige primero el nombre y, si no hay
// otro echo que encaje, el set.

import { englishEcho, englishSet } from "./english.ts";

/** Los avisos van en inglés aunque el juego (y las plantillas de set) estén en español. */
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
  /** Set leído del icono (el más parecido), o null si no se vio el icono */
  set: string | null;
  /** Plantillas ordenadas de la más a la menos parecida (vacío si no hay) */
  ranked: RankedSet[];
  catalog: CatalogEntry[];
}

export interface ReconcileResult {
  name: string;
  set: string | null;
  /** Avisos para el usuario; si hay alguno, el echo se marca como dudoso */
  issues: string[];
}

/** «Fantasma: Constructo Guardia» → «Constructo Guardia». */
const baseEchoName = (name: string) => name.replace(/^(Fantasma|Pesadilla|Phantom|Nightmare):\s*/i, "");

/** Otros echoes con el mismo nombre base y coste («X» frente a «Fantasma: X»). */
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

  /** Sets posibles que además tienen plantilla de icono (si no hay plantillas, todos). */
  const options = (e: CatalogEntry) => (ranked.length ? e.sets.filter((s) => ranked.some((r) => r.name === s)) : e.sets);
  const distanceOf = (s: string) => ranked.find((r) => r.name === s)?.distance ?? Infinity;

  if (set === null) {
    // Sin icono: si el echo solo puede tener un set, se deduce.
    if (entry.sets.length === 1) {
      set = entry.sets[0];
      issues.push(`Set icon not visible: assumed "${englishSet(set)}", the only one possible for ${englishEcho(name)}.`);
    }
    return { name, set, issues };
  }
  if (entry.sets.includes(set)) return { name, set, issues };

  // O1: el nombre está mal (p. ej. «Fantasma:» de más o de menos) si otra variante encaja con el set.
  const alt = nameVariants(entry, catalog).find((v) => v.sets.includes(set!));
  if (alt) {
    issues.push(`Name corrected from the set: "${englishEcho(name)}" → "${englishEcho(alt.name)}" (the ${englishSet(set)} set is not possible for "${englishEcho(name)}").`);
    return { name: alt.name, set, issues };
  }

  // O2: el icono da un set imposible para este echo: se elige entre los posibles.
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
