// Carga de los recursos del OCR que viven junto al código (plantillas de sets).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { decodePng } from "./image.ts";
import { SetIconMatcher, splitSprite } from "./setIcons.ts";

const dataFile = (name: string) => fileURLToPath(new URL(`./data/${name}`, import.meta.url));

export function loadSetIconMatcher(): SetIconMatcher {
  const sprite = decodePng(readFileSync(dataFile("set-icons.png")));
  const { names } = JSON.parse(readFileSync(dataFile("set-icons.json"), "utf8")) as { names: string[] };
  return new SetIconMatcher(splitSprite(sprite, names));
}

export interface KnownNames {
  echoes: string[];
  characters: string[];
}

export function loadKnownNames(): KnownNames {
  const { echoes, characters } = JSON.parse(readFileSync(dataFile("known-names.json"), "utf8")) as KnownNames;
  return { echoes, characters };
}
