import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReplayLogWithObservations, type ReplayData } from '@fulllifegames/replay-core';
import type { PlayedTurn } from '@fulllifegames/eval-engine';
import { buildTeams } from '../src/engine/build-teams.ts';
import { priceTurn } from '../src/engine/price-turn.ts';
import { rebuildTurns } from '../src/engine/rebuild.ts';
import { readGame } from '../src/read-game.ts';
import type { Fix, GameTurn, HabitTurn } from '../src/types.ts';

// A made-up game with two Pokémon a side. Kingambit falls before it can move, then Dragapult is alone.
const team = `
Kingambit @ Leftovers
Ability: Supreme Overlord
Tera Type: Ghost
EVs: 252 Atk / 4 Def / 252 Spe
Adamant Nature
- Swords Dance
- Kowtow Cleave
- Iron Head
- Sucker Punch

Dragapult @ Leftovers
Ability: Infiltrator
Tera Type: Ghost
EVs: 252 SpA / 4 SpD / 252 Spe
Timid Nature
- Shadow Ball
- Draco Meteor
- Light Screen
- U-turn
`;
const log = `|gametype|singles
|player|p1|PlayerOne|
|player|p2|PlayerTwo|
|gen|9
|tier|[Gen 9] OU
|clearpoke
|poke|p1|Kingambit|
|poke|p1|Dragapult|
|poke|p2|Great Tusk|
|poke|p2|Garganacl|
|teampreview
|teamsize|p1|2
|teamsize|p2|2
|start
|switch|p1a: Kingambit|Kingambit|100/100
|switch|p2a: Great Tusk|Great Tusk|100/100
|turn|1
|
|move|p2a: Great Tusk|Close Combat|p1a: Kingambit
|-supereffective|p1a: Kingambit
|-damage|p1a: Kingambit|0 fnt
|-unboost|p2a: Great Tusk|def|1
|-unboost|p2a: Great Tusk|spd|1
|faint|p1a: Kingambit
|
|upkeep
|
|switch|p1a: Dragapult|Dragapult|100/100
|turn|2
|
|move|p1a: Dragapult|Draco Meteor|p2a: Great Tusk
|-damage|p2a: Great Tusk|0 fnt
|-unboost|p1a: Dragapult|spa|2
|faint|p2a: Great Tusk
|
|upkeep
|
|switch|p2a: Garganacl|Garganacl|100/100
|turn|3
|
|move|p1a: Dragapult|Light Screen|p1a: Dragapult
|-sidestart|p1: PlayerOne|move: Light Screen
|move|p2a: Garganacl|Salt Cure|p1a: Dragapult
|-damage|p1a: Dragapult|80/100
|-start|p1a: Dragapult|Salt Cure
|
|-damage|p1a: Dragapult|68/100|[from] Salt Cure
|upkeep
|turn|4
|
|move|p1a: Dragapult|Shadow Ball|p2a: Garganacl
|-resisted|p2a: Garganacl
|-damage|p2a: Garganacl|90/100
|move|p2a: Garganacl|Salt Cure|p1a: Dragapult
|-damage|p1a: Dragapult|0 fnt
|faint|p1a: Dragapult
|
|win|PlayerTwo`;
const replay = {
  id: 'gen9ou-2', format: '[Gen 9] OU', formatid: 'gen9ou', players: ['PlayerOne', 'PlayerTwo'], uploadtime: 1, views: 0, log,
} satisfies ReplayData;

async function rebuild(played: ReplayData, turns: number[], teamText = team) {
  const seen = parseReplayLogWithObservations(played.log);
  const teams = await buildTeams({
    log: played.log, seen, side: 'p1', teamText, data: { usage: null, topTera: new Map(), published: [], notices: [] },
  });
  return { boards: await rebuildTurns({ replay: played, teams, seen, turns }), game: readGame(played, 'p1', teamText) };
}
const { boards, game } = await rebuild(replay, [1, 2, 3, 4]);

// The same teams, but the opponent has a Toxapex that traps Kingambit on the first turn.
const trappedLog = `${log.slice(0, log.indexOf('|start'))}|start
|switch|p1a: Kingambit|Kingambit|100/100
|switch|p2a: Toxapex|Toxapex|100/100
|turn|1
|
|move|p1a: Kingambit|Swords Dance|p1a: Kingambit
|-boost|p1a: Kingambit|atk|2
|move|p2a: Toxapex|Infestation|p1a: Kingambit
|-damage|p1a: Kingambit|96/100
|-activate|p1a: Kingambit|move: Infestation|[of] p2a: Toxapex
|
|-heal|p1a: Kingambit|100/100|[from] item: Leftovers
|-damage|p1a: Kingambit|88/100|[from] move: Infestation|[partiallytrapped]
|upkeep
|turn|2
|
|move|p1a: Kingambit|Iron Head|p2a: Toxapex
|-damage|p2a: Toxapex|60/100
|move|p2a: Toxapex|Infestation|p1a: Kingambit
|-damage|p1a: Kingambit|84/100
|
|win|PlayerTwo`.replace('|poke|p2|Great Tusk|', '|poke|p2|Toxapex|');

const priceAs = (turn: GameTurn, played: PlayedTurn, ...fixes: Fix[]) => priceTurn({
  board: boards.get(turn.turn)!, turn, side: 'p1', played, sleepClause: false,
  habits: fixes.map((fix): HabitTurn =>
    ({ habit: 'stayed-in', turn: turn.turn, pokemon: '', versus: '', knockedOut: false, fix })),
});
/** The habit with this fix on `number`, priced as if the turn had gone like `played`. */
const price = (number: number, played: PlayedTurn, ...fixes: Fix[]) => priceAs(game.turns[number - 1]!, played, ...fixes);
const move = (name: string, tera = false) => ({ kind: 'move' as const, name, tera });

const knockedOut: PlayedTurn = { p1: null, p2: move('Close Combat'), prevented: { p1: 'faint' } };
const beforeMoving = await price(1, knockedOut, { kind: 'switch' }, { kind: 'tera' },
  { kind: 'move', moveIds: ['swordsdance', 'kowtowcleave', 'ironhead'] });

test('knocked out before moving: both prices use a guess at the move', () => {
  const [switched] = beforeMoving;
  assert.equal(switched!.playedLabel, 'knocked out before moving');
  assert.equal(switched!.fixLabel, 'switch to Dragapult');
  assert.equal(typeof switched!.cost, 'number');
  assert.equal(typeof switched!.costExpected, 'number');
});

test('losing a Pokémon that an immune teammate would have saved costs points', () => {
  assert.ok(beforeMoving[0]!.cost! > 5, `${beforeMoving[0]!.cost}`);
});

test('the Tera fix for a player who never moved is a move with Tera', () => {
  assert.match(beforeMoving[1]!.fixLabel!, / with Tera Ghost$/);
  assert.ok(beforeMoving[1]!.cost! > 5, `${beforeMoving[1]!.cost}`);
});

test('a guessed move is not its own fix', () => {
  // The best of Kingambit's ordinary moves is the guess, and the fix as well.
  const { playedLabel, fixLabel, cost, costExpected } = beforeMoving[2]!;
  assert.deepEqual([playedLabel, fixLabel, cost, costExpected], ['knocked out before moving', null, null, null]);
});

test('the same turn seen from the winning side has the opposite sign', async () => {
  const [stayed] = await priceTurn({
    board: boards.get(1)!, side: 'p2', sleepClause: false, turn: game.turns[0]!,
    played: { p1: move('Kowtow Cleave'), p2: move('Close Combat') },
    habits: [{ habit: 'stayed-in', turn: 1, pokemon: '', versus: '', knockedOut: false, fix: { kind: 'switch' } }],
  });
  assert.equal(stayed!.fixLabel, 'switch to Garganacl');
  assert.ok(stayed!.cost! < -5, `${stayed!.cost}`);
});

test('a fix that was not a legal choice drops the turn, and only that habit', async () => {
  const priced = await price(2, { p1: move('Draco Meteor'), p2: null, prevented: { p2: 'faint' } },
    { kind: 'switch' }, { kind: 'move', moveIds: ['shadowball'] });
  assert.deepEqual(priced.map(turn => turn.fix.kind), ['move']);
});

test('a trapped player could not have switched: only that habit is dropped', async () => {
  const trapped = await rebuild({ ...replay, id: 'gen9ou-3', log: trappedLog }, [2]);
  const habit = { turn: 2, pokemon: 'Kingambit', versus: 'Toxapex', knockedOut: false };
  const priced = await priceTurn({
    board: trapped.boards.get(2)!, turn: trapped.game.turns[1]!, side: 'p1', sleepClause: false,
    played: { p1: move('Iron Head'), p2: move('Infestation') },
    habits: [
      { ...habit, habit: 'stayed-in', fix: { kind: 'switch' } }, { ...habit, habit: 'tera-held', fix: { kind: 'tera' } },
    ],
  });
  assert.deepEqual(priced.map(({ habit: id, fixLabel }) => [id, fixLabel]), [['tera-held', 'Iron Head with Tera Ghost']]);
  assert.equal(typeof priced[0]!.cost, 'number');
});

test('a player held to one move by a Choice item could not have used another', async () => {
  const again = `${log.slice(0, log.indexOf('|move|p1a: Dragapult|Light Screen'))}|move|p1a: Dragapult|Draco Meteor|p2a: Garganacl
|-damage|p2a: Garganacl|70/100
|
|win|PlayerOne`;
  const locked = await rebuild({ ...replay, id: 'gen9ou-4', log: again }, [3],
    team.replace('Dragapult @ Leftovers', 'Dragapult @ Choice Specs'));
  const habit = { turn: 3, pokemon: 'Dragapult', versus: 'Garganacl', knockedOut: false };
  const priced = await priceTurn({
    board: locked.boards.get(3)!, turn: locked.game.turns[2]!, side: 'p1', sleepClause: false,
    played: { p1: move('Draco Meteor'), p2: move('Salt Cure') },
    habits: [
      { ...habit, habit: 'stayed-in', fix: { kind: 'move', moveIds: ['shadowball'] } },
      { ...habit, habit: 'tera-held', fix: { kind: 'tera' } },
    ],
  });
  assert.deepEqual(priced.map(({ habit: id }) => id), ['tera-held']);
});

test('a legal fix that would do nothing keeps the turn, without a price', async () => {
  // Light Screen is already up, so the engine leaves it out of its options.
  const [pointless] = await price(4, { p1: move('Shadow Ball'), p2: move('Salt Cure') },
    { kind: 'move', moveIds: ['lightscreen'] });
  assert.deepEqual([pointless!.playedLabel, pointless!.fixLabel, pointless!.cost, pointless!.costExpected],
    ['Shadow Ball', null, null, null]);
});

test('the opponent was knocked out before moving: both prices use a guess at the reply', async () => {
  // Great Tusk only knows Close Combat, so that has to be the guess, with Tera only when the log shows it.
  const fix: Fix = { kind: 'move', moveIds: ['shadowball'] };
  const turn = game.turns[1]!;
  for (const tera of [false, true]) {
    const [guessed] = await priceAs({ ...turn, reply: { ...turn.reply, tera } },
      { p1: move('Draco Meteor'), p2: null, prevented: { p2: 'faint' } }, fix);
    const [known] = await price(2, { p1: move('Draco Meteor'), p2: move('Close Combat', tera) }, fix);
    assert.equal(typeof guessed!.cost, 'number');
    assert.deepEqual(guessed, known);
  }
});

test('the opponent could not move: priced against the expected replies only', async () => {
  const [other] = await price(2, { p1: move('Draco Meteor'), p2: null, prevented: { p2: 'par' } }, { kind: 'other' });
  assert.equal(other!.cost, null);
  assert.equal(typeof other!.costExpected, 'number');
  assert.notEqual(other!.fixLabel, null);
});

test('a player who could not move has no price', async () => {
  const [stopped] = await price(3, { p1: null, p2: move('Salt Cure'), prevented: { p1: 'par' } }, { kind: 'stay' });
  assert.deepEqual([stopped!.playedLabel, stopped!.fixLabel, stopped!.cost, stopped!.costExpected],
    ['could not move', null, null, null]);
});

test('an action the engine does not list takes away only the prices that need it', async () => {
  const [reply] = await price(3, { p1: move('Shadow Ball'), p2: move('Splash') }, { kind: 'other' });
  assert.deepEqual([reply!.cost, typeof reply!.costExpected], [null, 'number']);
  const [own] = await price(3, { p1: move('Splash'), p2: move('Salt Cure') }, { kind: 'stay' });
  assert.deepEqual([own!.playedLabel, own!.fixLabel, own!.cost, own!.costExpected], ['Splash', null, null, null]);
});
