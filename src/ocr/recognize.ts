// Lectura completa de un echo: texto + set por icono + validación.
import { englishEcho, englishSet } from "./english.ts";
import type { StatRoll } from "../domain/models/stat.ts";
import type { TextEngine } from "./engine.ts";
import type { RgbaImage } from "./image.ts";
import { normalize, similarity } from "./labels.ts";
import type { GameLang, LanguageNames } from "./language.ts";
import { readEchoPanel, type RawEchoReading } from "./readEcho.ts";
import { reconcileNameAndSet } from "./reconcile.ts";
import { validateEcho, type Cost } from "./rules.ts";
import type { SetIconMatcher } from "./setIcons.ts";

export interface OcrEcho {
  name: string;
  level: number | null;
  cost: Cost | null;
  /** Nombre del set en el cliente español */
  set: string | null;
  main: StatRoll | null;
  secondary: StatRoll | null;
  subs: StatRoll[];
  equippedBy: string | null;
  /** Problemas detectados. Si hay alguno, el echo se marca como dudoso para revisarlo. */
  issues: string[];
  doubtful: boolean;
  raw: Omit<RawEchoReading, "setIcon">;
}

export interface RecognizeOptions {
  /** Idioma del juego (por defecto, español) */
  lang?: GameLang;
  /** Traducción al español de lo leído en otro idioma */
  translate?: Pick<LanguageNames, "toSpanishEcho" | "toSpanishCharacter">;
  setMatcher?: SetIconMatcher;
  /** Nombres de echoes conocidos (de los datos del juego), para corregir el nombre leído */
  knownEchoNames?: string[];
  /** Catálogo de echoes (nombre, coste y sets posibles) para afinar el nombre y validar el set. */
  echoCatalog?: { name: string; cost: number; sets: string[] }[];
  /** Nombres de personajes conocidos, para corregir "En uso: ..." */
  knownCharacters?: string[];
}

/** Umbrales de confianza */
const LIMITS = {
  minLabelScore: 0.75,
  minNameScore: 0.7,
  maxSetDistance: 45,
  minSetMargin: 6,
};

/**
 * Corrige un nombre con la lista de nombres conocidos. Además del nombre entero,
 * se compara cada tramo de palabras seguidas de lo leído con cada nombre, porque a
 * veces el arte del echo añade letras sueltas al principio o al final ("Snip Snap Na EA").
 * Con `prefer`, si varios nombres empatan se queda con uno que cumpla la condición.
 */
export function snapName(raw: string, known: string[] | undefined, prefer?: (name: string) => boolean): string | null {
  if (!known?.length || !raw) return null;
  const words = raw.trim().split(/\s+/);
  let best: { item: string; score: number } | null = null;
  for (const k of known) {
    let score = similarity(raw, k);
    const nk = normalize(k).length;
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j <= words.length; j++) {
        if (i === 0 && j === words.length) continue;
        const part = words.slice(i, j).join(" ");
        // Solo tramos de longitud parecida al nombre, para no aceptar cualquier palabra suelta.
        if (normalize(part).length >= Math.max(Math.min(4, nk), nk * 0.8)) score = Math.max(score, similarity(part, k));
      }
    }
    const better = !best || score > best.score + 1e-9 || (Math.abs(score - best.score) <= 1e-9 && prefer && !prefer(best.item) && prefer(k));
    if (better) best = { item: k, score };
  }
  return best && best.score >= LIMITS.minNameScore ? best.item : null;
}

/**
 * Nombre del echo: primero entre los del coste leído (así "León Neblinoso: Cabeza", de coste 1,
 * no se confunde con "León Neblinoso", de coste 3, cuando el título sale cortado) y si no, entre todos.
 * Con el set leído, entre nombres igual de buenos se prefiere uno en el que ese set sea posible.
 */
export function pickEchoName(
  raw: string,
  cost: number | null | undefined,
  opts: Pick<RecognizeOptions, "knownEchoNames" | "echoCatalog">,
  set?: string | null,
): string | null {
  const catalog = opts.echoCatalog ?? [];
  const sameCost = cost ? catalog.filter((e) => e.cost === cost).map((e) => e.name) : [];
  const prefer = set ? (n: string) => catalog.some((e) => e.name === n && e.sets.includes(set)) : undefined;
  const direct = sameCost.length ? snapName(raw, sameCost, prefer) : null;
  if (direct) return direct;
  // Título cortado: lo leído es el principio de un nombre de ese coste ("León Neblinoso" → "León Neblinoso: Cabeza").
  const head = normalize(raw);
  if (head.length >= 6) {
    const byPrefix = sameCost.filter((k) => normalize(k).startsWith(head));
    if (byPrefix.length) return (prefer && byPrefix.find(prefer)) || byPrefix[0];
  }
  return snapName(raw, opts.knownEchoNames, prefer);
}

export async function recognizeEcho(img: RgbaImage, engine: TextEngine, opts: RecognizeOptions = {}): Promise<OcrEcho> {
  const raw = await readEchoPanel(img, engine, opts.lang);
  const issues: string[] = [];

  const [mainLine, secLine, ...subLines] = raw.lines;
  for (const l of raw.lines) {
    if (l.labelScore < LIMITS.minLabelScore) issues.push(`Unclear label: "${l.rawLabel}".`);
    if (l.value === null) issues.push(`Unreadable value: "${l.rawValue}" (${l.rawLabel}).`);
  }

  let set: string | null = null;
  let ranked: Array<{ name: string; distance: number }> = [];
  if (opts.setMatcher) {
    if (!raw.setIcon) {
      issues.push("Set icon not found.");
    } else {
      ranked = opts.setMatcher.rank(raw.setIcon);
      const m = opts.setMatcher.match(raw.setIcon);
      if (m) {
        set = m.name;
        if (m.distance > LIMITS.maxSetDistance || m.margin < LIMITS.minSetMargin) {
          issues.push(`Uncertain set: looks like "${englishSet(m.name)}". Please check it.`);
        }
      }
    }
  }

  let name = raw.name;
  if (opts.knownEchoNames?.length) {
    const snapped = pickEchoName(raw.name, raw.cost, opts, set);
    if (snapped) name = snapped;
    else issues.push(`Name "${raw.name}" does not match any known echo.`);
  }
  if (name && opts.echoCatalog) {
    const entry = opts.echoCatalog.find((e) => e.name === name);
    if (entry && raw.cost && entry.cost !== raw.cost) issues.push(`${englishEcho(name)} is a cost ${entry.cost} echo, but cost ${raw.cost} was read.`);
    // Nombre y set tienen que encajar según el catálogo (O1: nombre; O2: set).
    const fixed = reconcileNameAndSet({ name, cost: raw.cost, set, ranked, catalog: opts.echoCatalog });
    name = fixed.name;
    set = fixed.set;
    issues.push(...fixed.issues);
  }
  if (!name) issues.push("Could not read the name.");
  // El Errante puede llevar el apodo del jugador: si no coincide, se deja lo leído.
  const equippedBy = raw.equippedBy ? (snapName(raw.equippedBy, opts.knownCharacters) ?? raw.equippedBy) : null;

  const main = mainLine?.stat ?? null;
  const secondary = secLine?.stat ?? null;
  const subs = subLines.map((l) => l.stat);
  issues.push(...validateEcho({ level: raw.level, cost: raw.cost, main, secondary, subs }));

  const { setIcon: _icon, ...rawRest } = raw;
  void _icon;
  return {
    name: opts.translate?.toSpanishEcho(name) ?? name,
    level: raw.level,
    cost: raw.cost,
    set,
    main,
    secondary,
    subs: subs.filter((s): s is StatRoll => s !== null),
    equippedBy: equippedBy && (opts.translate?.toSpanishCharacter(equippedBy) ?? equippedBy),
    issues,
    doubtful: issues.length > 0,
    raw: rawRest,
  };
}
