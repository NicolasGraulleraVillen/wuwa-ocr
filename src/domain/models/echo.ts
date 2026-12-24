import type { StatRoll } from "./stat.ts";

export type EchoCost = 1 | 3 | 4;

export interface SetBonus {
  mechanicId: string;
  params: Record<string, number>;
}

export interface SetBonusTier {
  pieceCount: 2 | 3 | 5;
  bonus: SetBonus;
}

export interface EchoSetDef {
  id: string;
  name: string;
  bonuses: SetBonusTier[];
}

export interface EchoInstance {
  instanceId: string;
  /** Nombre del echo (p. ej. "Polilla de Vacío"). Dos copias del mismo nombre solo cuentan una vez para el set. */
  name?: string;
  /** Personaje que lo lleva equipado, si lo hay. */
  equippedBy?: string | null;
  /** Lectura del OCR que no cuadra con los datos del juego: pendiente de revisar. */
  doubtful?: boolean;
  issues?: string[];
  locked?: boolean;
  /** Referencia a EchoSetDef.id — catálogo, no se embebe el set completo */
  setId: string;
  cost: EchoCost;
  level: number;
  primaryMainStat: StatRoll;
  secondaryMainStat: StatRoll;
  subStats: StatRoll[];
}
