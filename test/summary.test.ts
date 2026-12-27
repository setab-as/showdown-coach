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

const found = (list: { id: HabitId }[]) => list.map(each => each.id);

describe('summarise', () => {
  test('a habit needs three different games', () => {
    const five = [[turn(5), turn(5), turn(5)], [turn(5), turn(5)]];
    const two = summarise(games(...five));
    assert.deepEqual([two.ranked, two.unclear], [[], []]);
    const three = summarise(games(...five, [turn(5)]));
    assert.deepEqual(found([...three.ranked, ...three.unclear]), ['stayed-in']);
    assert.deepEqual([three.ranked[0]!.count, three.ranked[0]!.games], [6, 3]);
  });

  test('a clear cost is ranked', () => {
    const { ranked, unclear } = summarise(costing(8, 10, 12));
    assert.deepEqual([found(ranked), unclear], [['stayed-in'], []]);
    assert.equal(ranked[0]!.averageCost, 10);
    assert.equal(ranked[0]!.totalCost, 30);
    assert.ok(Math.abs(ranked[0]!.margin! - 2.31) < 0.01, `${ranked[0]!.margin}`);
  });

  test('a noisy cost is not', () => {
    const { ranked, unclear } = summarise(costing(20, -20, 3));
    assert.deepEqual([ranked, found(unclear)], [[], ['stayed-in']]);
    assert.equal(unclear[0]!.averageCost, 1);
  });

  test('the safety check can hold a habit back', () => {
    const checked = (...checks: (number | null)[]) => summarise(games(
      ...[8, 10, 12].map((cost, i) => [turn(cost, { costExpected: checks[i]! })])));
    assert.deepEqual(found(checked(-5, 1, 1).unclear), ['stayed-in']);
    assert.deepEqual(found(checked(null, null, null).unclear), ['stayed-in']);
    assert.deepEqual(found(checked(null, 1, null).ranked), ['stayed-in']);
  });

  test('held Tera uses the cautious price', () => {
    const { ranked } = summarise(games([held(30, 8)], [held(30, 10)], [held(30, 12)]));
    assert.equal(ranked[0]!.averageCost, 10);
    assert.equal(ranked[0]!.totalCost, 30);
    assert.deepEqual(ranked[0]!.examples.map(each => each.cost), [12, 10, 8]);
    const heldBack = summarise(games([held(-30, 8)], [held(-30, 10)], [held(-30, 12)]));
    assert.deepEqual(found(heldBack.unclear), ['tera-held']);
    assert.deepEqual(found(summarise(games([held(30, -8)], [held(30, -10)], [held(30, -12)])).unclear), ['tera-held']);
  });

  test('habits rank by total points', () => {
    const often = turn(5);
    const costly = turn(8, { habit: 'bad-setup' });
    const { ranked } = summarise(games([often, often, costly], [often, often, costly], [often, often, costly]));
    assert.deepEqual(found(ranked), ['stayed-in', 'bad-setup']);
  });

  test('habits with an unclear cost are listed most frequent first', () => {
    const rare = turn(null);
    const often = turn(null, { habit: 'bad-setup' });
    const { unclear } = summarise(games([rare, often, often], [rare, often], [rare, often]));
    assert.deepEqual(found(unclear), ['bad-setup', 'stayed-in']);
  });

  test('turns without a price still count', () => {
    const { ranked } = summarise(games([turn(10), turn(null, { knockedOut: true })], [turn(10)], [turn(10)]));
    assert.deepEqual(
      [ranked[0]!.count, ranked[0]!.knockedOut, ranked[0]!.averageCost, ranked[0]!.totalCost], [4, 1, 10, 30]);
  });

  test('fewer than three prices is unclear', () => {
    const { ranked, unclear } = summarise(games([turn(10)], [turn(10)], [turn(null)]));
    assert.deepEqual([ranked, found(unclear)], [[], ['stayed-in']]);
    const none = summarise(games([turn(null)], [turn(null)], [turn(null)])).unclear[0]!;
    assert.deepEqual([none.averageCost, none.margin, none.totalCost, none.examples], [null, null, 0, []]);
  });

  test('the most common Pokémon is named', () => {
    const mostly = (...names: string[]) => summarise(games(
      ...names.slice(0, 3).map((name, i) => [name, ...(i === 0 ? names.slice(3) : [])]
        .map(pokemon => turn(1, { pokemon }))))).ranked[0]!.mostly;
    assert.deepEqual(mostly('Scizor', 'Latios', 'Latios', 'Glimmora', 'Kyurem'), { pokemon: 'Latios', count: 2 });
    assert.equal(mostly('Scizor', 'Latios', 'Glimmora', 'Kyurem', 'Gholdengo'), null);
  });

  test('turns are counted per win and per loss', () => {
    const { ranked } = summarise([
      game([turn(1), turn(1), turn(1)], { id: 'a' }),
      game([turn(1)], { id: 'b', result: 'loss' }),
      game([], { id: 'c', result: 'loss' }),
      game([turn(1)], { id: 'd', result: 'tie' }),
    ]);
    assert.deepEqual([ranked[0]!.perWin, ranked[0]!.perLoss], [3, 0.5]);
  });

  test('rates are null when there are no wins or no losses', () => {
    const won = summarise(costing(1, 1, 1)).ranked[0]!;
    assert.deepEqual([won.perWin, won.perLoss], [1, null]);
    const lost = summarise(costing(1, 1, 1).map(each => ({ ...each, result: 'loss' as const }))).ranked[0]!;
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

  test('examples are the most costly turns', () => {
    const list = [5, -3, 9, 7, 2].map((cost, i) => [turn(cost, { turn: 10 + i })]);
    const { examples } = summarise(games(...list)).ranked[0] ?? summarise(games(...list)).unclear[0]!;
    assert.deepEqual(examples.map(each => each.cost), [9, 7, 5]);
    assert.deepEqual(examples[0], {
      gameId: 'gen9ou-3', gameNumber: 3, opponent: 'PlayerTwo', turn: 12, cost: 9,
      played: 'Draco Meteor', fix: 'switch to Scizor',
    });
    assert.deepEqual(summarise(costing(-1, -2, 0)).unclear[0]!.examples, []);
  });
});
