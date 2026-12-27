// Positions of the elements on the game's Echoes screen (16:9). They were measured
// at 1920x1080 and are stored as fractions, so they work the same with 1913x1076
// captures or any other 16:9 resolution.
import type { RelRect } from "./image.ts";

const W = 1920;
const H = 1080;
const R = (x: number, y: number, w: number, h: number): RelRect => ({
  x: x / W,
  y: y / H,
  w: w / W,
  h: h / H,
});

export const BASE_WIDTH = W;
export const BASE_HEIGHT = H;

/** Detail panel of the selected echo (right side). */
export const DETAIL = {
  name: R(1315, 112, 560, 62),
  /** "+25" followed by the set icon */
  levelAndSet: R(1318, 188, 130, 48),
  cost: R(1325, 240, 140, 45),
  /** Stat labels (without the icon on their left) */
  statLabels: R(1360, 450, 375, 420),
  /** Stat values, right aligned */
  statValues: R(1735, 450, 132, 420),
  /** Area where "En uso: <character>" / "Equipped by <character>" shows up */
  equipped: R(1355, 850, 515, 75),
};

/** Echo grid (left side): 6 columns, rows scroll freely. */
export const GRID = {
  /** X centre of each column */
  columnCentersX: [245, 421, 597, 773, 949, 1125].map((x) => x / W),
  /** Visible area of the grid (to avoid clicking outside it) */
  visibleTop: 125 / H,
  visibleBottom: 905 / H,
  /** Where to turn the mouse wheel to scroll the grid */
  scrollPoint: { x: 685 / W, y: 520 / H },
};
