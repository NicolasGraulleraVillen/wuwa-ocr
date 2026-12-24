export type StatType =
  | "HP"
  | "ATK"
  | "DEF"
  | "HP_PERCENT"
  | "ATK_PERCENT"
  | "DEF_PERCENT"
  | "CRIT_RATE"
  | "CRIT_DAMAGE"
  | "ENERGY_REGEN"
  | "ELEMENTAL_DMG"
  | "HEALING_BONUS"
  | "BASIC_ATTACK_DMG_BONUS"
  | "HEAVY_ATTACK_DMG_BONUS"
  | "RESONANCE_SKILL_DMG_BONUS"
  | "RESONANCE_LIBERATION_DMG_BONUS"
  | "ECHO_SKILL_DMG_BONUS"
  | "INTRO_SKILL_DMG_BONUS"
  | "OUTRO_SKILL_DMG_BONUS"
  | "PHYSICAL_DMG";

/** HAVOC se muestra como "Destrucción" en el cliente español. */
export type Element = "AERO" | "ELECTRO" | "FUSION" | "GLACIO" | "HAVOC" | "SPECTRO";

type NonElementalStatType = Exclude<StatType, "ELEMENTAL_DMG">;

//Si `stat` es `ELEMENTAL_DMG`, `element` es obligatorio.
export type StatRoll =
  | { stat: NonElementalStatType; value: number }
  | { stat: "ELEMENTAL_DMG"; value: number; element: Element };
