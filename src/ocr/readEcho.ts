// Reads the detail panel of the selected echo from a capture.
import type { StatRoll } from "../domain/models/stat.ts";
import { crop, cropRel, goldTextness, type RgbaImage, type Textness } from "./image.ts";

function countPixels(img: RgbaImage, f: Textness, min: number): number {
  let n = 0;
  for (let i = 0; i < img.data.length; i += 4) if (f(img.data[i], img.data[i + 1], img.data[i + 2]) >= min) n++;
  return n;
}
import { DETAIL } from "./layout.ts";
import { levenshtein, matchLabel, normalize, type LabelDef } from "./labels.ts";
import { columnBands, rowBands, type Band } from "./segment.ts";
import type { TextEngine } from "./engine.ts";
import type { GameLang } from "./language.ts";

export interface StatLine {
  /** Text read from the label (may take two lines in game) */
  rawLabel: string;
  rawValue: string;
  label: LabelDef | null;
  labelScore: number;
  value: number | null;
  isPercent: boolean;
  stat: StatRoll | null;
}

export interface RawEchoReading {
  name: string;
  rawLevel: string;
  level: number | null;
  rawCost: string;
  cost: 1 | 3 | 4 | null;
  /** Crop of the set icon (recognised with templates) */
  setIcon: RgbaImage | null;
  lines: StatLine[];
  rawEquipped: string;
  equippedBy: string | null;
}

/** "7.9%" -> {value: 0.079, isPercent: true}; "2280" -> {value: 2280, isPercent: false} */
export function parseValue(raw: string): { value: number | null; isPercent: boolean } {
  const s = raw.replace(/\s/g, "").replace(/,/g, ".");
  const m = /^(\d[\d.]*)(%?)$/.exec(s);
  if (!m) return { value: null, isPercent: s.includes("%") };
  const digits = m[1].replace(/\./g, "");
  if (m[2]) {
    // The game always shows percentages with one decimal: if the OCR loses the
    // point ("63%"), it is put back before the last digit.
    if (digits.length < 2) return { value: null, isPercent: true };
    return { value: Number(digits) / 1000, isPercent: true };
  }
  if (m[1].includes(".")) return { value: null, isPercent: false };
  return { value: Number(digits), isPercent: false };
}

export function toStatRoll(label: LabelDef | null, value: number | null, isPercent: boolean): StatRoll | null {
  if (!label || value === null) return null;
  const stat = isPercent ? label.percent : label.flat;
  if (!stat) return null;
  if (stat === "ELEMENTAL_DMG") {
    return label.element ? { stat, value, element: label.element } : null;
  }
  return { stat, value };
}

/**
 * "Habilidad de Eco" (or a fragment, e.g. "abilidad de Eco: Contraataque"). Tolerates
 * one misread letter ("Habilidad de Fco", "Hablidad de Eco").
 */
export function isSectionTitle(raw: string, lang: GameLang = "es"): boolean {
  const n = normalize(raw);
  if (n.includes(lang === "en" ? "echoskill" : "abilidaddeeco")) return true;
  // With and without the first letter, which the crop often cuts off.
  for (const target of lang === "en" ? ["echoskill", "choskill"] : ["habilidaddeeco", "abilidaddeeco"]) {
    for (let len = target.length - 1; len <= target.length + 1; len++) {
      for (let i = 0; i + len <= n.length; i++) {
        if (levenshtein(n.slice(i, i + len), target) <= 1) return true;
      }
    }
  }
  return false;
}

/** Minimum label score to trust a stat line (same as LIMITS.minLabelScore). */
const MIN_LABEL_SCORE = 0.75;

/**
 * Drops surplus lines at the end: at +L an echo has 2 + floor(L/5) lines (main,
 * secondary and substats). If there are more, the last unreliable ones (doubtful
 * label or no value) are removed: they are almost always leftovers of the
 * "Habilidad de Eco" title or its decoration. Good readings are never removed.
 */
export function trimExtraLines<T extends { labelScore: number; value: number | null }>(lines: T[], level: number | null): T[] {
  if (level === null) return lines;
  const max = 2 + Math.floor(level / 5);
  const out = [...lines];
  while (out.length > max) {
    const last = out[out.length - 1];
    if (last.labelScore < MIN_LABEL_SCORE || last.value === null) out.pop();
    else break;
  }
  return out;
}

export function parseLevel(raw: string): number | null {
  const m = /\+?\s*(\d{1,2})/.exec(raw);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 25 ? n : null;
}

export function parseCost(raw: string): 1 | 3 | 4 | null {
  const m = /(\d)\s*$/.exec(raw.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return n === 1 || n === 3 || n === 4 ? n : null;
}

export function parseEquipped(raw: string, lang: GameLang = "es"): string | null {
  const text = raw.replace(/\s+/g, " ").trim();
  // The English game uses "Equipped by X" ("X Equipped" also exists).
  const m =
    lang === "en"
      ? (/Equipped\s*by\s*[:;.,]?\s*(.+)$/i.exec(text) ?? /^(.+?)\s+Equipped\W*$/i.exec(text))
      : /En\s*uso\s*[:;.,r]?\s*(.+)$/i.exec(text);
  if (!m) return null;
  const name = m[1].replace(/[\s\-—_.·]+$/u, "").trim();
  return name || null;
}

const sub = (img: RgbaImage, b: Band, axis: "x" | "y", margin = 4): RgbaImage =>
  axis === "y"
    ? crop(img, { x: 0, y: b.start - margin, w: img.width, h: b.end - b.start + margin * 2 })
    : crop(img, { x: b.start - margin, y: 0, w: b.end - b.start + margin * 2, h: img.height });

/**
 * Splits "+25" from the set icon to its right. A high brightness threshold is tried
 * first and, if the icon does not show up, a lower one: icons with a dark ring
 * (red or purple) do not reach the first one.
 */
export function splitLevelAndSet(img: RgbaImage): { level: RgbaImage | null; icon: RgbaImage | null } {
  const region = cropRel(img, DETAIL.levelAndSet);
  let first: { level: RgbaImage | null; icon: RgbaImage | null } | null = null;
  for (const minLum of [140, 110, 80]) {
    const r = splitAt(region, minLum);
    if (!first) first = r;
    if (r.icon) return { level: first.level ?? r.level, icon: r.icon };
  }
  // Red rings have almost no luminance: if nothing was found, use the highest channel.
  const bright = maxChannel(region);
  for (const minLum of [110, 85]) {
    const r = splitAt(region, minLum, bright);
    if (r.icon) return { level: first?.level ?? r.level, icon: r.icon };
  }
  return first ?? { level: null, icon: null };
}

/** Grey copy where each pixel takes its highest channel. */
function maxChannel(img: RgbaImage): RgbaImage {
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < data.length; i += 4) {
    data.fill(Math.max(img.data[i], img.data[i + 1], img.data[i + 2]), i, i + 3);
    data[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data };
}

/** Crops come from `region`; `mask` is the image where the blocks are searched. */
function splitAt(region: RgbaImage, minLum: number, mask: RgbaImage = region): { level: RgbaImage | null; icon: RgbaImage | null } {
  const groups = columnBands(mask, { minLum, minCount: 2, maxGap: 5, minWidth: 3 });
  if (!groups.length) return { level: null, icon: null };
  // The icon is the last block, roughly square.
  const last = groups[groups.length - 1];
  const iconW = last.end - last.start;
  const hasIcon = groups.length >= 2 && iconW >= region.height * 0.4 && iconW <= region.height * 1.1;
  const textGroups = hasIcon ? groups.slice(0, -1) : groups;
  const level = crop(region, {
    x: textGroups[0].start - 4,
    y: 0,
    w: textGroups[textGroups.length - 1].end - textGroups[0].start + 8,
    h: region.height,
  });
  let icon: RgbaImage | null = null;
  if (hasIcon) {
    const strip = crop(mask, { x: last.start, y: 0, w: iconW, h: region.height });
    const rows = rowBands(strip, { minLum, minCount: 1, maxGap: 4, minHeight: 4 });
    const y0 = rows.length ? rows[0].start : 0;
    const y1 = rows.length ? rows[rows.length - 1].end : region.height;
    // An icon is about as tall as it is wide; otherwise it is something else (e.g. background art).
    if (y1 - y0 >= iconW * 0.6 && y1 - y0 <= iconW * 1.6) icon = crop(region, { x: last.start, y: y0, w: iconW, h: y1 - y0 });
  }
  return { level, icon };
}

/**
 * Pairs value rows with label rows. A label that takes two lines
 * ("Bonif. de Habilidad de / resonancia") has a single value row.
 * Reading stops at the first label without a value that does not continue the
 * previous one (the "Habilidad de Eco" title).
 */
export function pairStatRows(valueRows: Band[], labelRows: Band[], continuationMax: number): Array<{ value: Band; labels: Band[] }> {
  const out: Array<{ value: Band; labels: Band[] }> = [];
  const overlaps = (a: Band, b: Band) => a.start < b.end && b.start < a.end;
  for (const lr of labelRows) {
    const v = valueRows.find((vr) => overlaps(vr, lr));
    if (v) {
      const existing = out.find((o) => o.value === v);
      if (existing) existing.labels.push(lr);
      else out.push({ value: v, labels: [lr] });
      continue;
    }
    const prev = out[out.length - 1];
    if (prev && lr.start - prev.value.end <= continuationMax) {
      prev.labels.push(lr);
      continue;
    }
    if (out.length) break; // title of the next section
  }
  return out;
}

export async function readEchoPanel(img: RgbaImage, engine: TextEngine, lang: GameLang = "es"): Promise<RawEchoReading> {
  // All lines are requested at once: the engine spreads them over its workers.
  const nameRead = engine.readLine(cropRel(img, DETAIL.name), "gold");
  const { level: levelImg, icon } = splitLevelAndSet(img);
  const levelRead = levelImg ? engine.readLine(levelImg, "short") : Promise.resolve("");
  const costRead = engine.readLine(cropRel(img, DETAIL.cost), "short");

  const labelsImg = cropRel(img, DETAIL.statLabels);
  const valuesImg = cropRel(img, DETAIL.statValues);
  const scale = img.height / 1080;
  const rowOpts = { minLum: 170, minCount: 2, maxGap: Math.round(4 * scale), minHeight: Math.round(12 * scale) };
  const pairs = pairStatRows(rowBands(valuesImg, rowOpts), rowBands(labelsImg, rowOpts), Math.round(20 * scale));

  const statReads = Promise.all(
    pairs.map((p) =>
      Promise.all([
        engine.readLine(sub(valuesImg, p.value, "y"), "number"),
        Promise.all(p.labels.map((lb) => engine.readLine(sub(labelsImg, lb, "y"), "text"))),
      ]),
    ),
  );
  const [name, rawLevel, rawCost, stats] = await Promise.all([nameRead, levelRead, costRead, statReads]);

  const lines: StatLine[] = [];
  for (const [rawValue, parts] of stats) {
    const rawLabel = parts.join(" ");
    // The "Habilidad de Eco" title sometimes falls inside the area (its decorative line
    // reaches the value column): the stats end there.
    if (isSectionTitle(rawLabel, lang)) break;
    const m = matchLabel(rawLabel, lang);
    const { value, isPercent } = parseValue(rawValue);
    lines.push({
      rawLabel,
      rawValue,
      label: m?.item ?? null,
      labelScore: m?.score ?? 0,
      value,
      isPercent,
      stat: toStatRoll(m?.item ?? null, value, isPercent),
    });
  }

  const level = parseLevel(rawLevel);
  const kept = trimExtraLines(lines, level);
  lines.length = 0;
  lines.push(...kept);

  // "En uso: X" / "Equipped by X" (if not equipped, other text or nothing shows here).
  let rawEquipped = "";
  const eqImg = cropRel(img, DETAIL.equipped);
  const eqRows = rowBands(eqImg, { minLum: 150, minCount: 2, maxGap: 3, minHeight: Math.round(14 * scale) });
  for (const r of eqRows) {
    const rowImg = sub(eqImg, r, "y");
    if (countPixels(rowImg, goldTextness, 120) < 20) continue; // grey description text
    const t = await engine.readLine(rowImg, "gold");
    if (lang === "en" ? /equipped/i.test(t) : /uso/i.test(normalize(t)) || /En\s*uso/i.test(t)) {
      rawEquipped = t;
      break;
    }
  }

  return {
    name,
    rawLevel,
    level,
    rawCost,
    cost: parseCost(rawCost),
    setIcon: icon,
    lines,
    rawEquipped,
    equippedBy: parseEquipped(rawEquipped, lang),
  };
}

