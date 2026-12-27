// Stands in for src/engine/worker.ts, without any pricing. What it does depends on the id of the game.
import { parentPort, threadId, workerData } from 'node:worker_threads';
import type { PriceJob } from '../../src/price-all.ts';

parentPort!.on('message', ({ replay, game, pricedWith }: PriceJob) => {
  if (replay.id === 'gen9ou-exit') process.exit(1);
  if (replay.id === 'gen9ou-crash') setImmediate(() => { throw new Error('the thread crashed'); });
  else if (replay.id === 'gen9ou-error') parentPort!.postMessage({ error: 'the engine gave up' });
  else {
    const { id, opponent, result, teamKnown, luck } = game;
    // The notices and the thread show what the worker was given, and which worker it was.
    const notRebuilt: number[] = [threadId];
    const turns = workerData.data.notices;
    parentPort!.postMessage({ priced: { id, opponent, result, teamKnown, turns, notRebuilt, luck, pricedWith } });
  }
});
