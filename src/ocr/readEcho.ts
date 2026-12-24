// Lee el panel de detalle del echo seleccionado a partir de una captura.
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
  /** Texto leído en la etiqueta (puede ocupar dos líneas en el juego) */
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
  /** Recorte del icono del set (para reconocerlo por plantilla) */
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
    // En el juego los porcentajes siempre llevan un decimal: si el OCR pierde
    // el punto ("63%"), se recoloca antes del último dígito.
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
 * "Habilidad de Eco" (o un trozo, p. ej. "abilidad de Eco: Contraataque"). Tolera
 * una letra mal leída ("Habilidad de Fco", "Hablidad de Eco").
 */
export function isSectionTitle(raw: string, lang: GameLang = "es"): boolean {
  const n = normalize(raw);
  if (n.includes(lang === "en" ? "echoskill" : "abilidaddeeco")) return true;
  // Con y sin la primera letra, que el recorte suele comerse.
  for (const target of lang === "en" ? ["echoskill", "choskill"] : ["habilidaddeeco", "abilidaddeeco"]) {
    for (let len = target.length - 1; len <= target.length + 1; len++) {
      for (let i = 0; i + len <= n.length; i++) {
        if (levenshtein(n.slice(i, i + len), target) <= 1) return true;
      }
    }
  }
  return false;
}

/** Etiqueta mínima para fiarse de una línea de estadística (misma que LIMITS.minLabelScore). */
const MIN_LABEL_SCORE = 0.75;

/**
 * Quita del final las líneas que sobran: a +L un echo tiene 2 + floor(L/5) líneas
 * (principal, secundaria y subestadísticas). Si hay más, se quitan las últimas
 * de lectura poco fiable (etiqueta dudosa o sin valor): casi siempre son restos del
 * título «Habilidad de Eco» o de su decoración. Las lecturas buenas nunca se quitan.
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
  // En inglés el juego usa «Equipped by X» (también existe «X Equipped»).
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
 * Separa "+25" del icono del set que va a su derecha. Se prueba primero con un
 * umbral de brillo alto y, si no aparece el icono, con uno más bajo: los iconos
 * de anillo oscuro (rojo o morado) no llegan al primero.
 */
export function splitLevelAndSet(img: RgbaImage): { level: RgbaImage | null; icon: RgbaImage | null } {
  const region = cropRel(img, DETAIL.levelAndSet);
  let first: { level: RgbaImage | null; icon: RgbaImage | null } | null = null;
  for (const minLum of [140, 110, 80]) {
    const r = splitAt(region, minLum);
    if (!first) first = r;
    if (r.icon) return { level: first.level ?? r.level, icon: r.icon };
  }
  // Los anillos rojos casi no tienen luminancia: si no ha aparecido, se busca por el canal más alto.
  const bright = maxChannel(region);
  for (const minLum of [110, 85]) {
    const r = splitAt(region, minLum, bright);
    if (r.icon) return { level: first?.level ?? r.level, icon: r.icon };
  }
  return first ?? { level: null, icon: null };
}

/** Copia en gris donde cada píxel vale su canal más alto. */
function maxChannel(img: RgbaImage): RgbaImage {
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < data.length; i += 4) {
    data.fill(Math.max(img.data[i], img.data[i + 1], img.data[i + 2]), i, i + 3);
    data[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data };
}

/** Los recortes salen de `region`; `mask` es la imagen en la que se buscan los bloques. */
function splitAt(region: RgbaImage, minLum: number, mask: RgbaImage = region): { level: RgbaImage | null; icon: RgbaImage | null } {
  const groups = columnBands(mask, { minLum, minCount: 2, maxGap: 5, minWidth: 3 });
  if (!groups.length) return { level: null, icon: null };
  // El icono es el último bloque, aproximadamente cuadrado.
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
    // Un icono es casi tan alto como ancho; si no, es otra cosa (p. ej. arte del fondo).
    if (y1 - y0 >= iconW * 0.6 && y1 - y0 <= iconW * 1.6) icon = crop(region, { x: last.start, y: y0, w: iconW, h: y1 - y0 });
  }
  return { level, icon };
}

/**
 * Empareja filas de valores con filas de etiquetas. Una etiqueta que ocupa dos
 * líneas ("Bonif. de Habilidad de / resonancia") tiene una sola fila de valor.
 * La lectura se corta en la primera etiqueta sin valor que no sea continuación
 * de la anterior (el título "Habilidad de Eco").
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
    if (out.length) break; // título de la sección siguiente
  }
  return out;
}

export async function readEchoPanel(img: RgbaImage, engine: TextEngine, lang: GameLang = "es"): Promise<RawEchoReading> {
  // Todas las líneas se piden a la vez: el motor las reparte entre sus workers.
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
    // El título "Habilidad de Eco" a veces cae dentro de la zona (su línea decorativa
    // llega a la columna de valores): ahí se acaban las estadísticas.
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

  // "En uso: X" / "Equipped by X" (si no está equipado, aquí aparece otro texto o nada).
  let rawEquipped = "";
  const eqImg = cropRel(img, DETAIL.equipped);
  const eqRows = rowBands(eqImg, { minLum: 150, minCount: 2, maxGap: 3, minHeight: Math.round(14 * scale) });
  for (const r of eqRows) {
    const rowImg = sub(eqImg, r, "y");
    if (countPixels(rowImg, goldTextness, 120) < 20) continue; // texto gris de la descripción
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

