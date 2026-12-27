import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { availableParallelism, freemem } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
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

const WORKER = new URL('./engine/worker.ts', import.meta.url);
const BYTES_PER_WORKER = 1024 ** 3;   // a worker was measured at just under this while pricing

/** What a worker sends back for one job. */
export type PriceReply = { priced: PricedGame } | { error: string };

/** One core is left free, and no more workers are started than fit in free memory. */
export function defaultWorkers(cores: number, freeBytes: number): number {
  return Math.max(1, Math.min(cores - 1, Math.floor(freeBytes / BYTES_PER_WORKER)));
}

/**
 * Prices games in worker threads. A thread is started when a job finds none waiting, so there are never more than
 * the jobs running at once. Each is given the set data when it starts, because that is several megabytes.
 */
export function startThreads(data: SetData, script: URL = WORKER) {
  const waiting: Worker[] = [];
  const running = new Set<Worker>();
  const jobs = new Map<Worker, { done: (priced: PricedGame) => void; failed: (error: Error) => void }>();

  /** A worker that stops is forgotten, so that the next job starts another. */
  function drop(worker: Worker, reason: string): void {
    running.delete(worker);
    if (waiting.includes(worker)) waiting.splice(waiting.indexOf(worker), 1);
    jobs.get(worker)?.failed(new Error(`the pricing worker stopped (${reason})`));
    jobs.delete(worker);
  }

  function start(): Worker {
    const worker = new Worker(script, { workerData: { data } });
    running.add(worker);
    worker.on('message', (reply: PriceReply) => {
      const job = jobs.get(worker);
      jobs.delete(worker);
      waiting.push(worker);
      if ('priced' in reply) job?.done(reply.priced);
      else job?.failed(new Error(reply.error));
    });
    // An error is followed by an exit, by which time the job has already been told why.
    worker.on('error', error => drop(worker, error.message));
    worker.on('exit', code => drop(worker, `exit code ${code}`));
    return worker;
  }

  return {
    price({ data: _, ...job }: PriceJob): Promise<PricedGame> {
      return new Promise((done, failed) => {
        const worker = waiting.pop() ?? start();
        jobs.set(worker, { done, failed });
        worker.postMessage(job);
      });
    },
    async close(): Promise<void> {
      await Promise.all([...running].map(worker => worker.terminate()));
    },
  };
}

const shortHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 12);

/** Stands for the usage stats, Tera types and published sets. The notices do not change a price. */
export function setDataTag({ usage, topTera, published }: SetData): string {
  return shortHash([usage, [...topTera], published]);
}

/** What a saved price depends on. A save with another tag is priced again. */
export function pricedWithTag(teamText: string | null, habits: HabitTurn[], dataTag: string): string {
  return `engine ${ENGINE_VERSION}, pricing ${PRICING_VERSION}, ${shortHash([teamText, habits, dataTag])}`;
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
export async function priceAll({ games, user, teams, data, dir, workers, price, onProgress }: {
  games: ReplayData[]; user: string; teams: string[]; data: SetData; dir: string;
  workers?: number;                                    // default: see defaultWorkers
  price?: (job: PriceJob) => Promise<PricedGame>;      // default: in worker threads
  onProgress?: (done: number, total: number, id: string) => void;
}): Promise<PriceRun> {
  await mkdir(dir, { recursive: true });
  const threads = price ? null : startThreads(data);
  const priceNew = price ?? threads!.price;
  const dataTag = setDataTag(data);   // once, because it is several megabytes to go through

  /** The saved prices where they still hold, else new ones. */
  async function priceOne(replay: ReplayData): Promise<PricedGame> {
    const side = sideOf(replay, user);
    if (!side) throw new Error(`${user} did not play this game`);
    const teamText = teamFor(replay.log, side, teams);
    const game = read(replay, side, teamText);
    const habits = findHabitTurns(game);
    const pricedWith = pricedWithTag(teamText, habits, dataTag);
    const path = SAFE_ID.test(replay.id) ? join(dir, `${replay.id}.json`) : null;

    const saved = path && await loadSaved(path, replay.id, pricedWith);
    if (saved) {
      // The facts come from the game as just read, so that a fix to the reading is not hidden by an old save.
      const { id, opponent, result, teamKnown, luck } = game;
      return { id, opponent, result, teamKnown, turns: saved.turns, notRebuilt: saved.notRebuilt, luck, pricedWith };
    }

    const priced = await priceNew({ replay, game, habits, teamText, data, pricedWith });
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
  const atOnce = Math.max(1, workers ?? defaultWorkers(availableParallelism(), freemem()));
  // Every game is finished with before the threads are shut down, also when one of the takers fails.
  const takers = await Promise.allSettled(Array.from({ length: Math.min(atOnce, games.length) }, takeGames));
  await threads?.close();
  const broken = takers.find(taker => taker.status === 'rejected');
  if (broken) throw broken.reason;

  return {
    priced: outcomes.flatMap(each => 'priced' in each ? [each.priced] : []),
    failed: outcomes.flatMap(each => 'failed' in each ? [each.failed] : []),
  };
}
