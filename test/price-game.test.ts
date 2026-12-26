import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ReplayData } from '@fulllifegames/replay-core';
import { priceGame } from '../src/engine/price-game.ts';
import { readGame } from '../src/read-game.ts';
import type { Fix, HabitId, HabitTurn } from '../src/types.ts';

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const replay = JSON.parse(fixture('short-game.json')) as ReplayData;
const teamText = fixture('short-game-team.txt');
const game = readGame(replay, 'p1', teamText);

const habit = (id: HabitId, turn: number, pokemon: string, fix: Fix): HabitTurn =>
  ({ habit: id, turn, pokemon, versus: game.turns[turn - 1]?.opposing.species ?? '', knockedOut: false, fix });
const stayedIn = habit('stayed-in', 10, 'Iron Valiant', { kind: 'switch' });
const teraHeld = habit('tera-held', 10, 'Iron Valiant', { kind: 'tera' });
const stopped = habit('stayed-in', 12, 'Latios', { kind: 'switch' });
const secondMove = habit('stayed-in', 13, 'Latios', { kind: 'switch' });   // after another move on turn 11
const switchedIn = habit('bad-switch-in', 15, 'Glimmora', { kind: 'other' });
const noSuchMove = habit('skipped-removal', 15, 'Latios', { kind: 'move', moveIds: ['defog'] });
const opponentFell = habit('stayed-in', 19, 'Scizor', { kind: 'switch' });
// The first of these has no list of moves, which breaks the pricing of its turn.
const broken = [
  habit('skipped-removal', 20, 'Latios', { kind: 'move' } as unknown as Fix),
  habit('stayed-in', 20, 'Latios', { kind: 'switch' }),
];
const pastTheEnd = [
  habit('stayed-in', 30, 'Latios', { kind: 'switch' }), habit('hit-immunity', 30, 'Latios', { kind: 'other' }),
];
const habits = [stayedIn, teraHeld, stopped, secondMove, switchedIn, noSuchMove, opponentFell, ...broken, ...pastTheEnd];

const price = (some: HabitTurn[]) => priceGame({
  replay, game, habits: some, teamText, pricedWith: 'test settings',
  data: { usage: null, topTera: new Map(), published: [], notices: [] },
});
const priced = await price(habits);
const find = ({ habit: id, turn }: HabitTurn) => priced.turns.find(each => each.habit === id && each.turn === turn)!;

test('every habit turn comes back once, except where the fix was not a legal choice', () => {
  const asHabit = ({ playedLabel, fixLabel, cost, costExpected, ...rest }: typeof priced.turns[number]) => rest;
  assert.deepEqual(priced.turns.map(asHabit), habits.filter(each => each !== noSuchMove));
});

test('prices are plausible', () => {
  for (const { cost, costExpected } of priced.turns) {
    for (const points of [cost, costExpected]) assert.ok(points === null || Math.abs(points) <= 100, `${points}`);
  }
  assert.equal(typeof find(stayedIn).cost, 'number');
  assert.equal(typeof find(stayedIn).costExpected, 'number');
});

test('the labels say what was played and what it is compared with', () => {
  assert.equal(find(stayedIn).playedLabel, 'Destiny Bond');
  assert.match(find(stayedIn).fixLabel!, /^switch to /);
  assert.equal(find(teraHeld).fixLabel, 'Destiny Bond with Tera Dark');
  assert.equal(find(switchedIn).playedLabel, 'switch to Glimmora');
  assert.doesNotMatch(find(switchedIn).fixLabel!, /Glimmora/);
});

test('a Pokémon that used two moves without leaving has a price for the second', () => {
  assert.equal(find(secondMove).playedLabel, 'Draco Meteor');
  assert.equal(typeof find(secondMove).cost, 'number');
  assert.equal(typeof find(secondMove).costExpected, 'number');
});

test('a turn lost to paralysis is kept without a price', () => {
  const { playedLabel, fixLabel, cost, costExpected } = find(stopped);
  assert.deepEqual([playedLabel, fixLabel, cost, costExpected], ['could not move', null, null, null]);
});

test('an opponent who was knocked out before moving still gives both prices', () => {
  assert.equal(typeof find(opponentFell).cost, 'number');
  assert.equal(typeof find(opponentFell).costExpected, 'number');
});

test('a turn that cannot be rebuilt or priced still counts, and is listed once', () => {
  for (const each of [...broken, ...pastTheEnd]) {
    assert.deepEqual([find(each).fixLabel, find(each).cost, find(each).costExpected], [null, null, null]);
  }
  assert.equal(find(broken[0]!).playedLabel, 'Draco Meteor');
  assert.deepEqual(priced.notRebuilt, [20, 30]);
});

test('an error that affects the whole game is thrown', async () => {
  await assert.rejects(priceGame({ replay, game, habits, teamText, pricedWith: '', data: null as never }), TypeError);
});

test('the facts of the game are passed on', () => {
  const { turns, notRebuilt, ...facts } = priced;
  assert.deepEqual(facts, {
    id: 'gen9ou-1', opponent: 'PlayerTwo', result: 'loss', teamKnown: true, luck: game.luck, pricedWith: 'test settings',
  });
});

test('the same input gives the same prices', async () => {
  const again = await price([stayedIn, secondMove]);   // one turn of each kind of search
  assert.deepEqual(again.turns, [find(stayedIn), find(secondMove)]);
});
