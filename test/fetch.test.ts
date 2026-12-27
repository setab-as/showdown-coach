import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReplayData } from '@fulllifegames/replay-core';
import { findGames, sideOf, type FetchJson } from '../src/fetch.ts';

const SITE = 'https://replay.pokemonshowdown.com';

/** A made-up replay. A higher `n` is a newer game. */
const replay = (n: number, turns = 5, players = ['Some One', 'Rival']): ReplayData => ({
  id: `gen9ou-${n}`, format: '[Gen 9] OU', formatid: 'gen9ou', players, uploadtime: 1000 + n, views: 0,
  log: ['|tier|[Gen 9] OU', ...Array.from({ length: turns }, (_, i) => `|turn|${i + 1}`), '|win|Rival'].join('\n'),
});
/** The same game while it is still being played: no result line yet. */
const unfinished = (n: number): ReplayData => ({ ...replay(n), log: replay(n).log.replace('\n|win|Rival', '') });

interface Site {
  replays: ReplayData[];                  // newest first
  down?: (url: string) => boolean;
}

/** Stands in for Showdown: serves search pages of 51 and single replays, and records each address. */
function fakeSite({ replays, down }: Site): { fetchJson: FetchJson; asked: string[] } {
  const asked: string[] = [];
  const fetchJson: FetchJson = async url => {
    asked.push(url);
    if (down?.(url)) throw new Error('unreachable');
    if (url.startsWith(`${SITE}/search.json?`)) {
      const before = Number(new URL(url).searchParams.get('before') ?? Infinity);
      return replays.filter(r => r.uploadtime <= before).slice(0, 51)
        .map(r => ({ id: r.id, uploadtime: r.uploadtime, players: r.players }));
    }
    const found = replays.find(r => url === `${SITE}/${r.id}.json`);
    if (!found) throw new Error(`not found: ${url}`);
    return found;
  };
  return { fetchJson, asked };
}

async function tempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'fetch-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const save = (dir: string, r: ReplayData) => writeFile(join(dir, `${r.id}.json`), JSON.stringify(r));
const ids = (games: ReplayData[]) => games.map(g => g.id);
const searches = (asked: string[]) => asked.filter(url => url.includes('search.json'));

const run = (dir: string, fetchJson: FetchJson, count = 10, user = 'someone') =>
  findGames({ user, count, dir, fetchJson, pauseMs: 0 });

test('sideOf ignores capitals, spaces and punctuation', () => {
  assert.equal(sideOf({ players: ['Some One!', 'x'] }, 'someone'), 'p1');
  assert.equal(sideOf({ players: ['x', 'someone'] }, 'Some One'), 'p2');
  assert.equal(sideOf({ players: ['x', 'y'] }, 'someone'), null);
});

test('the username is escaped in the address', async t => {
  const site = fakeSite({ replays: [] });
  await run(await tempDir(t), site.fetchJson, 10, 'a b&c');
  assert.deepEqual(site.asked, [`${SITE}/search.json?user=a%20b%26c&format=gen9ou`]);
});

test('games come back newest first, at most count, and are saved', async t => {
  const dir = await tempDir(t);
  const site = fakeSite({ replays: [replay(3), replay(2), replay(1)] });
  const found = await run(dir, site.fetchJson, 2);
  assert.deepEqual(ids(found.games), ['gen9ou-3', 'gen9ou-2']);
  assert.equal(found.notice, null);
  assert.deepEqual((await readdir(dir)).sort(), ['gen9ou-2.json', 'gen9ou-3.json']);
});

test('a full page asks for the next one', async t => {
  // 60 games: the 51st result is also the first result of the second page.
  const replays = Array.from({ length: 60 }, (_, i) => replay(60 - i));
  const site = fakeSite({ replays });
  const found = await run(await tempDir(t), site.fetchJson, 100);
  assert.equal(searches(site.asked).length, 2);
  assert.ok(searches(site.asked)[1]!.endsWith(`&before=${replays[50]!.uploadtime}`));
  assert.deepEqual(ids(found.games), ids(replays));
});

test('paging stops when a full page brings nothing new', async t => {
  const page = Array.from({ length: 51 }, (_, i) => ({ ...replay(51 - i), uploadtime: 1000 }));
  const site = fakeSite({ replays: page });
  const found = await run(await tempDir(t), site.fetchJson, 100);
  assert.equal(searches(site.asked).length, 2);
  assert.equal(found.games.length, 51);
});

test('short games are skipped and replaced', async t => {
  // The short one sits on the first page, its replacement on the second.
  const replays = Array.from({ length: 52 }, (_, i) => replay(52 - i, i === 0 ? 4 : 5));
  const site = fakeSite({ replays });
  const found = await run(await tempDir(t), site.fetchJson, 51);
  assert.deepEqual(ids(found.games), ids(replays.slice(1)));
});

test('a saved replay is not downloaded again', async t => {
  const dir = await tempDir(t);
  const replays = [replay(2), replay(1, 4)];
  await run(dir, fakeSite({ replays }).fetchJson);
  const second = fakeSite({ replays });
  const found = await run(dir, second.fetchJson);
  assert.deepEqual(second.asked, searches(second.asked));
  assert.deepEqual(ids(found.games), ['gen9ou-2']);
});

test('a broken saved file is downloaded again', async t => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'gen9ou-1.json'), '{"id":"gen9');
  const found = await run(dir, fakeSite({ replays: [replay(1)] }).fetchJson);
  assert.deepEqual(ids(found.games), ['gen9ou-1']);
});

test('an id that is not a safe file name is skipped', async t => {
  const dir = await tempDir(t);
  const site = fakeSite({ replays: [{ ...replay(2), id: '../escape' }, replay(1)] });
  const found = await run(dir, site.fetchJson);
  assert.deepEqual(ids(found.games), ['gen9ou-1']);
  assert.equal(site.asked.some(url => url.includes('escape')), false);
});

test('one failed download is skipped and mentioned', async t => {
  const site = fakeSite({ replays: [replay(3), replay(2), replay(1)], down: url => url.endsWith('gen9ou-2.json') });
  const found = await run(await tempDir(t), site.fetchJson);
  assert.deepEqual(ids(found.games), ['gen9ou-3', 'gen9ou-1']);
  assert.equal(found.notice, 'Skipped 1 replay that could not be downloaded.');
});

test('nothing found explains why', async t => {
  const found = await run(await tempDir(t), fakeSite({ replays: [] }).fetchJson);
  assert.deepEqual(found.games, []);
  assert.equal(found.notice,
    'No public Gen 9 OU replays found for someone. Only battles saved as public replays can be read.');
});

test('only short games says none reached turn 5', async t => {
  const found = await run(await tempDir(t), fakeSite({ replays: [replay(2, 4), replay(1, 1)] }).fetchJson);
  assert.deepEqual(found.games, []);
  assert.equal(found.notice, 'someone has public Gen 9 OU replays, but none is a finished game that reached turn 5.');
});

test('when every download fails only the skipped replays are mentioned', async t => {
  const site = fakeSite({ replays: [replay(2), replay(1)], down: url => !url.includes('search.json') });
  const found = await run(await tempDir(t), site.fetchJson);
  assert.deepEqual(found.games, []);
  assert.equal(found.notice, 'Skipped 2 replays that could not be downloaded.');
});

test('pauses between requests but not before the first', async t => {
  const site = fakeSite({ replays: [replay(2), replay(1)] });
  const dir = await tempDir(t);
  const times: number[] = [];
  const start = performance.now();
  await findGames({
    user: 'someone', count: 10, dir, pauseMs: 200,
    fetchJson: url => { times.push(performance.now()); return site.fetchJson(url); },
  });
  assert.equal(times.length, 3);
  assert.ok(times[0]! - start < 150, 'paused before the first request');
  // A little under 200, because timers may fire a touch early.
  assert.ok(times[1]! - times[0]! >= 190, 'no pause before the second request');
  assert.ok(times[2]! - times[1]! >= 190, 'no pause before the third request');
});

test('failing partway with nothing to add says so', async t => {
  let gone = false;
  const site = fakeSite({
    replays: [replay(2), replay(1)],
    down: url => {
      if (url.endsWith('gen9ou-1.json')) gone = true;
      return gone;
    },
  });
  const found = await run(await tempDir(t), site.fetchJson);
  assert.deepEqual(ids(found.games), ['gen9ou-2']);
  assert.equal(found.notice, 'Could not reach Showdown, and no saved games were found to fill in.');
});

test('Showdown is down', async t => {
  const dir = await tempDir(t);
  for (const r of [replay(1), replay(3), replay(2), replay(4, 4), replay(5, 5, ['x', 'y'])]) await save(dir, r);
  await writeFile(join(dir, 'broken.json'), 'not json');
  await writeFile(join(dir, 'other.json'), '{"something":"else"}');
  const found = await run(dir, fakeSite({ replays: [], down: () => true }).fetchJson, 2);
  assert.deepEqual(ids(found.games), ['gen9ou-3', 'gen9ou-2']);
  assert.equal(found.notice, 'Could not reach Showdown. Added 2 saved games.');
});

test('Showdown is down and nothing is saved', async t => {
  const dir = join(await tempDir(t), 'missing');
  const found = await run(dir, fakeSite({ replays: [], down: () => true }).fetchJson);
  assert.deepEqual(found.games, []);
  assert.equal(found.notice, 'Could not reach Showdown, and no saved games were found to fill in.');
});

test('failing partway keeps what was fetched and tops up with saved games', async t => {
  const dir = await tempDir(t);
  await save(dir, replay(1));
  await save(dir, replay(0));
  // Everything stops answering after the first replay has arrived.
  let gone = false;
  const site = fakeSite({
    replays: [replay(3), replay(2)],
    down: url => {
      if (url.endsWith('gen9ou-2.json')) gone = true;
      return gone;
    },
  });
  const found = await run(dir, site.fetchJson, 2);
  assert.deepEqual(ids(found.games), ['gen9ou-3', 'gen9ou-1']);
  assert.equal(found.notice, 'Could not reach Showdown. Added 1 saved game.');
});

test('an unfinished game is neither returned nor saved', async t => {
  const dir = await tempDir(t);
  const found = await run(dir, fakeSite({ replays: [unfinished(2), replay(1)] }).fetchJson);
  assert.deepEqual(ids(found.games), ['gen9ou-1']);
  assert.equal(found.notice, null);
  assert.deepEqual(await readdir(dir), ['gen9ou-1.json']);
});

test('a game finished later under the same id is read, and a tie is a finished game', async t => {
  const dir = await tempDir(t);
  const first = await run(dir, fakeSite({ replays: [unfinished(1)] }).fetchJson);
  assert.equal(first.notice, 'someone has public Gen 9 OU replays, but none is a finished game that reached turn 5.');
  const tied = { ...unfinished(1), log: `${unfinished(1).log}\n|tie` };
  assert.deepEqual(ids((await run(dir, fakeSite({ replays: [tied] }).fetchJson)).games), ['gen9ou-1']);
});

test('a saved unfinished game is downloaded again and replaced', async t => {
  const dir = await tempDir(t);
  await save(dir, unfinished(1));
  const found = await run(dir, fakeSite({ replays: [replay(1)] }).fetchJson);
  assert.deepEqual(found.games, [replay(1)]);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'gen9ou-1.json'), 'utf8')), replay(1));
});

test('a saved unfinished game does not fill in when Showdown is down', async t => {
  const dir = await tempDir(t);
  await save(dir, unfinished(1));
  const found = await run(dir, fakeSite({ replays: [], down: () => true }).fetchJson);
  assert.deepEqual(found.games, []);
});

test('search results that are not replays are passed over', async t => {
  const site = fakeSite({ replays: [replay(1)] });
  const fetchJson: FetchJson = async url => url.includes('search.json')
    ? [null, 7, 'x', {}, { id: 5 }, { id: 'gen9ou-1', uploadtime: 1001 }]
    : site.fetchJson(url);
  const found = await run(await tempDir(t), fetchJson);
  assert.deepEqual(ids(found.games), ['gen9ou-1']);
  assert.equal(found.notice, null);
});

test('a replay with a player who is not a name is skipped', async t => {
  const dir = await tempDir(t);
  const broken = { ...replay(2), players: [null, 'x'] } as unknown as ReplayData;
  await save(dir, broken);
  const found = await run(dir, fakeSite({ replays: [broken, replay(1)] }).fetchJson);
  assert.deepEqual(ids(found.games), ['gen9ou-1']);
  assert.equal(found.notice, 'Skipped 1 replay that could not be downloaded.');
  // Also when it is only looked for among the saved games.
  const offline = await run(dir, fakeSite({ replays: [], down: () => true }).fetchJson);
  assert.deepEqual(ids(offline.games), ['gen9ou-1']);
});
