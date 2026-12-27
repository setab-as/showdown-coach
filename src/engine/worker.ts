// Runs in a worker thread and prices the games it is sent, one at a time.
import { parentPort, workerData } from 'node:worker_threads';
import type { PriceJob } from '../price-all.ts';
import type { SetData } from '../set-data.ts';
import { priceGame } from './price-game.ts';
import type { PriceReply } from './threads.ts';

const { data } = workerData as { data: SetData };

parentPort!.on('message', async (job: Omit<PriceJob, 'data'>) => {
  let reply: PriceReply;
  try {
    reply = { priced: await priceGame({ ...job, data }) };
  } catch (error) {
    reply = { error: (error as Error).message };
  }
  parentPort!.postMessage(reply);
});
