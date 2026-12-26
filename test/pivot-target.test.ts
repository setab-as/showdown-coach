import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deserializeBattleExact, type PlayedTurn } from '@fulllifegames/eval-engine';
import { parseReplayLogWithObservations, type ReplayData } from '@fulllifegames/replay-core';
import { buildTeams } from '../src/engine/build-teams.ts';
import { advancePosition, createRootPosition } from '../src/engine/internals.ts';
import { priceTurn } from '../src/engine/price-turn.ts';
import { rebuildTurns } from '../src/engine/rebuild.ts';
import { readGame } from '../src/read-game.ts';
import type { Fix, HabitTurn } from '../src/types.ts';

// On turn 15 of this game the opponent's Ogerpon uses U-turn, and on turn 18 the player's Scizor could have. So many
// Pokémon are out by then that the engine searches a tree, where U-turn does not say who comes in.
const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const replay = JSON.parse(fixture('short-game.json')) as ReplayData;
const seen = parseReplayLogWithObservations(replay.log);
const teams = await buildTeams({
  log: replay.log, seen, side: 'p1', teamText: fixture('short-game-team.txt'),
  data: { usage: null, topTera: new Map(), published: [], notices: [] },
});
const boards = await rebuildTurns({ replay, teams, seen, turns: [15, 18] });
const { turns } = readGame(replay, 'p1', null);

const price = (turn: number, played: PlayedTurn, ...fixes: Fix[]) => priceTurn({
  board: boards.get(turn)!, side: 'p1', sleepClause: false, turn: turns[turn - 1]!, played,
  habits: fixes.map((fix): HabitTurn => ({ habit: 'stayed-in', turn, pokemon: '', versus: '', knockedOut: false, fix })),
});
const uTurn = (pivotTarget: string) => ({ kind: 'move' as const, name: 'U-turn', pivotTarget });

test('the engine brings in the Pokémon a pivot move names', () => {
  const opponent = (board: string) => deserializeBattleExact(board).sides[1]!;
  const team = opponent(boards.get(15)!).pokemon.map(({ species }) => species.name);
  for (const name of ['Garganacl', 'Skeledirge']) {
    const uTurn = `move uturn > switch ${team.indexOf(name) + 1}`;
    const next = advancePosition(createRootPosition(boards.get(15)!), 'move flipturn', uTurn, '1,2,3,4');
    assert.equal(opponent(next.serialized).active[0]!.species.name, name);
  }
});

test('the real reply brings in the Pokémon the log shows', async () => {
  const played = { kind: 'switch' as const, name: 'Glimmora', species: 'Glimmora' };
  const fix: Fix = { kind: 'move', moveIds: ['dracometeor'] };
  const [garganacl] = await price(15, { p1: played, p2: uTurn('Garganacl') }, fix);
  const [skeledirge] = await price(15, { p1: played, p2: uTurn('Skeledirge') }, fix);
  assert.notEqual(garganacl!.cost, skeledirge!.cost);
  assert.equal(garganacl!.costExpected, skeledirge!.costExpected);
});

test('the played move and its Tera fix bring in the Pokémon the log shows', async () => {
  const reply = { kind: 'move' as const, name: 'Salt Cure' };
  const [latios, tera] = await price(18, { p1: uTurn('Latios'), p2: reply },
    { kind: 'move', moveIds: ['closecombat'] }, { kind: 'tera' });
  const [glimmora] = await price(18, { p1: uTurn('Glimmora'), p2: reply }, { kind: 'move', moveIds: ['closecombat'] });
  assert.notEqual(latios!.cost, glimmora!.cost);
  assert.equal(tera!.fixLabel, 'U-turn to Latios with Tera Steel');
});
