// The usage stats parser is adapted from PS Dashboard's src/lib/smogon/stats-parse.ts, and reading OU before
// Ubers follows its src/lib/smogon-sets.ts (https://github.com/FullLifeGames/PSDashboard, MIT licence, see
// THIRD_PARTY_NOTICES.md).
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  sourceDetail, toId,
  type PokemonUsageStats, type SmogonUsageStats, type UsageProbability, type UsageSpread,
} from '@fulllifegames/replay-core';
import { Dex } from '@pkmn/dex';
import type { FetchJson } from './fetch.ts';

export interface SetData {
  usage: SmogonUsageStats | null;
  topTera: Map<string, string>;           // species id to its most used Tera type
  published: Record<string, unknown>[];   // the saved files, OU first, then Ubers
  notices: string[];
}

const ADDRESSES = ['https://data.pkmn.cc', 'https://pkmn.github.io/smogon/data'];
const FORMATS = ['gen9ou', 'gen9ubers'];   // OU first; Ubers only adds what OU does not list

type Shares = Record<string, number>;
interface StatsEntry {
  count?: number;
  abilities?: Shares; items?: Shares; moves?: Shares; spreads?: Shares; teammates?: Shares; teraTypes?: Shares;
}
interface StatsFile { pokemon: Record<string, StatsEntry>; info?: { month?: string } }
type SetsFile = Record<string, unknown>;   // species to its named sets

function isFilledObject(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null && !Array.isArray(data) && Object.keys(data).length > 0;
}
const isFilledTable = (data: unknown): boolean => isFilledObject(data) && Object.values(data).every(isFilledObject);
const isStatsFile = (data: unknown): data is StatsFile => isFilledObject(data) && isFilledTable(data.pokemon);
const isSetsFile = (data: unknown): data is SetsFile => isFilledTable(data);

/**
 * The file at `path`, from `dir` if it was saved before, else downloaded and saved. Null when neither address
 * gives a usable one. A saved file is never refreshed, so that prices stay comparable between runs.
 */
async function loadFile<T>(
  path: string, isValid: (data: unknown) => data is T, dir: string, fetchJson: FetchJson,
): Promise<T | null> {
  const saved = join(dir, path.replace('/', '-'));
  try {
    const data: unknown = JSON.parse(await readFile(saved, 'utf8'));
    if (isValid(data)) return data;
  } catch {
    // Not saved yet, or unreadable: download it.
  }
  for (const address of ADDRESSES) {
    let data: unknown;
    try {
      data = await fetchJson(`${address}/${path}`);
    } catch {
      continue;
    }
    if (!isValid(data)) continue;
    // Renaming is all or nothing, so a stopped run leaves no half file behind.
    await writeFile(`${saved}.tmp`, JSON.stringify(data));
    await rename(`${saved}.tmp`, saved);
    return data;
  }
  return null;
}

/** The OU file and then the Ubers file of one kind. Empty without the OU file: Ubers cannot stand in for it. */
async function loadKind<T>(
  kind: 'stats' | 'sets', isValid: (data: unknown) => data is T, dir: string, fetchJson: FetchJson,
): Promise<{ format: string; file: T }[]> {
  const found: { format: string; file: T }[] = [];
  for (const format of FORMATS) {
    const file = await loadFile(`${kind}/${format}.json`, isValid, dir, fetchJson);
    if (file) found.push({ format, file });
    else if (!found.length) break;
  }
  return found;
}

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
const positive = (shares: Shares = {}) => Object.entries(shares).filter(([, share]) => share > 0);
const byShare = (a: UsageProbability, b: UsageProbability) =>
  b.probability - a.probability || a.value.localeCompare(b.value);

/** A share is a fraction of 1, though a few files give percentages. */
function rows(shares: Shares | undefined, places: number, detail: string): UsageProbability[] {
  return positive(shares)
    .map(([value, share]) => ({
      value: value.trim(),
      probability: round(share <= 1 ? share : Math.min(1, share / 100), places),
      sourceDetail: detail,
    }))
    .filter(row => row.value && row.probability > 0 && toId(row.value) !== 'nothing')
    .sort(byShare);
}

/** A spread is written as `Jolly:0/252/4/0/0/252`. */
function spreadRows(shares: Shares | undefined, detail: string): UsageSpread[] {
  return rows(shares, 3, detail).flatMap(row => {
    const [nature, evText] = row.value.split(':');
    const evs = evText?.split('/').map(part => Number.parseInt(part, 10));
    if (!nature || evs?.length !== 6 || !evs.every(Number.isFinite)) return [];
    const [hp, atk, def, spa, spd, spe] = evs as [number, number, number, number, number, number];
    return [{ ...row, nature, evs: { hp, atk, def, spa, spd, spe } }];
  });
}

function parseStats(file: StatsFile, format: string): SmogonUsageStats {
  const month = file.info?.month ?? 'latest';
  const detail = sourceDetail(format, month);
  const pokemon: Record<string, PokemonUsageStats> = {};
  for (const [name, entry] of Object.entries(file.pokemon)) {
    const teammates = rows(entry.teammates, 4, detail);
    pokemon[toId(name)] = {
      species: name.trim(),
      rawCount: entry.count ?? 0,
      abilities: rows(entry.abilities, 3, detail),
      items: rows(entry.items, 3, detail),
      moves: rows(entry.moves, 3, detail),
      spreads: spreadRows(entry.spreads, detail),
      ...(teammates.length ? { teammates } : {}),
    };
  }
  return { format, month, source: `${ADDRESSES[0]}/stats/${format}.json`, pokemon };
}

/** Each species' most used Tera type, which the usage stats type has no room for. */
function topTeraTypes(file: StatsFile): [string, string][] {
  return Object.entries(file.pokemon).flatMap(([name, entry]): [string, string][] => {
    const top = positive(entry.teraTypes)
      .filter(([type]) => Dex.types.get(type).exists)
      .sort((a, b) => b[1] - a[1])[0];
    return top ? [[toId(name), Dex.types.get(top[0]).name]] : [];
  });
}

/** The usage stats and published sets, saved in `dir`. A file that cannot be had is left out and noted. */
export async function loadSetData({ dir, fetchJson }: { dir: string; fetchJson: FetchJson }): Promise<SetData> {
  await mkdir(dir, { recursive: true });
  const stats = await loadKind('stats', isStatsFile, dir, fetchJson);
  const sets = await loadKind('sets', isSetsFile, dir, fetchJson);

  // Later entries win below, so both merges take the files in reverse: OU overwrites Ubers.
  const parsed = stats.map(({ format, file }) => parseStats(file, format));
  const usage: SmogonUsageStats | null = parsed[0]
    ? { ...parsed[0], pokemon: Object.assign({}, ...parsed.toReversed().map(each => each.pokemon)) }
    : null;
  const topTera = new Map(stats.toReversed().flatMap(({ file }) => topTeraTypes(file)));

  const notices: string[] = [];
  if (!stats.length) notices.push('Could not load usage stats, so guesses about hidden sets will be weaker.');
  if (!sets.length) notices.push('Could not load published sets, so guesses about hidden sets will be weaker.');
  return { usage, topTera, published: sets.map(({ file }) => file), notices };
}
