import type { StatRoll } from "./stat.ts";

export type EchoCost = 1 | 3 | 4;

/** An echo as it is written to the export file. */
export interface EchoInstance {
  instanceId: string;
  /** Echo name (e.g. "Polilla de Vacío"). */
  name?: string;
  /** Character that has it equipped, if any. */
  equippedBy?: string | null;
  /** A reading that does not match the game data: pending review. */
  doubtful?: boolean;
  issues?: string[];
  /** Sonata set id (see src/data/game/sonata-sets.json). */
  setId: string;
  cost: EchoCost;
  level: number;
  primaryMainStat: StatRoll;
  secondaryMainStat: StatRoll;
  subStats: StatRoll[];
}
