import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { summarise } from '../src/summary.ts';
import type { HabitId, PricedGame, PricedTurn } from '../src/types.ts';

const turn = (cost: number | null, extra: Partial<PricedTurn> = {}): PricedTurn => ({
  habit: 'stayed-in', turn: 1, pokemon: 'Latios', versus: 'Kyurem', knockedOut: false, fix: { kind: 'switch' },
  playedLabel: 'Draco Meteor', fixLabel: cost === null ? null : 'switch to Scizor', cost, costExpected: cost, ...extra,
});

/** A turn of the habit that swaps the two prices. */
const held = (cost: number, costExpected: number) => turn(cost, { habit: 'tera-held', costExpected });

const noLuck = () => ({ crits: 0, misses: 0, lostTurns: 0 });

const game = (turns: PricedTurn[], extra: Partial<PricedGame> = {}): PricedGame => ({
  id: 'gen9ou-1', opponent: 'PlayerTwo', result: 'win', teamKnown: true, turns, notRebuilt: [],
  luck: { against: noLuck(), inFavour: noLuck() }, pricedWith: 'test', ...extra,
});

/** One game for each list of turns. */
const games = (...turns: PricedTurn[][]) => turns.map((each, i) => game(each, { id: `gen9ou-${i + 1}` }));

/** Three games with one turn of each cost. */
const costing = (...costs: number[]) => games(...costs.map(cost => [turn(cost)]));

/** The examples of the only habit, when each turn is in a game of its own. */
const examples = (...turns: PricedTurn[]) => summarise(games(...turns.map(each => [each]))).habits[0]!.examples;

/** The turn numbers of the examples, for turns numbered from 1 in the order given. */
const chosen = (...turns: PricedTurn[]) => examples(...turns.map((each, i) => ({ ...each, turn: i + 1 })))
  .map(each => each.turn);

const found = (list: { id: HabitId }[]) => list.map(each => each.id);

describe('summarise', () => {
  test('a habit needs three different games', () => {
    const five = [[turn(5), turn(5), turn(5)], [turn(5), turn(5)]];
    assert.deepEqual(summarise(games(...five)).habits, []);
    const { habits } = summarise(games(...five, [turn(5)]));
    assert.deepEqual(found(habits), ['stayed-in']);
    assert.deepEqual([habits[0]!.count, habits[0]!.games], [6, 3]);
  });

  test('habits rank by games, then by times', () => {
    const wide = turn(1);
    const often = turn(9, { habit: 'bad-setup' });
    const rare = turn(9, { habit: 'over-switched' });
    const { habits } = summarise(games(
      [wide, rare, often, often, often], [wide, rare, often, often, often], [wide, rare, often, often, often],
      [wide]));
    assert.deepEqual(found(habits), ['stayed-in', 'bad-setup', 'over-switched']);
    assert.deepEqual(habits.map(each => [each.count, each.games]), [[4, 4], [9, 3], [3, 3]]);
  });

  test('turns without a price still count', () => {
    const { habits } = summarise(games([turn(10), turn(null, { knockedOut: true })], [turn(10)], [turn(10)]));
    assert.deepEqual([habits[0]!.count, habits[0]!.knockedOut], [4, 1]);
  });

  test('the most common Pokémon is named', () => {
    const mostly = (...names: string[]) => summarise(games(
      ...names.slice(0, 3).map((name, i) => [name, ...(i === 0 ? names.slice(3) : [])]
        .map(pokemon => turn(1, { pokemon }))))).habits[0]!.mostly;
    assert.deepEqual(mostly('Scizor', 'Latios', 'Latios', 'Glimmora', 'Kyurem'), { pokemon: 'Latios', count: 2 });
    assert.equal(mostly('Scizor', 'Latios', 'Glimmora', 'Kyurem', 'Gholdengo'), null);
  });

  test('turns are counted per win and per loss', () => {
    const { habits } = summarise([
      game([turn(1), turn(1), turn(1)], { id: 'a' }),
      game([turn(1)], { id: 'b', result: 'loss' }),
      game([], { id: 'c', result: 'loss' }),
      game([turn(1)], { id: 'd', result: 'tie' }),
    ]);
    assert.deepEqual([habits[0]!.perWin, habits[0]!.perLoss], [3, 0.5]);
  });

  test('rates are null when there are no wins or no losses', () => {
    const won = summarise(costing(1, 1, 1)).habits[0]!;
    assert.deepEqual([won.perWin, won.perLoss], [1, null]);
    const lost = summarise(costing(1, 1, 1).map(each => ({ ...each, result: 'loss' as const }))).habits[0]!;
    assert.deepEqual([lost.perWin, lost.perLoss], [null, 1]);
  });

  test('under 15 games is a small sample', () => {
    const many = (length: number) => summarise(games(...Array.from({ length }, () => []))).smallSample;
    assert.deepEqual([many(14), many(15)], [true, false]);
  });

  test('results, luck and turns not rebuilt are added up', () => {
    const luck = { against: { crits: 1, misses: 2, lostTurns: 3 }, inFavour: { crits: 4, misses: 5, lostTurns: 6 } };
    const report = summarise([
      game([], { luck, notRebuilt: [3, 4] }),
      game([], { luck, result: 'loss', notRebuilt: [7] }),
      game([], { result: 'tie' }),
    ]);
    assert.deepEqual(report.games, { total: 3, wins: 1, losses: 1, ties: 1 });
    assert.deepEqual(report.luck,
      { against: { crits: 2, misses: 4, lostTurns: 6 }, inFavour: { crits: 8, misses: 10, lostTurns: 12 } });
    assert.equal(report.notRebuilt, 3);
  });

  test('examples are the costliest turns the engine agrees on', () => {
    const list = examples(...[5, 9, 7, 2].map((cost, i) => turn(cost, { turn: 10 + i })));
    assert.deepEqual(list.map(each => each.suggestion), Array(3).fill('switch to Scizor'));
    assert.deepEqual(list.map(each => each.turn), [11, 12, 10]);
    assert.deepEqual(list[0], {
      gameId: 'gen9ou-2', gameNumber: 2, opponent: 'PlayerTwo', turn: 11, pokemon: 'Latios', versus: 'Kyurem',
      played: 'Draco Meteor', suggestion: 'switch to Scizor',
    });
  });

  test('a turn the two prices disagree on has no suggestion', () => {
    const list = examples(turn(20, { turn: 1, costExpected: -1 }), turn(2, { turn: 2 }), turn(2, { turn: 3 }));
    assert.deepEqual(list.map(each => [each.turn, each.suggestion]),
      [[2, 'switch to Scizor'], [3, 'switch to Scizor'], [1, null]]);
  });

  test('a check of exactly zero is enough', () => {
    assert.equal(examples(turn(72, { costExpected: 0 }), turn(null), turn(null))[0]!.suggestion, 'switch to Scizor');
  });

  test('a tiny gain is not suggested', () => {
    const suggested = (cost: number) =>
      examples(turn(cost, { costExpected: 5 }), turn(null), turn(null))[0]!.suggestion;
    assert.deepEqual([suggested(0.9), suggested(1)], [null, 'switch to Scizor']);
  });

  test('a missing price or check means no suggestion', () => {
    const list = examples(turn(9, { costExpected: null }), turn(null, { costExpected: 9 }), turn(null));
    assert.deepEqual(list.map(each => each.suggestion), [null, null, null]);
  });

  test('other turns fill up the examples', () => {
    const fell = turn(null, { knockedOut: true });
    assert.deepEqual(chosen(turn(0), turn(null), fell, turn(-4), fell), [3, 5, 1]);
    // A suggestion comes before a knock-out without one.
    assert.deepEqual(chosen(fell, turn(5), turn(null)), [2, 1, 3]);
  });

  test('examples of one game are in turn order', () => {
    const late = turn(null, { turn: 30 });
    const early = turn(null, { turn: 4 });
    const { habits } = summarise(games([late, early], [turn(null)], [turn(null)]));
    assert.deepEqual(habits[0]!.examples.map(each => [each.gameNumber, each.turn]), [[1, 4], [1, 30], [2, 1]]);
  });

  test('held Tera puts the cautious price first', () => {
    assert.deepEqual(chosen(held(30, 1), held(5, 10), held(0, 0)), [2, 1, 3]);
    // Expected price 20 with a check below zero, then expected price 10 with a check of zero.
    assert.deepEqual(examples(held(-1, 20), held(0, 10), held(0, 0)).map(each => each.suggestion),
      ['switch to Scizor', null, null]);
  });
});
