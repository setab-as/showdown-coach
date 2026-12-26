import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deserializeBattleExact } from '@fulllifegames/eval-engine';
import { parseReplayLogWithObservations, type ReplayData } from '@fulllifegames/replay-core';
import { State } from '@pkmn/sim';
import { buildTeams } from '../src/engine/build-teams.ts';
import { rebuildTurns } from '../src/engine/rebuild.ts';

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const replay = JSON.parse(fixture('short-game.json')) as ReplayData;
const seen = parseReplayLogWithObservations(replay.log);
const teams = await buildTeams({
  log: replay.log, seen, side: 'p1', teamText: fixture('short-game-team.txt'),
  data: { usage: null, topTera: new Map(), published: [], notices: [] },
});
const positions = await rebuildTurns({ replay, teams, seen, turns: [5, 9, 20, 21] });

/** Active Pokémon and its HP out of 100, rounded up as Showdown shows it, for both sides. */
const board = (turn: number) => deserializeBattleExact(positions.get(turn)!).sides
  .map(side => [side.active[0]!.species.name, Math.ceil(side.active[0]!.hp * 100 / side.active[0]!.maxhp)]);

test('only the turns asked for are kept, and a turn that was never played is missing', () => {
  assert.deepEqual([...positions.keys()].sort((a, b) => a - b), [5, 9, 20]);
});

test('the rebuilt board matches the log', () => {
  assert.deepEqual(board(5), [['Ting-Lu', 100], ['Ogerpon-Wellspring', 76]]);
  assert.deepEqual(board(9), [['Iron Valiant', 82], ['Iron Treads', 72]]);
});

test('the last turn is rebuilt too', () => {
  assert.deepEqual(board(20), [['Latios', 64], ['Skeledirge', 100]]);
});

test('a board that cannot be saved is missing, and the others are kept', async t => {
  const save = State.serializeBattle.bind(State);
  t.mock.method(State, 'serializeBattle', (battle: Parameters<typeof save>[0]) => {
    if (battle.turn === 9 || battle.turn === 20) throw new Error('cannot be saved');
    return save(battle);
  });
  assert.deepEqual([...(await rebuildTurns({ replay, teams, seen, turns: [5, 9, 20] })).keys()], [5]);
});
