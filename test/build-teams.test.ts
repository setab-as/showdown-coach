import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePastedTeam, parseReplayLogWithObservations, toId, type ReplayData } from '@fulllifegames/replay-core';
import { buildTeams } from '../src/engine/build-teams.ts';
import type { SetData } from '../src/set-data.ts';
import type { Side } from '../src/types.ts';

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const { log } = JSON.parse(fixture('short-game.json')) as ReplayData;
const pasted = fixture('short-game-team.txt');
const seen = parseReplayLogWithObservations(log);
const noData: SetData = { usage: null, topTera: new Map(), published: [], notices: [] };

const build = (side: Side, teamText: string | null, data: Partial<SetData> = {}) =>
  buildTeams({ log, seen, side, teamText, data: { ...noData, ...data } });
type Teams = Awaited<ReturnType<typeof build>>;
const setOf = (team: Teams['p1Team'], species: string) => team.find(set => set.species === species)!;

const withPaste = await build('p1', pasted, {
  topTera: new Map([['latios', 'Fairy'], ['irontreads', 'Ghost'], ['zapdos', 'Steel'], ['garganacl', 'Water']]),
  published: [{
    Garganacl: { Main: { moves: ['Salt Cure', 'Recover'], teratypes: ['Dragon'] } },
    Kingambit: { Main: { moves: ['Sucker Punch', 'Iron Head'], teratypes: ['Dark'] } },
  }],
});

test('pasted sets are used as they are', () => {
  const stats = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
  const spread = (values: Partial<Record<typeof stats[number], number>> | undefined, blank: number) =>
    stats.map(stat => values?.[stat] ?? blank);
  const facts = (set: ReturnType<typeof parsePastedTeam>[number] | Teams['p1Team'][number]) => ({
    item: set.item, ability: set.ability, nature: set.nature, teraType: set.teraType,
    moves: set.moves.map(toId), evs: spread(set.evs, 0), ivs: spread(set.ivs, 31),
  });
  const sets = parsePastedTeam(pasted);
  assert.equal(withPaste.p1Team.length, 6);
  for (const set of sets) assert.deepEqual(facts(setOf(withPaste.p1Team, set.species)), facts(set), set.species);
});

test('a Tera type comes from the log, then usage, then the published set', () => {
  const teraOf = (species: string) => setOf(withPaste.p2Team, species).teraType;
  assert.equal(teraOf('Iron Treads'), 'Flying');
  assert.equal(teraOf('Zapdos'), 'Steel');
  assert.equal(teraOf('Garganacl'), 'Water');
  assert.equal(teraOf('Kingambit'), 'Dark');
});

test('a pasted set with no Tera type is not given a guess', async () => {
  const { p1Team } = await build('p1', pasted.replace(/Tera Type: Steel\r?\n/, ''), { topTera: new Map([['latios', 'Fairy']]) });
  assert.ok(!setOf(p1Team, 'Latios').teraType);
});

test('an unknown team keeps the moves it showed', async () => {
  const { p1Team, p2Team } = await build('p1', null);
  assert.equal(p1Team.length, 6);
  assert.equal(p2Team.length, 6);
  for (const move of ['Ivy Cudgel', 'U-turn', 'Spikes', 'Synthesis']) {
    assert.ok(setOf(p2Team, 'Ogerpon-Wellspring').moves.includes(move), move);
  }
});
