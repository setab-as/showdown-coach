import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReplayData } from '@fulllifegames/replay-core';
import type { priceGame } from './engine/price-game.ts';
import { sideOf } from './fetch.ts';
import { SAFE_ID, saveJson } from './files.ts';
import { findHabitTurns } from './habits.ts';
import { readGame } from './read-game.ts';
import type { SetData } from './set-data.ts';
import { teamFor } from './teams.ts';
import type { Game, HabitTurn, PricedGame, Side } from './types.ts';

export type PriceJob = Parameters<typeof priceGame>[0];
export interface PriceRun { priced: PricedGame[]; failed: { id: string; reason: string }[] }

// Raise this whenever src/engine/ or a package it prices with changes what a price means, so saved prices are redone.
const PRICING_VERSION = 1;

const ENGINE_VERSION: string = JSON.parse(readFileSync(
  new URL('../node_modules/@fulllifegames/eval-engine/package.json', import.meta.url), 'utf8')).version;

/** What a saved price depends on. A save with another tag is priced again. */
export function pricedWithTag(teamText: string | null, habits: HabitTurn[]): string {
  const hash = createHash('sha256').update(JSON.stringify([teamText, habits])).digest('hex').slice(0, 12);
  return `engine ${ENGINE_VERSION}, pricing ${PRICING_VERSION}, ${hash}`;
}

function read(replay: ReplayData, side: Side, teamText: string | null): Game {
  try {
    return readGame(replay, side, teamText);
  } catch (error) {
    throw new Error(`the replay could not be read (${(error as Error).message})`);
  }
}

/** Whether a saved file holds what is read from it. */
function isPricedGame(data: unknown): data is PricedGame {
  const saved = data as Partial<PricedGame> | null;
  return Array.isArray(saved?.notRebuilt) && Array.isArray(saved.turns) && saved.turns.every(turn =>
    typeof turn?.habit === 'string' && typeof turn.turn === 'number'
    && [turn.cost, turn.costExpected].every(points => points === null || typeof points === 'number'));
}

/** The saved prices of this game, or null when it has to be priced. */
async function loadSaved(path: string, id: string, pricedWith: string): Promise<PricedGame | null> {
  try {
    const data: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isPricedGame(data) && data.id === id && data.pricedWith === pricedWith ? data : null;
  } catch {
    return null;
  }
}

/** Prices the habits of many games, several at a time. Each is saved in `dir`, so a stopped run resumes. */
export async function priceAll({ games, user, teams, data, dir, workers = 1, price, onProgress }: {
  games: ReplayData[]; user: string; teams: string[]; data: SetData; dir: string;
  workers?: number;
  price: (job: PriceJob) => Promise<PricedGame>;
  onProgress?: (done: number, total: number, id: string) => void;
}): Promise<PriceRun> {
  await mkdir(dir, { recursive: true });

  /** The saved prices where they still hold, else new ones. */
  async function priceOne(replay: ReplayData): Promise<PricedGame> {
    const side = sideOf(replay, user);
    if (!side) throw new Error(`${user} did not play this game`);
    const teamText = teamFor(replay.log, side, teams);
    const game = read(replay, side, teamText);
    const habits = findHabitTurns(game);
    const pricedWith = pricedWithTag(teamText, habits);
    const path = SAFE_ID.test(replay.id) ? join(dir, `${replay.id}.json`) : null;

    const saved = path && await loadSaved(path, replay.id, pricedWith);
    if (saved) {
      // The facts come from the game as just read, so that a fix to the reading is not hidden by an old save.
      const { id, opponent, result, teamKnown, luck } = game;
      return { id, opponent, result, teamKnown, turns: saved.turns, notRebuilt: saved.notRebuilt, luck, pricedWith };
    }

    const priced = await price({ replay, game, habits, teamText, data, pricedWith });
    // A price that cannot be saved is still good for this run.
    if (path) await saveJson(path, priced).catch(() => {});
    return priced;
  }

  // Outcomes are kept by position, so they come out in the order of the games, not the order they finished.
  const outcomes: ({ priced: PricedGame } | { failed: PriceRun['failed'][number] })[] = [];
  let next = 0;
  let done = 0;
  async function takeGames(): Promise<void> {
    while (next < games.length) {
      const index = next++;
      const replay = games[index]!;
      try {
        outcomes[index] = { priced: await priceOne(replay) };
      } catch (error) {
        outcomes[index] = { failed: { id: replay.id, reason: (error as Error).message } };
      }
      onProgress?.(++done, games.length, replay.id);
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, workers), games.length) }, takeGames));

  return {
    priced: outcomes.flatMap(each => 'priced' in each ? [each.priced] : []),
    failed: outcomes.flatMap(each => 'failed' in each ? [each.failed] : []),
  };
}
