// Adapted from PS Dashboard's src/lib/smogon-sets.ts (https://github.com/FullLifeGames/PSDashboard, MIT licence, see
// THIRD_PARTY_NOTICES.md).
import {
  generationsFor, toId, type PokemonSetAssumption, type SetAssumption, type SmogonSetAssumptions,
} from '@fulllifegames/replay-core';
import type { ID } from '@pkmn/data';
import { Smogon } from '@pkmn/smogon';

type SetsFile = Record<string, unknown>;
type SmogonSet = Awaited<ReturnType<Smogon['sets']>>[number];
/** A set as the file has it, with every option of a slot. @pkmn/smogon keeps only the first. */
type FileSet = { item?: string | string[]; moves: (string | string[])[] };

export interface PublishedSets {
  assumptions: SmogonSetAssumptions | null;
  /** The Tera type of the species' set that shares the most moves with `moves`, or null. */
  teraTypeFor(species: string, moves: string[]): string | null;
}

const FORMATS = ['gen9ou', 'gen9ubers'] as ID[];   // the order of the files in `SetData.published`
const MAX_ALTERNATIVES = 7;

const firstOf = (slot: string | string[]) => Array.isArray(slot) ? slot[0]! : slot;
const movesOf = (set: SmogonSet) => (set.moves ?? []) as string[];

function inFile(file: SetsFile, species: string, set: SmogonSet): FileSet | undefined {
  const moves = movesOf(set);
  // Some forms are listed under another name, such as that of their base species.
  return ([file[species], ...Object.values(file)] as (Record<string, FileSet> | undefined)[])
    .map(sets => sets?.[set.name!])
    .find(found => found?.moves.length === moves.length
      && found.moves.every((slot, i) => firstOf(slot) === moves[i]));
}

function assume(value: string, slot: string | string[] | undefined, sourceDetail: string): SetAssumption {
  return Array.isArray(slot) && slot.length > 1 ? { value, sourceDetail, options: [...slot] } : { value, sourceDetail };
}

function assumeSpread(set: SmogonSet, sourceDetail: string): PokemonSetAssumption['spread'] {
  if (!set.nature && !set.evs) return undefined;
  const nature = set.nature || 'Hardy';
  const evs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...set.evs };
  return { value: `${nature}:${Object.values(evs).join('/')}`, sourceDetail, nature, evs };
}

function assumeSet(species: string, set: SmogonSet, file: SetsFile, sourceDetail: string): PokemonSetAssumption {
  const listed = inFile(file, species, set);
  return {
    species,
    sourceDetail,
    ability: set.ability ? { value: set.ability, sourceDetail } : undefined,
    item: set.item ? assume(set.item, listed?.item, sourceDetail) : undefined,
    moves: movesOf(set).slice(0, 4).map((move, i) => assume(move, listed?.moves[i], sourceDetail)),
    spread: assumeSpread(set, sourceDetail),
    ...(set.ivs && Object.keys(set.ivs).length ? { ivs: { ...set.ivs } } : {}),
  };
}

/** What the published sets say about these species. `files` are the OU file and then the Ubers file. */
export async function readPublishedSets(files: SetsFile[], speciesNames: string[]): Promise<PublishedSets> {
  const gen = generationsFor('').get(9);
  const sources = files.map((file, i) => ({
    file, format: FORMATS[i]!, smogon: new Smogon(async () => ({ json: async () => file }), true),
  }));
  const pokemon: Record<string, PokemonSetAssumption> = {};
  const found = new Map<string, SmogonSet[]>();
  for (const species of new Set(speciesNames)) {
    for (const { file, format, smogon } of sources) {
      const sets = await smogon.sets(gen, species, format);
      if (!sets.length) continue;
      const [first, ...others] = sets.slice(0, 1 + MAX_ALTERNATIVES)
        .map(set => assumeSet(species, set, file, `Smogon sets ${format}`));
      pokemon[toId(species)] = others.length ? { ...first!, alternatives: others } : first!;
      found.set(toId(species), sets);
      break;
    }
  }
  return {
    assumptions: found.size ? { format: FORMATS[0]!, source: 'https://data.pkmn.cc', pokemon } : null,
    teraTypeFor(species, moves) {
      const known = new Set(moves.map(toId));
      const shared = (set: SmogonSet) => movesOf(set).filter(move => known.has(toId(move))).length;
      const [closest] = (found.get(toId(species)) ?? [])
        .filter(set => set.teraType).sort((a, b) => shared(b) - shared(a));
      return closest?.teraType ?? null;
    },
  };
}
