import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as tick, setTimeout as sleep } from 'node:timers/promises';
import type { Worker } from 'node:worker_threads';
import type { ReplayData } from '@fulllifegames/replay-core';
import { defaultWorkers, startThreads } from '../src/engine/threads.ts';
import { priceAll, pricedWithTag, setDataTag, type PriceJob } from '../src/price-all.ts';
import { readGame } from '../src/read-game.ts';
import type { SetData } from '../src/set-data.ts';
import type { HabitTurn, PricedGame } from '../src/types.ts';

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const shortGame = JSON.parse(fixture('short-game.json')) as ReplayData;
const teamText = fixture('short-game-team.txt');
const data: SetData = { usage: null, topTera: new Map(), published: [], notices: [] };

/** The short saved game under another id. */
const replay = (n: number): ReplayData => ({ ...shortGame, id: `gen9ou-${n}` });
const three = [replay(1), replay(2), replay(3)];
/** The first two turns, with one habit turn: real pricing of the whole game takes minutes. */
const opening: ReplayData = { ...shortGame, log: shortGame.log.slice(0, shortGame.log.indexOf('|turn|3\n')) };

/** What pricing gives back, without any pricing. */
const priced = ({ replay: { id }, game, pricedWith }: PriceJob): PricedGame => ({
  id, opponent: game.opponent, result: game.result, teamKnown: game.teamKnown, turns: [], notRebuilt: [],
  luck: game.luck, pricedWith,
});

/** A stand-in for pricing that records which games it was asked for. */
function fakePrice(before: (job: PriceJob) => unknown = () => {}) {
  const asked: string[] = [];
  const price = async (job: PriceJob) => {
    asked.push(job.replay.id);
    await before(job);
    return priced(job);
  };
  return { price, asked };
}

async function tempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'price-all-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const options = (dir: string) => ({ games: three, user: 'PlayerOne', teams: [teamText], data, dir, workers: 2 });
const ids = (games: { id: string }[]) => games.map(each => each.id);
const saved = async (dir: string, id: string) => JSON.parse(await readFile(join(dir, `${id}.json`), 'utf8'));

describe('priceAll', { concurrency: true }, () => {
  test('results keep the order of the games', async t => {
    const finished: string[] = [];
    const last = Promise.withResolvers<void>();
    const { price } = fakePrice(async ({ replay: { id } }) => {
      if (id === 'gen9ou-1') await last.promise;
      finished.push(id);
      if (id === 'gen9ou-3') last.resolve();
    });
    const run = await priceAll({ ...options(await tempDir(t)), price });
    assert.equal(finished.at(-1), 'gen9ou-1');
    assert.deepEqual(ids(run.priced), ids(three));
    assert.deepEqual(run.failed, []);
  });

  test('each price is asked for with the facts of the game', async t => {
    let job: PriceJob | undefined;
    const { price } = fakePrice(each => { job = each; });
    await priceAll({ ...options(await tempDir(t)), games: [shortGame], price });
    assert.deepEqual([job!.replay, job!.teamText, job!.data], [shortGame, teamText, data]);
    assert.equal(job!.game.opponent, 'PlayerTwo');
    assert.ok(job!.habits.length > 0);
    assert.equal(job!.pricedWith, pricedWithTag(teamText, job!.habits, setDataTag(data)));
  });

  test('saved games are not priced again', async t => {
    const dir = await tempDir(t);
    const first = await priceAll({ ...options(dir), price: fakePrice().price });
    const second = fakePrice();
    assert.deepEqual(await priceAll({ ...options(dir), price: second.price }), first);
    assert.deepEqual(second.asked, []);
    assert.deepEqual((await readdir(dir)).sort(), ['gen9ou-1.json', 'gen9ou-2.json', 'gen9ou-3.json']);
  });

  test('a changed team or rule prices the game again', async t => {
    const dir = await tempDir(t);
    await priceAll({ ...options(dir), price: fakePrice().price });
    const second = fakePrice();
    const edited = teamText.replace('- Draco Meteor', '- Dragon Pulse');
    assert.notEqual(edited, teamText);
    await priceAll({ ...options(dir), teams: [edited], price: second.price });
    assert.deepEqual(second.asked.sort(), ids(three));
  });

  test('other set data prices the game again', async t => {
    const dir = await tempDir(t);
    await priceAll({ ...options(dir), price: fakePrice().price });
    const filled: SetData = { ...data, published: [{ Latios: {} }] };
    const second = fakePrice();
    await priceAll({ ...options(dir), data: filled, price: second.price });
    assert.deepEqual(second.asked.sort(), ids(three));
    const third = fakePrice();
    await priceAll({ ...options(dir), data: { ...filled, notices: ['a notice'] }, price: third.price });
    assert.deepEqual(third.asked, []);
  });

  test('a half-written save is priced again', async t => {
    const dir = await tempDir(t);
    await writeFile(join(dir, 'gen9ou-1.json'), '{"id":');
    const { price, asked } = fakePrice();
    const run = await priceAll({ ...options(dir), games: [replay(1)], price });
    assert.deepEqual([asked, ids(run.priced), run.failed], [['gen9ou-1'], ['gen9ou-1'], []]);
    assert.equal((await saved(dir, 'gen9ou-1')).id, 'gen9ou-1');
  });

  test('a save that is not this game priced this way is priced again', async t => {
    const dir = await tempDir(t);
    await priceAll({ ...options(dir), price: fakePrice().price });
    const good = await saved(dir, 'gen9ou-1');
    await writeFile(join(dir, 'gen9ou-1.json'), JSON.stringify({ ...good, id: 'gen9ou-9' }));
    await writeFile(join(dir, 'gen9ou-2.json'), JSON.stringify({ ...good, id: 'gen9ou-2', pricedWith: 'old' }));
    await writeFile(join(dir, 'gen9ou-3.json'), JSON.stringify({ ...good, id: 'gen9ou-3', turns: [null] }));
    const { price, asked } = fakePrice();
    await priceAll({ ...options(dir), price });
    assert.deepEqual(asked.sort(), ids(three));
  });

  test('saved games take their facts from the log', async t => {
    const dir = await tempDir(t);
    const [first] = (await priceAll({ ...options(dir), games: [replay(1)], price: fakePrice().price })).priced;
    const turns = [{ habit: 'stayed-in', turn: 2, cost: 5, costExpected: null }];
    const stale = { against: { crits: 99, misses: 99, lostTurns: 99 }, inFavour: first!.luck.inFavour };
    await writeFile(join(dir, 'gen9ou-1.json'), JSON.stringify(
      { ...first, opponent: 'Old', result: 'tie', teamKnown: false, luck: stale, turns, notRebuilt: [4] }));
    const { price, asked } = fakePrice();
    const run = await priceAll({ ...options(dir), games: [replay(1)], price });
    assert.deepEqual(asked, []);
    assert.deepEqual(run.priced, [{ ...first, turns, notRebuilt: [4] }]);
  });

  test('one bad game does not stop the rest', async t => {
    const dir = await tempDir(t);
    const { price } = fakePrice(({ replay: { id } }) => {
      if (id === 'gen9ou-2') throw new Error('the engine gave up');
    });
    const run = await priceAll({ ...options(dir), price });
    assert.deepEqual(ids(run.priced), ['gen9ou-1', 'gen9ou-3']);
    assert.deepEqual(run.failed, [{ id: 'gen9ou-2', reason: 'the engine gave up' }]);
    assert.deepEqual((await readdir(dir)).sort(), ['gen9ou-1.json', 'gen9ou-3.json']);
  });

  test('games that are not the player’s or cannot be read fail in order', async t => {
    const games = [
      { ...replay(1), players: ['Someone', 'Else'] },
      replay(2),
      { ...replay(3), log: '|turn|1' },
    ];
    const { price, asked } = fakePrice();
    const run = await priceAll({ ...options(await tempDir(t)), games, price });
    assert.deepEqual([asked, ids(run.priced)], [['gen9ou-2'], ['gen9ou-2']]);
    assert.deepEqual(ids(run.failed), ['gen9ou-1', 'gen9ou-3']);
    assert.equal(run.failed[0]!.reason, 'PlayerOne did not play this game');
    assert.match(run.failed[1]!.reason, /^the replay could not be read/);
  });

  test('an id that is not a safe file name is priced but not saved', async t => {
    const dir = await tempDir(t);
    const games = [{ ...shortGame, id: '../escape' }];
    const run = await priceAll({ ...options(join(dir, 'prices')), games, price: fakePrice().price });
    assert.deepEqual(ids(run.priced), ['../escape']);
    assert.deepEqual(await readdir(dir), ['prices']);
    assert.deepEqual(await readdir(join(dir, 'prices')), []);
  });

  test('a price that cannot be saved is still returned', async t => {
    const dir = await tempDir(t);
    await mkdir(join(dir, 'gen9ou-1.json'));
    const run = await priceAll({ ...options(dir), games: [replay(1)], price: fakePrice().price });
    assert.deepEqual([ids(run.priced), run.failed], [['gen9ou-1'], []]);
  });

  test('never runs more than the worker limit', async t => {
    let running = 0;
    let most = 0;
    let pair = Promise.withResolvers<void>();
    const { price } = fakePrice(async () => {
      most = Math.max(most, ++running);
      // Each job waits for a second one, so that two do run at once, then leaves time for a third to show itself.
      const mine = pair;
      if (running === 2) {
        pair = Promise.withResolvers<void>();
        mine.resolve();
      }
      await mine.promise;
      await sleep(20);
      running--;
    });
    await priceAll({ ...options(await tempDir(t)), games: [1, 2, 3, 4, 5, 6].map(replay), price });
    assert.equal(most, 2);
  });

  test('an error from the progress report is thrown, and no more games are started', async t => {
    const { price, asked } = fakePrice(() => tick());
    const failing = priceAll({
      ...options(await tempDir(t)), price, onProgress: () => { throw new Error('the screen is gone'); },
    });
    await assert.rejects(failing, /the screen is gone/);
    assert.equal(asked.length, 2);
  });

  test('one error from the progress report stops the other games too', async t => {
    const { price, asked } = fakePrice(() => tick());
    let calls = 0;
    const failing = priceAll({
      ...options(await tempDir(t)), games: [1, 2, 3, 4, 5, 6].map(replay), price,
      onProgress: () => { if (++calls === 1) throw new Error('the screen is gone'); },
    });
    await assert.rejects(failing, /the screen is gone/);
    assert.equal(asked.length, 2);   // the two in hand, and no others
  });

  test('progress is reported once per game, however it ended', async t => {
    const dir = await tempDir(t);
    await priceAll({ ...options(dir), games: [replay(1)], price: fakePrice().price });
    const seen: [number, number, string][] = [];
    const { price } = fakePrice(({ replay: { id } }) => {
      if (id === 'gen9ou-2') throw new Error('no');
    });
    await priceAll({ ...options(dir), price, onProgress: (...args) => seen.push(args) });
    assert.deepEqual(seen.map(([done, total]) => [done, total]), [[1, 3], [2, 3], [3, 3]]);
    assert.deepEqual(seen.map(each => each[2]).sort(), ids(three));
  });
});

/** Counts the threads started from here on, and those of them that have stopped. */
function watchThreads(t: TestContext) {
  const seen = { started: 0, exited: 0 };
  const watch = (worker: Worker) => {
    seen.started++;
    worker.once('exit', () => seen.exited++);
  };
  process.on('worker', watch);
  t.after(() => process.off('worker', watch));
  return seen;
}

// One after another, because these tests count every thread the process starts.
describe('worker threads', () => {
  const fake = new URL('fixtures/fake-worker.ts', import.meta.url);
  const named = (name: string): ReplayData => ({ ...shortGame, id: `gen9ou-${name}` });

  /** Prices these games, one after another, in the stand-in worker. */
  async function runFake(t: TestContext, names: string[]) {
    const threads = startThreads({ ...data, notices: ['sent once'] }, fake);
    t.after(() => threads.close());
    return priceAll({
      ...options(await tempDir(t)), games: names.map(named), workers: 1, price: threads.price,
    });
  }

  test('a worker is reused and given the set data', async t => {
    const run = await runFake(t, ['1', 'error', '2']);
    assert.deepEqual(run.failed, [{ id: 'gen9ou-error', reason: 'the engine gave up' }]);
    const [first, second] = run.priced;
    assert.deepEqual(first!.turns, ['sent once']);
    assert.deepEqual(second!.notRebuilt, first!.notRebuilt);
  });

  test('two jobs run in two threads at once', async t => {
    const threads = startThreads(data, fake);
    t.after(() => threads.close());
    // Both are asked for before either can reply.
    const [first, second] = await Promise.all(['1', '2'].map(name => {
      const game = readGame(named(name), 'p1', teamText);
      return threads.price({ replay: named(name), game, habits: [], teamText, data, pricedWith: 'test' });
    }));
    assert.notDeepEqual(first!.notRebuilt, second!.notRebuilt);   // the stand-in puts its thread here
  });

  test('a worker that dies fails one game', async t => {
    const run = await runFake(t, ['1', 'exit', '2', 'crash', '3']);
    assert.deepEqual(ids(run.priced), ['gen9ou-1', 'gen9ou-2', 'gen9ou-3']);
    assert.deepEqual(run.failed, [
      { id: 'gen9ou-exit', reason: 'the pricing worker stopped (exit code 1)' },
      { id: 'gen9ou-crash', reason: 'the pricing worker stopped (the thread crashed)' },
    ]);
  });

  test('no thread starts when every game is saved', async t => {
    const dir = await tempDir(t);
    await priceAll({ ...options(dir), price: fakePrice().price });
    const threads = watchThreads(t);
    const run = await priceAll(options(dir));
    await tick();   // a new thread is announced a moment after it starts
    assert.equal(run.priced.length, 3);
    assert.equal(threads.started, 0);
  });

  test('threads are shut down when the progress report fails', async t => {
    const threads = watchThreads(t);
    // Set data the worker cannot use, so that pricing fails at once and no real pricing is done.
    const unusable = { ...data, published: null as never };
    const failing = priceAll({
      ...options(await tempDir(t)), games: [shortGame], data: unusable,
      onProgress: () => { throw new Error('the screen is gone'); },
    });
    await assert.rejects(failing, /the screen is gone/);
    assert.deepEqual(threads, { started: 1, exited: 1 });
  });

  test('prices in a worker thread', async t => {
    const threads = watchThreads(t);
    const run = await priceAll({ ...options(await tempDir(t)), games: [opening], workers: undefined });
    assert.deepEqual(run.failed, []);
    const [{ id, turns }] = run.priced as [PricedGame];
    assert.equal(id, shortGame.id);
    assert.ok(turns.some(({ cost }) => cost !== null));
    assert.deepEqual(threads, { started: 1, exited: 1 });
  });
});

describe('defaultWorkers', () => {
  const GB = 1024 ** 3;

  test('leaves one core free, where there is memory for that', () => {
    assert.equal(defaultWorkers(12, 64 * GB), 11);
    assert.equal(defaultWorkers(1, 64 * GB), 1);
  });

  test('starts no more workers than fit in free memory, and at least one', () => {
    const few = defaultWorkers(12, 3 * GB);
    assert.ok(few > 1 && few < 11, `${few}`);
    assert.equal(defaultWorkers(12, 0), 1);
  });
});

describe('pricedWithTag', () => {
  const habit: HabitTurn = {
    habit: 'stayed-in', turn: 2, pokemon: 'Latios', versus: 'Kyurem', knockedOut: false, fix: { kind: 'switch' },
  };

  test('changes with the team, the habits and the set data', () => {
    const tag = pricedWithTag('team', [habit], 'data');
    assert.equal(tag, pricedWithTag('team', [{ ...habit }], 'data'));
    assert.match(tag, /^engine 1\.2\.3, pricing 1, [0-9a-f]{12}$/);
    const others = [
      pricedWithTag(null, [habit], 'data'), pricedWithTag('team', [{ ...habit, turn: 3 }], 'data'),
      pricedWithTag('team', [habit], 'other data'),
    ];
    for (const other of others) assert.notEqual(other, tag);
  });
});

describe('setDataTag', () => {
  const teraOf = (type: string): SetData => ({ ...data, topTera: new Map([['latios', type]]) });

  test('a change in the top Tera types alone changes the tag', () => {
    assert.notEqual(setDataTag(teraOf('Steel')), setDataTag(teraOf('Fire')));
    assert.equal(setDataTag(teraOf('Steel')), setDataTag(teraOf('Steel')));
  });

  test('changes with the usage stats and published sets, not with the notices', () => {
    const tag = setDataTag(data);
    const usage = { format: 'gen9ou', month: '2026-11', source: 'made up', pokemon: {} };
    assert.notEqual(setDataTag({ ...data, usage }), tag);
    assert.notEqual(setDataTag({ ...data, published: [{ Latios: {} }] }), tag);
    assert.equal(setDataTag({ ...data, notices: ['a notice'] }), tag);
  });
});
