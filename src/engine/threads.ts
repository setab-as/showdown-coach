// Starts, reuses and closes the threads that price games.
import { Worker } from 'node:worker_threads';
import type { PriceJob } from '../price-all.ts';
import type { SetData } from '../set-data.ts';
import type { PricedGame } from '../types.ts';

const WORKER = new URL('./worker.ts', import.meta.url);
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
