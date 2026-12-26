import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parsePastedTeam, toId } from '@fulllifegames/replay-core';
import { Dex } from '@pkmn/dex';
import type { Side } from './types.ts';

/** The player's saved teams: the text of every .txt file in `dir`, in name order. */
export async function loadTeams(dir: string): Promise<string[]> {
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const names = files.filter(file => file.endsWith('.txt')).sort();
  return Promise.all(names.map(name => readFile(join(dir, name), 'utf8')));
}

/** Team preview hides some forms, as in `Urshifu-*`: those match any form of the species. */
export function isShownAs(species: string, shown: string): boolean {
  const set = Dex.species.get(species);
  return shown.endsWith('-*')
    ? toId(set.baseSpecies) === toId(Dex.species.get(shown.slice(0, -2)).baseSpecies)
    : toId(set.name) === toId(Dex.species.get(shown).name);
}

/** The first team made of the six species that `side` showed at team preview, or null. */
export function teamFor(log: string, side: Side, teams: string[]): string | null {
  // A preview line reads |poke|p1|Species, L50, M|
  const preview = log.split('\n')
    .filter(line => line.startsWith(`|poke|${side}|`))
    .map(line => line.split('|')[3]!.split(',')[0]!.trim())
    // Exact names first, so that a hidden form does not take the set an exact name needs.
    .sort((a, b) => Number(a.endsWith('-*')) - Number(b.endsWith('-*')));
  if (!preview.length) return null;

  return teams.find(team => {
    const unused = parsePastedTeam(team).map(set => set.species);
    return unused.length === preview.length && preview.every(shown => {
      const index = unused.findIndex(species => isShownAs(species, shown));
      if (index >= 0) unused.splice(index, 1);
      return index >= 0;
    });
  }) ?? null;
}
