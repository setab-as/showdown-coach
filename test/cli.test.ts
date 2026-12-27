import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReplayData } from '@fulllifegames/replay-core';
import { downloadJson, main, parseCli, run, type CliOptions } from '../src/cli.ts';
import type { FetchJson } from '../src/fetch.ts';
import type { PriceJob } from '../src/price-all.ts';
import type { PricedGame } from '../src/types.ts';

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const shortGame = JSON.parse(fixture('short-game.json')) as ReplayData;

describe('the command line', () => {
  test('only the username is needed', () => {
    assert.deepEqual(parseCli(['--user', 'Some One']),
      { user: 'Some One', games: 30, showNames: false, publicMode: false });
  });

  test('every option is read', () => {
    assert.deepEqual(parseCli(['--user=someone', '--games', '5', '--show-names', '--public']),
      { user: 'someone', games: 5, showNames: true, publicMode: true });
  });

  test('a username is required', () => {
    for (const argv of [[], ['--user'], ['--user', ''], ['--user', '   '], ['--user', '--public']]) {
      assert.throws(() => parseCli(argv), /--user/, argv.join(' '));
    }
  });

  test('a username without a letter or digit is turned down', () => {
    for (const name of ['???', '-', ' _ ']) {
      assert.throws(() => parseCli(['--user', name]), /^Error: A Showdown username needs at least one letter or number\.$/, name);
    }
  });

  test('the number of games must be a whole number of 1 or more', () => {
    for (const games of [['0'], ['-5'], ['abc'], ['1.5'], ['']]) {
      assert.throws(() => parseCli(['--user', 'someone', '--games', ...games]), /--games/, games[0]);
    }
    assert.throws(() => parseCli(['--user', 'someone', '--games']), /--games/);
  });

  test('anything else is rejected by name', () => {
    assert.throws(() => parseCli(['--user', 'someone', '--colour']), /--colour/);
    assert.throws(() => parseCli(['--user', 'someone', '-x']), /-x/);
    assert.throws(() => parseCli(['--user', 'someone', 'extra']), /extra/);
    assert.throws(() => parseCli(['--user', 'someone', '--public=no']), /--public/);
  });
});

/** The short saved game under another id. */
const replay = (n: number): ReplayData => ({ ...shortGame, id: `gen9ou-${n}`, uploadtime: 1000 + n });
const three = [replay(3), replay(2), replay(1)];

/** Stands in for Showdown's search and the set data addresses. */
const site = (games: ReplayData[], setData = true): FetchJson => async url => {
  if (url.includes('/search.json?')) return games.map(({ id, uploadtime }) => ({ id, uploadtime }));
  if (setData && url.includes('/stats/')) return JSON.parse(fixture('usage-small.json'));
  if (setData && url.includes('/sets/')) return JSON.parse(fixture('sets-small.json'));
  throw new Error('unreachable');
};

/** What pricing gives back, without any pricing: one habit turn in every game. */
const price = async ({ replay: { id }, game, pricedWith }: PriceJob): Promise<PricedGame> => ({
  id, opponent: game.opponent, result: game.result, teamKnown: game.teamKnown, notRebuilt: [], luck: game.luck,
  pricedWith,
  turns: [{
    habit: 'stayed-in', turn: 5, pokemon: 'Ting-Lu', versus: 'Ogerpon-Wellspring', knockedOut: false,
    fix: { kind: 'switch' }, playedLabel: 'Spikes', fixLabel: 'switch to Scizor', cost: 5, costExpected: 5,
  }],
});

/** A project folder holding the games already downloaded, so that no test waits between requests. */
async function project(t: TestContext, games: ReplayData[], team = true): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'cli-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'data', 'replays'), { recursive: true });
  for (const game of games) await writeFile(join(root, 'data', 'replays', `${game.id}.json`), JSON.stringify(game));
  if (team) {
    await mkdir(join(root, 'teams'));
    await writeFile(join(root, 'teams', 'mine.txt'), fixture('short-game-team.txt'));
  }
  return root;
}

async function runIn(root: string, {
  games = three, setData = true, options = {}, pricing = price,
}: { games?: ReplayData[]; setData?: boolean; options?: Partial<CliOptions>; pricing?: typeof price } = {}) {
  const lines: string[] = [];
  const code = await run(
    { user: 'PlayerOne', games: 30, showNames: false, publicMode: false, ...options },
    { root, fetchJson: site(games, setData), log: line => lines.push(line), price: pricing },
  );
  return { code, lines, log: lines.join('\n') };
}

const page = (root: string, name = 'index.html') => readFile(join(root, 'report', name), 'utf8');

describe('a run', () => {
  test('writes the report', async t => {
    const root = await project(t, three);
    const { code, lines, log } = await runIn(root);
    assert.equal(code, 0);
    const html = await page(root);
    assert.match(html, /<h1>Habits to work on, PlayerOne<\/h1>/);
    assert.match(html, /switch to Scizor/);
    assert.doesNotMatch(html, /without your team|Could not/);
    assert.match(log, /Found 3 games/);
    assert.deepEqual(lines.filter(line => /^Game \d/.test(line)),
      ['Game 1 of 3 done', 'Game 2 of 3 done', 'Game 3 of 3 done']);
    assert.equal(lines.filter(line => /safe to stop/.test(line)).length, 1);
    assert.match(log, /first run with many games can take 20 minutes or more\. It is safe to stop/);
    assert.ok(lines.at(-1)!.endsWith(join(root, 'report', 'index.html')), lines.at(-1));
  });

  test('in public writes its own file', async t => {
    const root = await project(t, three);
    await mkdir(join(root, 'report'));
    await writeFile(join(root, 'report', 'index.html'), 'mine');
    const { code, lines } = await runIn(root, { options: { publicMode: true, showNames: true } });
    assert.equal(code, 0);
    const html = await page(root, 'public.html');
    assert.match(html, /switch to Scizor/);
    assert.doesNotMatch(html, /PlayerOne|PlayerTwo|replay\.pokemonshowdown\.com/);
    assert.equal(await page(root), 'mine');
    assert.ok(lines.at(-1)!.endsWith(join(root, 'report', 'public.html')), lines.at(-1));
  });

  test('that finds no games writes no page', async t => {
    const root = await project(t, []);
    const { code, log } = await runIn(root, { games: [] });
    assert.equal(code, 1);
    assert.match(log, /No public Gen 9 OU replays found for PlayerOne/);
    assert.equal(existsSync(join(root, 'report')), false);
  });

  test('that can read no game gives the reasons and writes no page', async t => {
    const root = await project(t, three);
    const { code, log } = await runIn(root, { pricing: async () => { throw new Error('the engine broke'); } });
    assert.equal(code, 1);
    for (const { id } of three) assert.match(log, new RegExp(`${id}.*the engine broke`));
    assert.equal(existsSync(join(root, 'report')), false);
  });

  test('that cannot read one game lists it on the page', async t => {
    const root = await project(t, three);
    const { code, log } = await runIn(root, {
      pricing: async job => {
        if (job.replay.id === 'gen9ou-2') throw new Error('the engine broke');
        return price(job);
      },
    });
    assert.equal(code, 0);
    assert.match(log, /gen9ou-2.*the engine broke/);
    assert.match(await page(root), /<li>gen9ou-2: the engine broke<\/li>/);
  });

  test('says on the page that set data is missing', async t => {
    const root = await project(t, three);
    const { code, log } = await runIn(root, { setData: false });
    assert.equal(code, 0);
    const html = await page(root);
    for (const notice of [/Could not load usage stats/, /Could not load published sets/]) {
      assert.match(log, notice);
      assert.match(html, notice);
    }
  });

  test('counts the games read without a saved team', async t => {
    const root = await project(t, three, false);
    assert.equal((await runIn(root)).code, 0);
    assert.match(await page(root), /3 games were read without your team/);
  });
});

describe('the download', () => {
  test('reads JSON, sends no headers and gives up after a while', async t => {
    const fetched = t.mock.method(globalThis, 'fetch', async () => new Response('{"id":1}'));
    assert.deepEqual(await downloadJson('https://example.test/a.json'), { id: 1 });
    const [address, settings] = fetched.mock.calls[0]!.arguments;
    assert.equal(address, 'https://example.test/a.json');
    assert.deepEqual(Object.keys(settings!), ['signal']);
    assert.ok(settings!.signal instanceof AbortSignal);
  });

  test('fails on a response that is not ok', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 404 }));
    await assert.rejects(downloadJson('https://example.test/a.json'), /404/);
  });
});

/** What the command prints, as two lists of lines. */
async function command(argv: string[], root: string) {
  const out: string[] = [];
  const errors: string[] = [];
  const code = await main(argv,
    { root, fetchJson: site([]), log: line => out.push(line), logError: line => errors.push(line) });
  return { code, out, errors };
}

describe('the command', () => {
  test('answers a wrong option with a sentence and the usage', async t => {
    const { code, errors } = await command(['--games', '3'], await project(t, []));
    assert.equal(code, 1);
    assert.deepEqual(errors, [
      'Give your Showdown username with --user.',
      'Usage: node src/cli.ts --user <name> [--games <number>] [--show-names] [--public]',
    ]);
  });

  test('answers a username nobody can have with one sentence', async t => {
    const { code, errors, out } = await command(['--user', '???'], await project(t, []));
    assert.equal(code, 1);
    assert.deepEqual(errors, ['A Showdown username needs at least one letter or number.']);
    assert.deepEqual(out, []);
  });

  test('prints one line for an error nothing expected', async t => {
    const root = await project(t, []);
    await rm(join(root, 'data'), { recursive: true });
    await writeFile(join(root, 'data'), 'not a folder');
    const { code, errors } = await command(['--user', 'PlayerOne'], root);
    assert.equal(code, 1);
    assert.equal(errors.length, 1);
    assert.match(errors[0]!, /^The report could not be made: [^\n]+$/);
  });

  test('runs when it is started as a program', () => {
    // A wrong command line stops before anything is read or downloaded.
    const script = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
    const { status, stderr } = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(status, 1);
    assert.match(stderr, /--user/);
    assert.match(stderr, /^Usage: /m);
  });
});
