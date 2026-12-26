import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestOf, fittingOptions } from '../src/engine/choose-fix.ts';
import type { Fix, Mon } from '../src/types.ts';

const user: Mon = { species: 'Dragapult', types: ['Dragon', 'Ghost'], hp: 100, shown: [] };
const choices = [
  'move dragondance', 'move dragondance terastallize',
  'move shadowball', 'move shadowball terastallize',
  'move uturn > switch 2', 'move uturn > switch 3',
  'move uturn terastallize > switch 2', 'move uturn terastallize > switch 3',
  'switch 2', 'switch 3',
];
const options = choices.map(choice => ({ choice }));
const fitting = (fix: Fix, played: string | null, from = options) =>
  fittingOptions(from, fix, played, user).map(option => option.choice);

test('a switch fix is any switch, and not a move that switches out', () => {
  assert.deepEqual(fitting({ kind: 'switch' }, 'move shadowball'), ['switch 2', 'switch 3']);
});

test('staying in is any move without Tera, also one that switches out', () => {
  assert.deepEqual(fitting({ kind: 'stay' }, 'switch 2'),
    ['move dragondance', 'move shadowball', 'move uturn > switch 2', 'move uturn > switch 3']);
});

test('a move fix is one of the named moves', () => {
  assert.deepEqual(fitting({ kind: 'move', moveIds: ['shadowball', 'defog'] }, 'switch 2'), ['move shadowball']);
  assert.deepEqual(fitting({ kind: 'move', moveIds: ['defog'] }, 'switch 2'), []);
});

test('not setting up leaves out the boosting moves the rules know', () => {
  assert.deepEqual(fitting({ kind: 'not-setup' }, 'move dragondance'),
    ['move shadowball', 'move uturn > switch 2', 'move uturn > switch 3', 'switch 2', 'switch 3']);
});

test('another action than a move leaves out that move, wherever it leads and with or without Tera', () => {
  const rest = ['move dragondance', 'move shadowball', 'switch 2', 'switch 3'];
  assert.deepEqual(fitting({ kind: 'other' }, 'move uturn > switch 2'), rest);
  assert.deepEqual(fitting({ kind: 'other' }, 'move uturn terastallize > switch 2'), rest);
});

test('another action than a switch leaves out every way to bring that Pokémon in', () => {
  assert.deepEqual(fitting({ kind: 'other' }, 'switch 2'),
    ['move dragondance', 'move shadowball', 'move uturn > switch 3', 'switch 3']);
});

test('the Tera fix is the played move with Tera, bringing in the same Pokémon', () => {
  assert.deepEqual(fitting({ kind: 'tera' }, 'move shadowball'), ['move shadowball terastallize']);
  assert.deepEqual(fitting({ kind: 'tera' }, 'move uturn > switch 3'), ['move uturn terastallize > switch 3']);
  // The list of legal choices names no Pokémon to bring in.
  assert.deepEqual(fitting({ kind: 'tera' }, 'move uturn > switch 3', [{ choice: 'move uturn terastallize' }]),
    ['move uturn terastallize']);
});

test('with an unknown played action, any action that could be the fix fits', () => {
  assert.equal(fitting({ kind: 'tera' }, null).length, 4);
  assert.equal(fitting({ kind: 'other' }, null).length, 6);
});

test('the best option has the highest value', () => {
  const ranked = [{ choice: 'switch 2', ev: -0.2 }, { choice: 'switch 3', ev: 0.1 }, { choice: 'switch 4', ev: 0 }];
  assert.equal(bestOf(ranked)?.choice, 'switch 3');
  assert.equal(bestOf([]), null);
});
