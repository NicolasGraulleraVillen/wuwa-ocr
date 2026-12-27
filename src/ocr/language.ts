// Game language. Exported names are always Spanish (that is what the website imports):
// text is read and matched in the game's language, then echo and character are translated.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import echoList from "../data/game/echoes.json" with { type: "json" };
import sonataSets from "../data/game/sonata-sets.json" with { type: "json" };
import { loadKnownNames } from "./assets.ts";

export type GameLang = "es" | "en";

export interface LanguageNames {
  knownEchoNames: string[];
  knownCharacters: string[];
  /** Name in the game's language; sets are always Spanish (the icon templates use those names) */
  echoCatalog: { name: string; cost: number; sets: string[] }[];
  /** Name as read → Spanish name */
  toSpanishEcho(name: string): string;
  toSpanishCharacter(name: string): string;
}

export function loadNames(lang: GameLang): LanguageNames {
  const setName = new Map((sonataSets.sets as Array<{ id: number; name: { es: string } }>).map((s) => [s.id, s.name.es]));
  const echoes = echoList.echoes as Array<{ name: { es: string; en: string }; cost: number; sets: number[] }>;
  const echoCatalog = echoes.map((e) => ({ name: e.name[lang], cost: e.cost, sets: e.sets.map((id) => setName.get(id) ?? String(id)) }));
  const known = loadKnownNames();
  if (lang === "es") {
    return { knownEchoNames: known.echoes, knownCharacters: known.characters, echoCatalog, toSpanishEcho: (n) => n, toSpanishCharacter: (n) => n };
  }
  const file = fileURLToPath(new URL("./data/character-names-en.json", import.meta.url));
  const { characters } = JSON.parse(readFileSync(file, "utf8")) as { characters: Record<string, string> };
  const esEcho = new Map(echoes.map((e) => [e.name.en, e.name.es]));
  const esCharacter = new Map(Object.entries(characters).map(([es, en]) => [en, es]));
  return {
    knownEchoNames: echoCatalog.map((e) => e.name),
    knownCharacters: [...esCharacter.keys()],
    echoCatalog,
    toSpanishEcho: (n) => esEcho.get(n) ?? n,
    toSpanishCharacter: (n) => esCharacter.get(n) ?? n,
  };
}
