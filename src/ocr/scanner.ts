// Recorrido automático de la cuadrícula de echoes (criterios A1, A3, A6).
//
// 1. Sube la cuadrícula hasta arriba del todo con la rueda.
// 2. Hace clic en cada celda en orden (6 columnas), espera a que el panel de
//    detalle cambie y se estabilice y lo captura. Cada captura se lee mientras
//    ya se hace clic en la siguiente celda.
// 3. Cuando la siguiente fila no está a la vista, baja con la rueda y mide
//    cuánto se ha movido el contenido para seguir sabiendo dónde está cada fila.
// 4. Para en el primer echo que no está a +25 (no se importa), al final de la
//    lista o cuando se cancela.
//
// Solo se hacen clics y giros de rueda sueltos: nunca se deja un botón ni una
// tecla pulsados, así que cancelar en cualquier punto no bloquea nada.
import { cropRel, meanAbsDiff, type RgbaImage } from "./image.ts";
import { cellPoint, geometryFor, measureShift } from "./grid.ts";
import { DETAIL, GRID } from "./layout.ts";
import type { OcrEcho } from "./recognize.ts";

export interface ScanDriver {
  /** Captura la ventana del juego. Las coordenadas de clic son relativas a esta captura. */
  capture(): Promise<RgbaImage>;
  click(x: number, y: number): Promise<void>;
  /** notches > 0 baja la lista, < 0 la sube */
  scroll(x: number, y: number, notches: number): Promise<void>;
  sleep(ms: number): Promise<void>;
  /** Posición actual del ratón, para cancelar si el usuario lo mueve (opcional). */
  cursor?(): Promise<{ x: number; y: number }>;
  /** true si el usuario pulsó la tecla de cancelar (Esc/F8) (opcional). */
  cancelRequested?(): Promise<boolean>;
  /** Si el juego está en primer plano (opcional). Sin él no se hace ningún clic. */
  gameInForeground?(): Promise<{ ok: boolean; other?: string }>;
}

export type StopReason =
  /** Encontró un echo que no está a +25 (A3) */
  | "not-max-level"
  | "end-of-list"
  | "cancelled"
  /** El usuario movió el ratón durante el recorrido */
  | "user-input"
  /** El juego dejó de estar en primer plano: se para para no hacer clic en otra ventana */
  | "focus-lost"
  | "limit"
  | "error";

export interface ScanResult {
  echoes: OcrEcho[];
  stopReason: StopReason;
  /** Mensaje para el usuario, en español */
  message: string;
  /** El echo en el que se paró (no importado), si aplica */
  stopEcho?: OcrEcho;
  /** true si se paró porque el juego no reaccionaba a los clics */
  clicksIgnored?: boolean;
}

export interface ScanOptions {
  recognize(img: RgbaImage): Promise<OcrEcho>;
  signal?: AbortSignal;
  onEcho?(echo: OcrEcho, index: number): void;
  onStatus?(text: string): void;
  /**
   * Importar también los echoes que no están a +25: no se para en el primero, se recorre
   * toda la lista. Por defecto se para (la lista va ordenada por nivel y el usuario solo quiere los +25).
   */
  includeLowLevel?: boolean;
  /** Máximo de echoes a leer (por defecto 3000, el tope del inventario) */
  limit?: number;
  /** Muescas de rueda por desplazamiento */
  scrollNotches?: number;
  /** Espera tras un clic antes de la primera captura (ms) */
  clickDelayMs?: number;
  /** Espera entre capturas al comprobar que la pantalla está quieta (ms) */
  settleMs?: number;
  /** Lo mismo, para el panel de detalle tras un clic (ms) */
  detailSettleMs?: number;
  /**
   * Cancelar si el usuario mueve el ratón más de esta distancia (px). Desactivado
   * por defecto: algunos juegos recolocan el cursor solos y lo cancelaban al empezar.
   */
  cursorTolerance?: number;
  /** Registro detallado de cada paso (para diagnosticar) */
  log?(text: string): void;
  /** Recibe capturas clave (primera, donde se para) para guardarlas al diagnosticar */
  onCapture?(label: string, img: RgbaImage): void;
}

class Cancelled extends Error {
  readonly reason: StopReason;
  readonly detail: string;
  constructor(reason: StopReason, detail = "") {
    super(reason);
    this.reason = reason;
    this.detail = detail;
  }
}

const MESSAGES: Record<StopReason, string> = {
  "not-max-level": "Parado: el siguiente echo no está a +25, así que no se importa.",
  "end-of-list": "Parado: se ha llegado al final de la lista de echoes.",
  cancelled: "Cancelado por el usuario (Esc, F8 o botón Cancelar).",
  "user-input": "Cancelado: se ha movido el ratón durante la lectura.",
  "focus-lost": "Parado: el juego ha dejado de estar en primer plano (para no hacer clic en otra ventana).",
  limit: "Parado: se ha alcanzado el máximo de echoes a leer.",
  error: "Parado por un error.",
};

export async function scanEchoes(driver: ScanDriver, opts: ScanOptions): Promise<ScanResult> {
  const {
    signal,
    limit = 3000,
    scrollNotches = 2,
    clickDelayMs = 60,
    settleMs = 120,
    detailSettleMs = 60,
    cursorTolerance = Infinity,
  } = opts;
  const log = (t: string) => opts.log?.(t);
  const echoes: OcrEcho[] = [];
  let expectedCursor: { x: number; y: number } | null = null;

  const check = async () => {
    if (signal?.aborted) throw new Cancelled("cancelled");
    if (driver.cancelRequested && (await driver.cancelRequested())) throw new Cancelled("cancelled");
    if (driver.cursor && expectedCursor && Number.isFinite(cursorTolerance)) {
      const c = await driver.cursor();
      if (Math.hypot(c.x - expectedCursor.x, c.y - expectedCursor.y) > cursorTolerance) {
        log(`Ratón en ${c.x},${c.y}, se esperaba en ${expectedCursor.x},${expectedCursor.y}`);
        throw new Cancelled("user-input");
      }
    }
  };
  /** Antes de cada clic o giro de rueda: el juego tiene que estar delante. */
  const checkForeground = async () => {
    if (!driver.gameInForeground) return;
    const f = await driver.gameInForeground();
    if (!f.ok) {
      log(`El juego no está en primer plano; delante: ${f.other ?? "?"}`);
      throw new Cancelled("focus-lost", f.other ? ` Ventana delante: ${f.other}.` : "");
    }
  };
  const click = async (x: number, y: number) => {
    await check();
    await checkForeground();
    log(`Clic en ${x},${y}`);
    await driver.click(x, y);
    expectedCursor = { x, y };
  };
  const scroll = async (img: RgbaImage, notches: number) => {
    await check();
    await checkForeground();
    const x = Math.round(GRID.scrollPoint.x * img.width);
    const y = Math.round(GRID.scrollPoint.y * img.height);
    log(`Rueda ${notches} en ${x},${y}`);
    await driver.scroll(x, y, notches);
    expectedCursor = { x, y };
  };

  /** Captura cuando dos seguidas coinciden en la zona indicada (fin de animaciones). */
  const settled = async (zone: (img: RgbaImage) => RgbaImage, maxTries = 12): Promise<RgbaImage> => {
    let prev = await driver.capture();
    for (let i = 0; i < maxTries; i++) {
      await check();
      await driver.sleep(settleMs);
      const cur = await driver.capture();
      if (meanAbsDiff(zone(prev), zone(cur)) < 1.5) return cur;
      prev = cur;
    }
    return prev;
  };
  // Solo las zonas de texto del panel: el modelo 3D del echo está animado y
  // nunca se queda quieto, así que no sirve para saber si el panel cambió.
  const detailZone = (img: RgbaImage): RgbaImage => {
    const parts = [DETAIL.name, DETAIL.levelAndSet, DETAIL.cost, DETAIL.statLabels, DETAIL.statValues].map((r) => cropRel(img, r));
    const w = Math.max(...parts.map((p) => p.width));
    const h = parts.reduce((n, p) => n + p.height, 0);
    const data = new Uint8Array(w * h * 4);
    let y0 = 0;
    for (const p of parts) {
      for (let y = 0; y < p.height; y++) data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((y0 + y) * w) * 4);
      y0 += p.height;
    }
    return { width: w, height: h, data };
  };
  /**
   * Captura tras un clic: el panel tiene que haber cambiado y estar quieto. Si sigue
   * igual que antes un buen rato, se devuelve tal cual (el clic no llegó o no hay más).
   */
  const afterClick = async (before: RgbaImage | null): Promise<RgbaImage> => {
    let prev = await driver.capture();
    for (let i = 0; i < 16; i++) {
      await check();
      await driver.sleep(detailSettleMs);
      const cur = await driver.capture();
      const zone = detailZone(cur);
      const still = meanAbsDiff(detailZone(prev), zone) < 1.5;
      const changed = !before || meanAbsDiff(before, zone) >= 1;
      if (still && (changed || i >= 6)) return cur;
      prev = cur;
    }
    return prev;
  };
  const gridZone = (img: RgbaImage) => cropRel(img, { x: 0.09, y: GRID.visibleTop, w: 0.54, h: GRID.visibleBottom - GRID.visibleTop });

  let doubtCaptures = 0;
  /** Lectura en marcha del último echo capturado. */
  let pending: { read: Promise<OcrEcho>; img: RgbaImage; index: number } | null = null;
  const stop = (reason: StopReason, extra: Partial<ScanResult> = {}): ScanResult => ({ echoes, stopReason: reason, message: MESSAGES[reason], ...extra });
  /** Espera la lectura pendiente y la apunta. Devuelve el resultado final si hay que parar en ella. */
  const collect = async (): Promise<ScanResult | null> => {
    if (!pending) return null;
    const { read, img, index } = pending;
    pending = null;
    const echo = await read;
    log(`Echo ${index + 1}: ${echo.name} +${echo.level} coste ${echo.cost}${echo.issues.length ? ` (dudas: ${echo.issues.join(" ")})` : ""}`);
    if (index === 0 && echo.level === null && echo.cost === null) {
      // Ni nivel ni coste: lo que hay delante no es el panel de un echo.
      opts.onCapture?.("primer-echo-ilegible", img);
      return stop("error", {
        message: "No se reconoce el panel del echo tras el primer clic. Comprueba que el juego está en la pantalla de Echoes, a pantalla completa o sin bordes y en 16:9.",
      });
    }
    if (echo.issues.length && doubtCaptures < 15) {
      // Guardar algunas capturas de echoes dudosos para poder mejorar el OCR.
      doubtCaptures++;
      opts.onCapture?.(`dudoso-${index + 1}`, img);
    }
    if (echo.level !== 25 && !opts.includeLowLevel) {
      opts.onCapture?.("parada", img);
      if (echo.level === null) echo.issues.push("No se pudo leer el nivel; se trata como no +25.");
      return stop("not-max-level", { stopEcho: echo });
    }
    echoes.push(echo);
    opts.onEcho?.(echo, index);
    return null;
  };

  try {
    // Descartar pulsaciones de Esc/F8 anteriores al inicio.
    await driver.cancelRequested?.();
    // 1. Subir hasta arriba.
    opts.onStatus?.("Subiendo la lista hasta el principio…");
    let img = await settled(gridZone);
    log(`Captura inicial ${img.width}x${img.height}`);
    opts.onCapture?.("inicio", img);
    for (let i = 0; i < 300; i++) {
      await scroll(img, -10);
      const after = await settled(gridZone);
      const { shift } = measureShift(img, after);
      log(`Subiendo: desplazamiento medido ${shift.toFixed(1)} px`);
      img = after;
      if (Math.abs(shift) < 2) break;
    }

    // 2-3. Recorrer celdas.
    let offset = 0;
    let lastDetail: RgbaImage | null = null;
    for (let index = 0; index < limit; index++) {
      const g = geometryFor(img);
      let p = cellPoint(index, offset, g);
      while (!p.visible) {
        await scroll(img, scrollNotches);
        const after = await settled(gridZone);
        const { shift } = measureShift(img, after);
        log(`Bajando: desplazamiento medido ${shift.toFixed(1)} px (acumulado ${(offset + shift).toFixed(1)})`);
        img = after;
        if (shift < 2) {
          return (await collect()) ?? stop("end-of-list");
        }
        offset += shift;
        p = cellPoint(index, offset, g);
      }

      opts.onStatus?.(`Leyendo echo ${index + 1}…`);
      await click(p.x, p.y);
      await driver.sleep(clickDelayMs);
      img = await afterClick(lastDetail);
      const unchanged = () => lastDetail !== null && meanAbsDiff(lastDetail, detailZone(img)) < 1;
      if (index > 0 && unchanged()) {
        // El panel no cambió: o el clic no llegó, o cayó en una celda vacía. Se reintenta una vez.
        log(`El panel no cambió tras el clic en la celda ${index + 1}; reintentando.`);
        await driver.sleep(300);
        await click(p.x, p.y);
        await driver.sleep(clickDelayMs + 200);
        img = await settled(detailZone);
        if (unchanged()) {
          opts.onCapture?.("clic-sin-efecto", img);
          const stopped = await collect();
          if (stopped) return stopped;
          if (index === 1) {
            return {
              echoes,
              stopReason: "error",
              clicksIgnored: true,
              message: "Los clics no llegan al juego: el echo seleccionado no cambia. Comprueba que el juego no se ejecuta como administrador y que está en la pantalla de Echoes.",
            };
          }
          return stop("end-of-list");
        }
      }
      lastDetail = detailZone(img);

      await check();
      const stopped = await collect();
      if (stopped) return stopped;
      const read = opts.recognize(img);
      read.catch(() => undefined); // el error se recoge al esperar la lectura
      pending = { read, img, index };
      // El primero se espera: confirma que delante está el panel de un echo.
      if (index === 0) {
        const first = await collect();
        if (first) return first;
      }
    }
    return (await collect()) ?? stop("limit");
  } catch (e) {
    if (e instanceof Cancelled) {
      // El último echo ya estaba capturado: se termina de leer.
      const stopped = await collect().catch(() => null);
      return stopped ?? stop(e.reason, { message: MESSAGES[e.reason] + e.detail });
    }
    log(`Error: ${(e as Error).stack ?? e}`);
    return { echoes, stopReason: "error", message: `${MESSAGES.error} ${(e as Error).message}` };
  }
}
