// English names for what is shown in the console and in warnings.
// A name that is already English (or unknown) is returned as is.
import echoList from "../data/game/echoes.json" with { type: "json" };
import sonataSets from "../data/game/sonata-sets.json" with { type: "json" };

type Named = { name: { es: string; en: string } };
const byEs = (list: Named[]) => new Map(list.map((x) => [x.name.es, x.name.en]));
const echoes = byEs(echoList.echoes as Named[]);
const sets = byEs(sonataSets.sets as Named[]);

export const englishEcho = (name: string): string => echoes.get(name) ?? name;
export const englishSet = (name: string): string => sets.get(name) ?? name;
