// Automatic walk through the echo grid.
//
// 1. Scroll the grid to the very top with the wheel.
// 2. Click each cell in order (6 columns), wait for the detail panel to change and
//    settle, and capture it. Each capture is read while the next cell is already
//    being clicked.
// 3. When the next row is not visible, scroll down and measure how far the content
//    moved, to keep track of where each row is.
// 4. Stop at the first echo that is not +25 (not imported), at the end of the list,
//    or when cancelled.
//
// Only single clicks and wheel turns are sent: no button or key is ever held down,
// so cancelling at any point leaves nothing stuck.
import { cropRel, meanAbsDiff, type RgbaImage } from "./image.ts";
import { cellPoint, geometryFor, measureShift } from "./grid.ts";
import { DETAIL, GRID } from "./layout.ts";
import type { OcrEcho } from "./recognize.ts";

export interface ScanDriver {
  /** Captures the game window. Click coordinates are relative to this capture. */
  capture(): Promise<RgbaImage>;
  click(x: number, y: number): Promise<void>;
  /** notches > 0 scrolls the list down, < 0 up */
  scroll(x: number, y: number, notches: number): Promise<void>;
  sleep(ms: number): Promise<void>;
  /** Current mouse position, to cancel if the user moves it (optional). */
  cursor?(): Promise<{ x: number; y: number }>;
  /** true if the user pressed the cancel key (Esc/F8) (optional). */
  cancelRequested?(): Promise<boolean>;
  /** Whether the game is in the foreground (optional). If it is not, nothing is clicked. */
  gameInForeground?(): Promise<{ ok: boolean; other?: string }>;
}

export type StopReason =
  /** Found an echo that is not +25 */
  | "not-max-level"
  | "end-of-list"
  | "cancelled"
  /** The user moved the mouse during the scan */
  | "user-input"
  /** The game left the foreground: stop so that no other window gets clicked */
  | "focus-lost"
  | "limit"
  | "error";

export interface ScanResult {
  echoes: OcrEcho[];
  stopReason: StopReason;
  /** Message for the user, in English */
  message: string;
  /** The echo where it stopped (not imported), if any */
  stopEcho?: OcrEcho;
  /** true if it stopped because the game did not react to clicks */
  clicksIgnored?: boolean;
}

export interface ScanOptions {
  recognize(img: RgbaImage): Promise<OcrEcho>;
  signal?: AbortSignal;
  onEcho?(echo: OcrEcho, index: number): void;
  onStatus?(text: string): void;
  /**
   * Also import echoes that are not +25: walk the whole list instead of stopping at the
   * first one. By default it stops (the list is sorted by level and only +25 are wanted).
   */
  includeLowLevel?: boolean;
  /** Maximum number of echoes to read (default 3000, the inventory limit) */
  limit?: number;
  /** Wheel notches per scroll */
  scrollNotches?: number;
  /** Wait after a click before the first capture (ms) */
  clickDelayMs?: number;
  /** Wait between captures when checking that the screen is still (ms) */
  settleMs?: number;
  /** Same, for the detail panel after a click (ms) */
  detailSettleMs?: number;
  /**
   * Cancel if the user moves the mouse further than this (px). Off by default:
   * some games move the cursor on their own and that cancelled the scan at the start.
   */
  cursorTolerance?: number;
  /** Detailed log of every step (for troubleshooting) */
  log?(text: string): void;
  /** Receives key captures (first one, where it stops) to save them when troubleshooting */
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
  "not-max-level": "Stopped: the next echo is not +25, so it was not imported.",
  "end-of-list": "Stopped: reached the end of the echo list.",
  cancelled: "Cancelled (Esc or F8).",
  "user-input": "Cancelled: the mouse was moved during the scan.",
  "focus-lost": "Stopped: the game is no longer in the foreground (to avoid clicking on another window).",
  limit: "Stopped: reached the maximum number of echoes.",
  error: "Stopped because of an error.",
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
        log(`Mouse at ${c.x},${c.y}, expected ${expectedCursor.x},${expectedCursor.y}`);
        throw new Cancelled("user-input");
      }
    }
  };
  /** Before every click or wheel turn: the game must be in front. */
  const checkForeground = async () => {
    if (!driver.gameInForeground) return;
    const f = await driver.gameInForeground();
    if (!f.ok) {
      log(`The game is not in the foreground; in front: ${f.other ?? "?"}`);
      throw new Cancelled("focus-lost", f.other ? ` Window in front: ${f.other}.` : "");
    }
  };
  const click = async (x: number, y: number) => {
    await check();
    await checkForeground();
    log(`Click at ${x},${y}`);
    await driver.click(x, y);
    expectedCursor = { x, y };
  };
  const scroll = async (img: RgbaImage, notches: number) => {
    await check();
    await checkForeground();
    const x = Math.round(GRID.scrollPoint.x * img.width);
    const y = Math.round(GRID.scrollPoint.y * img.height);
    log(`Wheel ${notches} at ${x},${y}`);
    await driver.scroll(x, y, notches);
    expectedCursor = { x, y };
  };

  /** Capture once two in a row match in the given area (animations finished). */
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
  // Only the text areas of the panel: the echo's 3D model is animated and never
  // stays still, so it cannot tell whether the panel changed.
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
   * Capture after a click: the panel must have changed and be still. If it stays the
   * same for a while, it is returned as is (the click did not arrive or there is nothing more).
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
  /** Read in progress of the last captured echo. */
  let pending: { read: Promise<OcrEcho>; img: RgbaImage; index: number } | null = null;
  const stop = (reason: StopReason, extra: Partial<ScanResult> = {}): ScanResult => ({ echoes, stopReason: reason, message: MESSAGES[reason], ...extra });
  /** Waits for the pending read and records it. Returns the final result if it must stop there. */
  const collect = async (): Promise<ScanResult | null> => {
    if (!pending) return null;
    const { read, img, index } = pending;
    pending = null;
    const echo = await read;
    log(`Echo ${index + 1}: ${echo.name} +${echo.level} cost ${echo.cost}${echo.issues.length ? ` (doubts: ${echo.issues.join(" ")})` : ""}`);
    if (index === 0 && echo.level === null && echo.cost === null) {
      // Neither level nor cost: what is on screen is not an echo panel.
      opts.onCapture?.("first-echo-unreadable", img);
      return stop("error", {
        message: "The echo panel was not recognized after the first click. Check that the game is on the Echoes screen, fullscreen or borderless, in 16:9.",
      });
    }
    if (echo.issues.length && doubtCaptures < 15) {
      // Keep a few captures of doubtful echoes to help improve the OCR.
      doubtCaptures++;
      opts.onCapture?.(`doubtful-${index + 1}`, img);
    }
    if (echo.level !== 25 && !opts.includeLowLevel) {
      opts.onCapture?.("stop", img);
      if (echo.level === null) echo.issues.push("Could not read the level; treated as not +25.");
      return stop("not-max-level", { stopEcho: echo });
    }
    echoes.push(echo);
    opts.onEcho?.(echo, index);
    return null;
  };

  try {
    // Discard Esc/F8 presses from before the start.
    await driver.cancelRequested?.();
    // 1. Scroll to the top.
    opts.onStatus?.("Scrolling to the top of the list…");
    let img = await settled(gridZone);
    log(`Initial capture ${img.width}x${img.height}`);
    opts.onCapture?.("start", img);
    for (let i = 0; i < 300; i++) {
      await scroll(img, -10);
      const after = await settled(gridZone);
      const { shift } = measureShift(img, after);
      log(`Scrolling up: measured shift ${shift.toFixed(1)} px`);
      img = after;
      if (Math.abs(shift) < 2) break;
    }

    // 2-3. Walk through the cells.
    let offset = 0;
    let lastDetail: RgbaImage | null = null;
    for (let index = 0; index < limit; index++) {
      const g = geometryFor(img);
      let p = cellPoint(index, offset, g);
      while (!p.visible) {
        await scroll(img, scrollNotches);
        const after = await settled(gridZone);
        const { shift } = measureShift(img, after);
        log(`Scrolling down: measured shift ${shift.toFixed(1)} px (total ${(offset + shift).toFixed(1)})`);
        img = after;
        if (shift < 2) {
          return (await collect()) ?? stop("end-of-list");
        }
        offset += shift;
        p = cellPoint(index, offset, g);
      }

      opts.onStatus?.(`Reading echo ${index + 1}…`);
      await click(p.x, p.y);
      await driver.sleep(clickDelayMs);
      img = await afterClick(lastDetail);
      const unchanged = () => lastDetail !== null && meanAbsDiff(lastDetail, detailZone(img)) < 1;
      if (index > 0 && unchanged()) {
        // The panel did not change: the click did not arrive or hit an empty cell. Retry once.
        log(`The panel did not change after clicking cell ${index + 1}; retrying.`);
        await driver.sleep(300);
        await click(p.x, p.y);
        await driver.sleep(clickDelayMs + 200);
        img = await settled(detailZone);
        if (unchanged()) {
          opts.onCapture?.("click-had-no-effect", img);
          const stopped = await collect();
          if (stopped) return stopped;
          if (index === 1) {
            return {
              echoes,
              stopReason: "error",
              clicksIgnored: true,
              message: "Clicks are not reaching the game: the selected echo does not change. Check that the game is not running as administrator and that it is on the Echoes screen.",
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
      read.catch(() => undefined); // the error is picked up when the read is awaited
      pending = { read, img, index };
      // The first one is awaited: it confirms an echo panel is on screen.
      if (index === 0) {
        const first = await collect();
        if (first) return first;
      }
    }
    return (await collect()) ?? stop("limit");
  } catch (e) {
    if (e instanceof Cancelled) {
      // The last echo was already captured: finish reading it.
      const stopped = await collect().catch(() => null);
      return stopped ?? stop(e.reason, { message: MESSAGES[e.reason] + e.detail });
    }
    log(`Error: ${(e as Error).stack ?? e}`);
    return { echoes, stopReason: "error", message: `${MESSAGES.error} ${(e as Error).message}` };
  }
}
