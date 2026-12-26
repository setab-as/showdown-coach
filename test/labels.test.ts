import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlayedTurn } from '@fulllifegames/eval-engine';
import { optionLabel, playedLabel } from '../src/engine/labels.ts';

const played = (p1: PlayedTurn['p1'], rest: Partial<PlayedTurn> = {}): PlayedTurn => ({ p1, p2: null, ...rest });

test("the engine's options are put in plain words", () => {
  assert.equal(optionLabel('Shadow Ball', 'Ghost'), 'Shadow Ball');
  assert.equal(optionLabel('Tera + Shadow Ball', 'Ghost'), 'Shadow Ball with Tera Ghost');
  assert.equal(optionLabel('→ Kingambit', 'Ghost'), 'switch to Kingambit');
  assert.equal(optionLabel('U-turn → Iron Moth', 'Ghost'), 'U-turn to Iron Moth');
  assert.equal(optionLabel('Tera + U-turn → Iron Moth', 'Ghost'), 'U-turn to Iron Moth with Tera Ghost');
});

test('what the player did is put in the same words', () => {
  assert.equal(playedLabel(played({ kind: 'move', name: 'Shadow Ball' }), 'p1', 'Ghost'), 'Shadow Ball');
  assert.equal(playedLabel(played({ kind: 'move', name: 'U-turn', pivotTarget: 'Iron Moth', tera: true }), 'p1', 'Ghost'),
    'U-turn to Iron Moth with Tera Ghost');
  assert.equal(playedLabel(played({ kind: 'switch', name: 'Gambit', species: 'Kingambit' }), 'p1', null),
    'switch to Kingambit');
});

test('a player who never acted is described', () => {
  assert.equal(playedLabel(played(null, { prevented: { p1: 'faint' } }), 'p1', null), 'knocked out before moving');
  assert.equal(playedLabel(played(null, { prevented: { p1: 'par' } }), 'p1', null), 'could not move');
});
