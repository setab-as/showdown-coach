import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { toId, type ReplayData } from '@fulllifegames/replay-core';
import { SAFE_ID, saveJson } from './files.ts';
import type { Side } from './types.ts';

export type FetchJson = (url: string) => Promise<unknown>;
export interface FoundGames { games: ReplayData[]; notice: string | null }

const SITE = 'https://replay.pokemonshowdown.com';
const PAGE_SIZE = 51;                  // a page this long has another one after it

interface SearchResult { id: string; uploadtime: number }

export function sideOf(replay: Pick<ReplayData, 'players'>, user: string): Side | null {
  const index = replay.players.findIndex(player => toId(player) === toId(user));
  return index === 0 ? 'p1' : index === 1 ? 'p2' : null;
}

/** A replay can be saved while the game is still being played. Only a finished one has a result line. */
function isFinished(replay: ReplayData): boolean {
  return /^\|(win\||tie(\||\r?$))/m.test(replay.log);   // not |tier|, which every log has
}

/** A game worth reading: the user played it, it reached turn 5 and it is over. */
function isUsable(replay: ReplayData, user: string): boolean {
  return sideOf(replay, user) !== null && /^\|turn\|5\r?$/m.test(replay.log) && isFinished(replay);
}

function isReplay(data: unknown): data is ReplayData {
  const replay = data as Partial<ReplayData> | null | undefined;
  return typeof replay?.id === 'string' && typeof replay.log === 'string'
    && typeof replay.uploadtime === 'number' && Array.isArray(replay.players)
    && replay.players.every(player => typeof player === 'string');
}

function isSearchResult(data: unknown): data is SearchResult {
  return typeof (data as Partial<SearchResult> | null | undefined)?.id === 'string';
}

/** The replay in this file, or null when there is none to read. */
async function readReplay(path: string): Promise<ReplayData | null> {
  try {
    const data: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isReplay(data) ? data : null;
  } catch {
    return null;
  }
}

async function savedGames(dir: string, user: string): Promise<ReplayData[]> {
  const games: ReplayData[] = [];
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.json')) continue;
    const replay = await readReplay(join(dir, file));
    if (replay?.formatid === 'gen9ou' && isUsable(replay, user)) games.push(replay);
  }
  return games.sort((a, b) => b.uploadtime - a.uploadtime);
}

/** The user's newest games, from Showdown where possible and from `dir` when it cannot be reached. */
export async function findGames(options: {
  user: string; count: number; dir: string; fetchJson: FetchJson; pauseMs?: number;
}): Promise<FoundGames> {
  const { user, count, dir, fetchJson, pauseMs = 500 } = options;
  await mkdir(dir, { recursive: true });

  let asked = false;
  /** Undefined when the request fails. */
  async function request(url: string): Promise<unknown> {
    if (asked) await sleep(pauseMs);
    asked = true;
    try {
      return await fetchJson(url);
    } catch {
      return undefined;
    }
  }

  const searchUrl = `${SITE}/search.json?user=${encodeURIComponent(user)}&format=gen9ou`;
  const games: ReplayData[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let offline = false;
  let url = searchUrl;

  search: while (games.length < count) {
    const page = await request(url);
    if (!Array.isArray(page)) {
      offline = true;
      break;
    }
    const results = page.filter(isSearchResult);
    const fresh = results.filter(result => !seen.has(result.id));
    for (const { id } of fresh) {
      if (games.length === count) break;
      seen.add(id);
      if (!SAFE_ID.test(id)) continue;
      const path = join(dir, `${id}.json`);
      let replay = await readReplay(path);
      if (!replay || !isFinished(replay)) {
        const data = await request(`${SITE}/${id}.json`);
        if (isReplay(data)) {
          replay = data;
          // Not saved while unfinished, so that a later run picks up the finished game.
          if (isFinished(replay)) await saveJson(path, replay);
        } else if (Array.isArray(await request(searchUrl))) {
          skipped++;   // search still answers, so only this replay is at fault
        } else {
          offline = true;
          break search;
        }
      }
      if (replay && isUsable(replay, user)) games.push(replay);
    }
    if (page.length < PAGE_SIZE || fresh.length === 0) break;
    url = `${searchUrl}&before=${results.at(-1)!.uploadtime}`;
  }

  const notices: string[] = [];
  if (offline) {
    const fetched = new Set(games.map(game => game.id));
    const saved = (await savedGames(dir, user)).filter(game => !fetched.has(game.id));
    const added = saved.slice(0, count - games.length);
    games.push(...added);
    games.sort((a, b) => b.uploadtime - a.uploadtime);
    notices.push(added.length
      ? `Could not reach Showdown. Added ${added.length} saved ${added.length === 1 ? 'game' : 'games'}.`
      : 'Could not reach Showdown, and no saved games were found to fill in.');
  }
  if (skipped) {
    notices.push(`Skipped ${skipped} ${skipped === 1 ? 'replay' : 'replays'} that could not be downloaded.`);
  }
  if (!games.length && !offline && !skipped) {
    // `seen` is empty only when the search itself returned nothing.
    notices.push(seen.size
      ? `${user} has public Gen 9 OU replays, but none is a finished game that reached turn 5.`
      : `No public Gen 9 OU replays found for ${user}. Only battles saved as public replays can be read.`);
  }
  return { games, notice: notices.join(' ') || null };
}
