// Nombres en inglés para lo que se muestra en la consola y en los avisos.
// Si el nombre ya está en inglés (o no se conoce), se devuelve tal cual.
import echoList from "../data/game/echoes.json" with { type: "json" };
import sonataSets from "../data/game/sonata-sets.json" with { type: "json" };

type Named = { name: { es: string; en: string } };
const byEs = (list: Named[]) => new Map(list.map((x) => [x.name.es, x.name.en]));
const echoes = byEs(echoList.echoes as Named[]);
const sets = byEs(sonataSets.sets as Named[]);

export const englishEcho = (name: string): string => echoes.get(name) ?? name;
export const englishSet = (name: string): string => sets.get(name) ?? name;
