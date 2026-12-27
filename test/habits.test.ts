import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHabitTurns } from '../src/habits.ts';
import type { Game, GameTurn, Mon, PlayedAction, TeamMember } from '../src/types.ts';

const mon = (species: string, types: string[], over: Partial<Mon> = {}): Mon =>
  ({ species, types, hp: 100, shown: [], ...over });
const valiant = mon('Iron Valiant', ['Fairy', 'Fighting']);
const gambit = mon('Kingambit', ['Dark', 'Steel']);
const lando = mon('Landorus-Therian', ['Ground', 'Flying']);
const slowking = mon('Slowking-Galar', ['Poison', 'Psychic']);   // beats Iron Valiant only
const braviary = mon('Braviary', ['Normal', 'Flying']);
const blissey = mon('Blissey', ['Normal']);
const milotic = mon('Milotic', ['Water']);
const zamazenta = mon('Zamazenta', ['Fighting']);

const move = (id: string, tera = false): PlayedAction => ({ kind: 'move', id, tera });
const to = (species: string): PlayedAction => ({ kind: 'switch', id: species, tera: false });
const none: PlayedAction = { kind: 'none', id: '', tera: false };

const turn = (over: Partial<GameTurn> = {}): GameTurn => ({
  turn: 1, own: valiant, opposing: slowking, bench: [gambit], ownHazards: [], opposingHazards: [],
  played: move('shadowball'), reply: move('sludgebomb'), fainted: null, faintedTo: null, immune: false, ...over,
});
const member = (m: Mon, teraType: string | null, moves: string[] = []): TeamMember =>
  ({ species: m.species, types: m.types, moves, teraType });
const plain = [member(valiant, 'Ghost'), member(gambit, 'Fighting'), member(lando, 'Ghost')];
const game = (turns: Partial<GameTurn>[], team = plain): Game => ({
  id: 'g', opponent: 'Rival', side: 'p1', result: 'loss', teamKnown: true, team,
  turns: turns.map((t, i) => turn({ turn: i + 1, ...t })),
  luck: { against: { crits: 0, misses: 0, lostTurns: 0 }, inFavour: { crits: 0, misses: 0, lostTurns: 0 } },
});
const found = (turns: Partial<GameTurn>[], team = plain) =>
  findHabitTurns(game(turns, team)).map(h => `${h.habit}@${h.turn}`).sort();

const rocks = [member(lando, 'Ghost', ['stealthrock', 'uturn'])];
const defog = [member(lando, 'Ghost', ['defog', 'uturn'])];
const ko = { played: none, fainted: 'Iron Valiant', faintedTo: 'sludgebomb' };

type Case = [string, Partial<GameTurn>[], TeamMember[], string[]];
const cases: Case[] = [
  ['stayed in against a type that beats it', [{}], plain, ['stayed-in@1']],
  ['stayed in against a move already shown',
    [{ own: gambit, bench: [lando], opposing: { ...braviary, shown: ['closecombat'] } }], plain, ['stayed-in@1']],
  ['a move not shown yet is no warning', [{ own: gambit, bench: [lando], opposing: braviary }], plain, []],
  ['no healthy teammate to switch to', [{ bench: [{ ...gambit, hp: 24 }] }], plain, []],
  ['no teammate that is safe', [{ bench: [{ ...valiant, species: 'Other' }] }], plain, []],
  ['using Tera is not staying in', [{ played: move('shadowball', true) }], plain, []],
  ['a move that switches out is not staying in', [{ played: move('uturn') }], plain, []],
  ['switched into a weakness', [{ own: lando, opposing: zamazenta, played: to('Kingambit') }], plain, ['bad-switch-in@1']],
  ['a safe switch is fine', [{ played: to('Kingambit') }], plain, []],
  ['switched twice in a row',
    [{ own: lando, played: to('Kingambit') }, { own: gambit, bench: [lando], played: to('Landorus-Therian') }],
    plain, ['over-switched@2']],
  ['Tera never used and would have halved the hit', [ko], plain, ['stayed-in@1', 'tera-held@1']],
  ['only the first Tera chance counts', [ko, ko], plain, ['stayed-in@1', 'stayed-in@2', 'tera-held@1']],
  ['Tera used later with teammates left',
    [ko, { own: gambit, bench: [lando], played: move('ironhead', true) }], plain, ['stayed-in@1']],
  ['Tera used only with the last Pokémon',
    [ko, { own: gambit, bench: [], played: move('ironhead', true) }], plain, ['stayed-in@1', 'tera-held@1']],
  ['Tera would not have helped', [{ ...ko, faintedTo: 'shadowball' }], plain, ['stayed-in@1']],
  ['Tera type unknown', [ko], [member(valiant, null)], ['stayed-in@1']],
  ['no Tera on a Pokémon that was only just sent in',
    [{ own: lando, bench: [valiant], played: to('Iron Valiant'), fainted: 'Iron Valiant', faintedTo: 'sludgebomb' }],
    plain, ['bad-switch-in@1']],
  ['Stellar does not change what a Pokémon resists', [ko], [member(valiant, 'Stellar')], ['stayed-in@1']],
  ['knocked out before moving still counts as staying in', [{ played: none }], plain, ['stayed-in@1']],
  ['Revival Blessing does not switch out', [{ played: move('revivalblessing') }], plain, ['stayed-in@1']],
  ['a fixed-damage attack is no type threat',
    [{ own: gambit, bench: [lando], opposing: { ...blissey, shown: ['seismictoss'] } }], plain, []],
  ['Tera cannot soften fixed damage',
    [{ own: gambit, bench: [lando], opposing: blissey, played: none, fainted: 'Kingambit', faintedTo: 'seismictoss' }],
    [member(gambit, 'Flying')], []],
  ['an attack of changing type is passed over for a later provable Tera chance',
    [{ ...ko, faintedTo: 'terablast' }, ko], plain, ['stayed-in@1', 'stayed-in@2', 'tera-held@2']],
  ['Freeze-Dry threatens a Water type',
    [{ own: milotic, opposing: { ...braviary, shown: ['freezedry'] } }], plain, ['stayed-in@1']],
  ['hazards never set', [{ own: lando }, { own: lando }], rocks, ['skipped-hazards@1']],
  ['one turn is no chance to set hazards', [{ own: lando }], rocks, []],
  ['hazards set later', [{ own: lando }, { own: lando }, { own: lando, played: move('stealthrock') }], rocks, []],
  ['hazards were already up', [{ own: lando, opposingHazards: ['spikes'] }, { own: lando, opposingHazards: ['spikes'] }], rocks, []],
  ['hazards never removed', [{ own: lando, ownHazards: ['spikes'] }], defog, ['skipped-removal@1']],
  ['hazards removed later',
    [{ own: lando, ownHazards: ['spikes'] }, { own: lando, ownHazards: ['spikes'], played: move('defog') }], defog, []],
  ['set up in front of something that beats it', [{ played: move('calmmind') }], plain, ['bad-setup@1', 'stayed-in@1']],
  ...['tidyup', 'takeheart', 'stockpile', 'stuffcheeks'].map((id): Case =>
    [`${id} is a setup move`, [{ played: move(id) }], plain, ['bad-setup@1', 'stayed-in@1']]),
  ['Curse is a setup move for a non-Ghost', [{ played: move('curse') }], plain, ['bad-setup@1', 'stayed-in@1']],
  ['Curse is no setup move for a Ghost',
    [{ own: mon('Marshadow', ['Fighting', 'Ghost']), played: move('curse') }], plain, ['stayed-in@1']],
  ['setting up with Tera is allowed', [{ played: move('calmmind', true) }], plain, []],
  ['attacked into an immunity', [{ own: lando, played: move('earthpower'), immune: true }], plain, ['hit-immunity@1']],
];
for (const [name, turns, team, expected] of cases) {
  test(name, () => assert.deepEqual(found(turns, team), expected));
}

test('each habit carries its fix and its Pokémon', () => {
  const first = (turns: Partial<GameTurn>[], team = plain) => findHabitTurns(game(turns, team))[0];
  assert.deepEqual(first([{}]).fix, { kind: 'switch' });
  assert.deepEqual(first([{ own: lando }, { own: lando }], rocks).fix, { kind: 'move', moveIds: ['stealthrock'] });
  const sentIn = first([{ own: lando, opposing: zamazenta, played: to('Kingambit'), fainted: 'Kingambit' }]);
  assert.deepEqual([sentIn.pokemon, sentIn.versus, sentIn.knockedOut, sentIn.fix], ['Kingambit', 'Zamazenta', true, { kind: 'other' }]);
});

const darkrai = mon('Darkrai', ['Dark']);
const immuneFix = (user: Mon, moves: string[], used: string, opposing: Mon) => findHabitTurns(game(
  [{ own: user, opposing, bench: [], played: move(used), immune: true }], [member(user, null, moves)],
)).find(h => h.habit === 'hit-immunity')!.fix;

test('an immune attack is compared with the best attack by type', () => {
  const moves = ['darkpulse', 'psyshock', 'focusblast', 'nastyplot'];
  assert.deepEqual(immuneFix(darkrai, moves, 'psyshock', gambit), { kind: 'move', moveIds: ['focusblast'] });
});

test('equally good attacks are all allowed', () => {
  const moves = ['psyshock', 'focusblast', 'closecombat', 'shadowball'];
  assert.deepEqual(immuneFix(darkrai, moves, 'psyshock', gambit),
    { kind: 'move', moveIds: ['focusblast', 'closecombat'] });
});

test('another attack of the same type is not a fix', () => {
  const rotom = mon('Rotom-Wash', ['Electric', 'Water']);
  assert.deepEqual(immuneFix(lando, ['earthpower', 'earthquake', 'uturn'], 'earthpower', rotom),
    { kind: 'move', moveIds: ['uturn'] });
});

test('without another attack any action will do', () => {
  // Nasty Plot is a status move, Shadow Ball does nothing to a Normal type, Seismic Toss is not judged by type.
  const moves = ['psyshock', 'nastyplot', 'shadowball', 'seismictoss'];
  assert.deepEqual(immuneFix(darkrai, moves, 'psyshock', blissey), { kind: 'other' });
});
