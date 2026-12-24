// Posiciones de los elementos de la pantalla de echoes del juego (cliente en
// español, 16:9). Se miden sobre 1920x1080 y se guardan como fracciones para
// que funcionen igual con capturas de 1913x1076 o de otra resolución 16:9.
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

/** Panel de detalle del echo seleccionado (derecha). */
export const DETAIL = {
  name: R(1315, 112, 560, 62),
  /** "+25" seguido del icono del set */
  levelAndSet: R(1318, 188, 130, 48),
  cost: R(1325, 240, 140, 45),
  /** Etiquetas de estadísticas (sin el icono de la izquierda) */
  statLabels: R(1360, 450, 375, 420),
  /** Valores de estadísticas, alineados a la derecha */
  statValues: R(1735, 450, 132, 420),
  /** Zona donde aparece "En uso: <personaje>" */
  equipped: R(1355, 850, 515, 75),
};

/** Cuadrícula de echoes (izquierda): 6 columnas, filas con desplazamiento libre. */
export const GRID = {
  /** Centro X de cada columna */
  columnCentersX: [245, 421, 597, 773, 949, 1125].map((x) => x / W),
  /** Ancho aproximado de una tarjeta */
  cardWidth: 140 / W,
  /** Zona visible de la cuadrícula (para no hacer clic fuera) */
  visibleTop: 125 / H,
  visibleBottom: 905 / H,
  /** Alto de una fila (tarjeta + separación) */
  rowPitch: 212 / H,
  /**
   * Desde la línea dorada inferior de la imagen de la tarjeta hasta el punto
   * donde se hace clic (centro de la imagen).
   */
  clickOffsetFromGoldLine: -75 / H,
  /** Punto donde girar la rueda del ratón para desplazar la cuadrícula */
  scrollPoint: { x: 685 / W, y: 520 / H },
};
