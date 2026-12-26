import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPublishedSets } from '../src/engine/published-sets.ts';

const small = JSON.parse(readFileSync(new URL('fixtures/sets-small.json', import.meta.url), 'utf8'));

test('a published set keeps every option of a slot', async () => {
  const { assumptions } = await readPublishedSets([small], ['Clefable']);
  const { sourceDetail, ability, item, moves, spread } = assumptions!.pokemon.clefable!;
  assert.equal(sourceDetail, 'Smogon sets gen9ou');
  assert.equal(ability!.value, 'Magic Guard');
  assert.deepEqual(item!.options, ['Leftovers', 'Sticky Barb', 'Rocky Helmet']);
  assert.deepEqual(moves.map(move => move.value), ['Stealth Rock', 'Moonblast', 'Moonlight', 'Thunder Wave']);
  assert.deepEqual(moves[3]!.options, ['Thunder Wave', 'Knock Off']);
  assert.equal(moves[0]!.options, undefined);
  assert.deepEqual([spread!.nature, spread!.evs],
    ['Bold', { hp: 252, atk: 0, def: 252, spa: 0, spd: 4, spe: 0 }]);
});

test("a species' other sets come along as alternatives", async () => {
  const { assumptions } = await readPublishedSets([small], ['Clefable']);
  const { alternatives } = assumptions!.pokemon.clefable!;
  assert.deepEqual(alternatives!.map(set => set.ability!.value), ['Magic Guard', 'Unaware']);
  assert.deepEqual(alternatives![1]!.ivs, { atk: 0 });
});

test('Ubers is only read for a species OU does not list', async () => {
  const changed = (item: string) => ({ moves: ['Moonblast'], ability: 'Pressure', item, teratypes: ['Fire'] });
  const ou = { Clefable: { Main: changed('Leftovers') } };
  const ubers = { Clefable: { Main: changed('Life Orb') }, Mewtwo: { Main: changed('Life Orb') } };
  const { assumptions } = await readPublishedSets([ou, ubers], ['Clefable', 'Mewtwo', 'Pikachu']);
  assert.equal(assumptions!.pokemon.clefable!.item!.value, 'Leftovers');
  assert.equal(assumptions!.pokemon.mewtwo!.sourceDetail, 'Smogon sets gen9ubers');
  assert.deepEqual(Object.keys(assumptions!.pokemon), ['clefable', 'mewtwo']);
});

test('the Tera type is that of the set sharing the most moves', async () => {
  const { teraTypeFor } = await readPublishedSets([small], ['Clefable']);
  assert.equal(teraTypeFor('Clefable', ['Stealth Rock', 'Moonblast']), 'Water');
  assert.equal(teraTypeFor('Clefable', ['Calm Mind', 'Moonblast', 'Moonlight', 'Thunder Wave']), 'Poison');
  assert.equal(teraTypeFor('Pikachu', ['Thunderbolt']), null);
});

test('no published sets means no assumptions', async () => {
  assert.equal((await readPublishedSets([], ['Clefable'])).assumptions, null);
  assert.equal((await readPublishedSets([small], ['Pikachu'])).assumptions, null);
});
