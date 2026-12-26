import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FetchJson } from '../src/fetch.ts';
import { loadSetData } from '../src/set-data.ts';

const MAIN = 'https://data.pkmn.cc';
const MIRROR = 'https://pkmn.github.io/smogon/data';

const fixture = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8'));
const usageOu = await fixture('usage-small');
const setsOu = await fixture('sets-small');

// Made up: one species OU also lists, and one it does not.
const usageUbers = {
  pokemon: {
    'Great Tusk': { count: 10, moves: { Splash: 1 }, teraTypes: { Water: 1 } },
    Koraidon: { count: 10, moves: { 'Flare Blitz': 0.8 }, teraTypes: { Nothing: 0.6, Fire: 0.4 } },
  },
};
const setsUbers = { Koraidon: { Attacker: { moves: ['Flare Blitz'] } } };

const FILES: Record<string, unknown> = {
  'stats/gen9ou.json': usageOu, 'stats/gen9ubers.json': usageUbers,
  'sets/gen9ou.json': setsOu, 'sets/gen9ubers.json': setsUbers,
};

/** Serves the files above from both addresses. `answer` changes what one address gives. */
function fakeSite(answer: (url: string, file: unknown) => unknown = (_, file) => file) {
  const asked: string[] = [];
  const fetchJson: FetchJson = async url => {
    asked.push(url);
    const file = FILES[url.replace(`${MAIN}/`, '').replace(`${MIRROR}/`, '')];
    const found = answer(url, file);
    if (found === undefined) throw new Error('unreachable');
    return found;
  };
  return { fetchJson, asked };
}
const without = (part: string) => fakeSite((url, file) => url.includes(part) ? undefined : file);

async function tempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'set-data-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('usage stats are read', async t => {
  const { usage, topTera, published, notices } = await loadSetData({ dir: await tempDir(t), ...fakeSite() });
  const tusk = usage!.pokemon.greattusk!;
  assert.equal(tusk.species, 'Great Tusk');
  assert.equal(tusk.rawCount, 324982);
  assert.equal(tusk.moves[0]!.value, 'Headlong Rush');
  assert.equal(tusk.moves[0]!.probability, 0.947);
  assert.equal(tusk.items[0]!.value, 'Heavy-Duty Boots');
  assert.equal(tusk.items[0]!.probability, 0.278);
  assert.equal(tusk.spreads[0]!.evs.atk, 252);
  assert.ok(tusk.teammates!.length > 0);
  assert.equal(topTera.get('greattusk'), 'Steel');
  assert.equal(usage!.format, 'gen9ou');
  assert.deepEqual(published, [setsOu, setsUbers]);
  assert.deepEqual(notices, []);
});

test('Ubers only adds species that OU does not list', async t => {
  const { usage, topTera } = await loadSetData({ dir: await tempDir(t), ...fakeSite() });
  assert.equal(usage!.pokemon.greattusk!.moves[0]!.value, 'Headlong Rush');
  assert.equal(topTera.get('greattusk'), 'Steel');
  assert.equal(usage!.pokemon.koraidon!.moves[0]!.value, 'Flare Blitz');
  assert.equal(topTera.get('koraidon'), 'Fire');   // 'Nothing' is not a type
});

test('files download once', async t => {
  const dir = await tempDir(t);
  const first = await loadSetData({ dir, ...fakeSite() });
  assert.equal((await readdir(dir)).length, 4);
  const second = fakeSite();
  assert.deepEqual(await loadSetData({ dir, ...second }), first);
  assert.deepEqual(second.asked, []);
});

test('the second address is used when the first fails', async t => {
  const site = without(MAIN);
  const data = await loadSetData({ dir: await tempDir(t), ...site });
  assert.ok(data.usage);
  assert.equal(data.published.length, 2);
  assert.deepEqual(data.notices, []);
  assert.ok(site.asked.includes(`${MIRROR}/sets/gen9ou.json`));
});

test('a site is down', async t => {
  const dir = await tempDir(t);
  const data = await loadSetData({ dir, ...without('') });
  assert.equal(data.usage, null);
  assert.equal(data.topTera.size, 0);
  assert.deepEqual(data.published, []);
  assert.equal(data.notices.length, 2);
  assert.ok(data.notices.some(n => n.startsWith('Could not load usage stats')));
  assert.ok(data.notices.some(n => n.startsWith('Could not load published sets')));
});

test('OU data is kept when only the Ubers files are missing', async t => {
  const data = await loadSetData({ dir: await tempDir(t), ...without('ubers') });
  assert.ok(data.usage!.pokemon.greattusk);
  assert.equal(data.usage!.pokemon.koraidon, undefined);
  assert.deepEqual(data.published, [setsOu]);
  assert.deepEqual(data.notices, []);
});

test('Ubers does not stand in for a missing OU file', async t => {
  const data = await loadSetData({ dir: await tempDir(t), ...without('gen9ou.') });
  assert.equal(data.usage, null);
  assert.equal(data.topTera.size, 0);
  assert.deepEqual(data.published, []);
  assert.equal(data.notices.length, 2);
});

test('a saved file that is not JSON is downloaded again', async t => {
  const dir = await tempDir(t);
  const first = await loadSetData({ dir, ...fakeSite() });
  for (const file of await readdir(dir)) await writeFile(join(dir, file), '{"half');
  const again = fakeSite();
  assert.deepEqual(await loadSetData({ dir, ...again }), first);
  assert.equal(again.asked.length, 4);
});

test('a response of the wrong shape is not saved', async t => {
  for (const bad of [{}, [], 'oops', null, { error: 'not found' }, { pokemon: {} }]) {
    const dir = await tempDir(t);
    const data = await loadSetData({ dir, ...fakeSite(() => bad) });
    assert.equal(data.usage, null, JSON.stringify(bad));
    assert.deepEqual(data.published, [], JSON.stringify(bad));
    assert.deepEqual(await readdir(dir), [], JSON.stringify(bad));
  }
});
