import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTeams, teamFor } from '../src/teams.ts';

/** A made-up export with one set per line given, such as `Great Tusk @ Leftovers`. */
const team = (...heads: string[]) => heads.map(head => `${head}\n- Protect\n`).join('\n');
const SIX = ['Great Tusk', 'Gholdengo', 'Dragapult', 'Kingambit', 'Iron Valiant', 'Toxapex'];
const log = (side: string, ...details: string[]) => details.map(d => `|poke|${side}|${d}|`).join('\n');

test('matches a team by its six species', () => {
  const mine = team(...SIX);
  const preview = log('p1', ...[...SIX].reverse());
  assert.equal(teamFor(preview, 'p1', [mine]), mine);
  const oneOff = log('p1', ...SIX.slice(0, 5), 'Corviknight, M');
  assert.equal(teamFor(oneOff, 'p1', [mine]), null);
});

test('only the given side is compared', () => {
  const mine = team(...SIX);
  const other = log('p1', 'Pikachu', 'Eevee', 'Snorlax', 'Mew', 'Ditto', 'Lapras');
  const full = `${other}\n${log('p2', ...SIX)}`.replaceAll('\n', '\r\n');
  assert.equal(teamFor(full, 'p2', [mine]), mine);
  assert.equal(teamFor(full, 'p1', [mine]), null);
});

test('nicknames, genders, items, levels and shininess are ignored', () => {
  const mine = team(
    'Big Guy (Great Tusk) (M) @ Leftovers\nShiny: Yes\nLevel: 50',
    'Indeedee-F (F) @ Choice Scarf', ...SIX.slice(2),
  );
  const preview = log('p1', 'Great Tusk, L50, shiny', 'Indeedee-F, F', ...SIX.slice(2));
  assert.equal(teamFor(preview, 'p1', [mine]), mine);
});

test('hidden forms still match', () => {
  const mine = team('Urshifu-Rapid-Strike', 'Zamazenta', ...SIX.slice(2));
  const preview = log('p1', 'Urshifu-*, M', 'Zamazenta-*', ...SIX.slice(2));
  assert.equal(teamFor(preview, 'p1', [mine]), mine);
});

test('a form shown in preview must be the same form', () => {
  const mine = team('Samurott-Hisui', ...SIX.slice(1));
  assert.equal(teamFor(log('p1', 'Samurott', ...SIX.slice(1)), 'p1', [mine]), null);
});

test('each set matches one preview Pokemon only', () => {
  const mine = team('Urshifu', ...SIX.slice(1));
  const preview = log('p1', 'Urshifu-*', 'Urshifu-*', ...SIX.slice(2));
  assert.equal(teamFor(preview, 'p1', [mine]), null);
});

test('the first of two teams with the same species wins', () => {
  const first = team(...SIX);
  const second = team(...SIX.map(name => `${name} @ Leftovers`));
  assert.equal(teamFor(log('p1', ...SIX), 'p1', [first, second]), first);
});

test('a log without a preview matches nothing', () => {
  assert.equal(teamFor('|turn|1', 'p1', [team(...SIX), '']), null);
});

async function tempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'teams-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('teams are read from .txt files in name order', async t => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'b.txt'), 'second');
  await writeFile(join(dir, 'a.txt'), 'first');
  await writeFile(join(dir, 'notes.md'), 'not a team');
  assert.deepEqual(await loadTeams(dir), ['first', 'second']);
});

test('no teams folder is fine', async t => {
  assert.deepEqual(await loadTeams(join(await tempDir(t), 'missing')), []);
});
