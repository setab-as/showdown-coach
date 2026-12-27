import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ReplayData } from '@fulllifegames/replay-core';
import { readGame } from '../src/read-game.ts';
import type { GameTurn, Side } from '../src/types.ts';

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const saved = JSON.parse(fixture('short-game.json')) as ReplayData;
const pasted = fixture('short-game-team.txt');

const p1 = readGame(saved, 'p1', pasted);
const p2 = readGame(saved, 'p2', null);
const turnOf = (turns: GameTurn[], number: number) => turns.find(turn => turn.turn === number)!;

/**
 * A made-up game: preview of the listed species, both leads, then the given lines.
 * `|turn|1` is added before them. A Pokémon's nickname is the name after `p1a: `.
 * A game that would end on a new turn gets one more line, so that the turn counts as played and can be looked at.
 */
function madeUp(mine: string[], theirs: string[], lines: string[], teamText: string | null = null, side: Side = 'p1') {
  const lead = (slot: string, species: string) => `|switch|${slot}a: ${nick(species)}|${species.replace('-*', '')}|100/100`;
  const nick = (species: string) => species.split(',')[0]!.replace('-*', '');
  const log = [
    ...mine.map(species => `|poke|p1|${species}|`),
    ...theirs.map(species => `|poke|p2|${species}|`),
    '|start', lead('p1', mine[0]!), lead('p2', theirs[0]!), '|turn|1', ...lines,
    ...((lines.at(-1) ?? '|turn|1').startsWith('|turn|') ? [`|cant|p2a: ${nick(theirs[0]!)}|recharge`] : []),
  ].join('\n');
  const replay = { id: 'gen9ou-2', format: '[Gen 9] OU', formatid: 'gen9ou', players: ['PlayerOne', 'PlayerTwo'], uploadtime: 1, views: 0, log };
  return readGame(replay, side, teamText);
}
const move = (id: string, tera = false) => ({ kind: 'move', id, tera });
const to = (species: string) => ({ kind: 'switch', id: species, tera: false });
const none = { kind: 'none', id: '', tera: false };

test('every turn is read once', () => {
  assert.deepEqual(p1.turns.map(turn => turn.turn), Array.from({ length: 20 }, (_, i) => i + 1));
});

test("result and opponent come from the player's side", () => {
  assert.deepEqual([p1.id, p1.side, p1.result, p1.opponent], ['gen9ou-1', 'p1', 'loss', 'PlayerTwo']);
  assert.deepEqual([p2.side, p2.result, p2.opponent], ['p2', 'win', 'PlayerOne']);
});

test('a Pokémon knocked out before moving has no action', () => {
  const turn = turnOf(p2.turns, 19);
  assert.deepEqual(turn.played, none);
  assert.equal(turn.fainted, 'Garganacl');
  assert.equal(turn.faintedTo, 'closecombat');
});

test('a pivot is a move, not a switch', () => {
  assert.deepEqual(turnOf(p2.turns, 1).played, move('uturn'));
});

test('a pasted team fills moves and Tera types', () => {
  assert.equal(p1.teamKnown, true);
  assert.equal(p1.team.length, 6);
  assert.ok(p1.team.every(member => member.moves.length === 4 && member.teraType));
  assert.deepEqual(p1.team[1], {
    species: 'Ting-Lu', types: ['Dark', 'Ground'],
    moves: ['stealthrock', 'spikes', 'earthquake', 'ruination'], teraType: 'Water',
  });

  const unknown = readGame(saved, 'p1', null);
  assert.equal(unknown.teamKnown, false);
  assert.ok(unknown.team.every(member => member.teraType === null));
  assert.deepEqual(unknown.team.map(member => [member.species, member.moves]), [
    ['Gholdengo', ['hex']],
    ['Ting-Lu', ['stealthrock', 'spikes']],
    ['Glimmora', ['sludgewave', 'stealthrock']],
    ['Iron Valiant', ['closecombat', 'destinybond']],
    ['Latios', ['psychicnoise', 'dracometeor']],
    ['Scizor', ['closecombat']],
  ]);
});

test('only moves shown before the turn count', () => {
  assert.equal(turnOf(p1.turns, 3).own.species, 'Ting-Lu');
  assert.deepEqual(turnOf(p1.turns, 3).own.shown, []);
  assert.deepEqual(turnOf(p1.turns, 4).own.shown, ['stealthrock']);
  assert.deepEqual(turnOf(p1.turns, 2).opposing.shown, []);          // Garganacl has not moved yet
  assert.deepEqual(turnOf(p1.turns, 3).opposing.shown, ['stealthrock']);
  assert.deepEqual(turnOf(p1.turns, 4).opposing.shown, ['uturn']);   // Ogerpon is back
});

test('replacing a fainted Pokémon is not a choice', () => {
  assert.deepEqual(turnOf(p2.turns, 19).played, none);
  assert.equal(turnOf(p2.turns, 20).own.species, 'Skeledirge');
  assert.deepEqual(turnOf(p2.turns, 20).played, move('hex'));
  assert.deepEqual(turnOf(p1.turns, 8).played, move('hex'));
  assert.deepEqual(turnOf(p1.turns, 9).played, move('closecombat'));
});

test('Tera changes the types', () => {
  assert.equal(turnOf(p2.turns, 9).played.tera, true);
  assert.deepEqual(turnOf(p2.turns, 9).own.types, ['Ground', 'Steel']);
  assert.deepEqual(turnOf(p2.turns, 10).own.types, ['Flying']);
  assert.deepEqual(turnOf(p1.turns, 10).opposing.types, ['Flying']);
});

test('health, hazards and the bench are as the turn started', () => {
  assert.equal(turnOf(p1.turns, 7).own.hp, 7);
  assert.equal(turnOf(p1.turns, 9).own.hp, 82);
  assert.deepEqual(turnOf(p1.turns, 5).ownHazards, ['stealthrock', 'spikes']);
  assert.deepEqual(turnOf(p1.turns, 5).opposingHazards, ['stealthrock', 'spikes', 'toxicspikes']);
  assert.deepEqual(turnOf(p1.turns, 10).opposingHazards, []);        // Rapid Spin on turn 9
  assert.deepEqual(turnOf(p1.turns, 20).bench.map(mon => [mon.species, mon.hp]), [['Glimmora', 12]]);
});

test('only an attack is named as the cause of a knock-out', () => {
  assert.deepEqual([turnOf(p1.turns, 10).fainted, turnOf(p1.turns, 10).faintedTo], ['Iron Valiant', 'earthquake']);
  assert.deepEqual([turnOf(p2.turns, 10).fainted, turnOf(p2.turns, 10).faintedTo], ['Iron Treads', null]);   // Destiny Bond
  assert.deepEqual([turnOf(p1.turns, 14).fainted, turnOf(p1.turns, 14).faintedTo], ['Ting-Lu', null]);       // hazards
  assert.deepEqual([turnOf(p1.turns, 19).fainted, turnOf(p1.turns, 19).faintedTo], ['Scizor', null]);        // Salt Cure
  assert.deepEqual(turnOf(p1.turns, 14).played, to('Ting-Lu'));
});

test('misses and paralysis in a real game', () => {
  assert.deepEqual(p1.luck, {
    against: { crits: 0, misses: 0, lostTurns: 1 },
    inFavour: { crits: 0, misses: 2, lostTurns: 0 },
  });
});

test('an immunity counts only for a Pokémon already out', () => {
  const quake = '|move|p1a: Great Tusk|Earthquake|p2a: Zapdos';
  const immune = (name: string) => `|-immune|p2a: ${name}`;
  const out = madeUp(['Great Tusk'], ['Zapdos'], [quake, immune('Zapdos')]);
  assert.equal(out.turns[0]!.immune, true);
  const switched = madeUp(['Great Tusk'], ['Kingambit', 'Zapdos'], [
    '|switch|p2a: Zapdos|Zapdos|100/100', quake, immune('Zapdos'),
  ]);
  assert.equal(switched.turns[0]!.immune, false);
  const tera = madeUp(['Great Tusk'], ['Kingambit'], [
    '|-terastallize|p2a: Kingambit|Flying', '|move|p1a: Great Tusk|Earthquake|p2a: Kingambit', immune('Kingambit'),
  ]);
  assert.equal(tera.turns[0]!.immune, false);
  const status = madeUp(['Great Tusk'], ['Gholdengo'], [
    '|move|p1a: Great Tusk|Taunt|p2a: Gholdengo', '|-immune|p2a: Gholdengo|[from] ability: Good as Gold',
  ]);
  assert.equal(status.turns[0]!.immune, false);
});

test('luck leaves out moves that always crit', () => {
  const game = madeUp(['Great Tusk'], ['Meowscarada'], [
    '|move|p2a: Meowscarada|Flower Trick|p1a: Great Tusk', '|-crit|p1a: Great Tusk', '|-damage|p1a: Great Tusk|40/100',
    '|turn|2',
    '|move|p2a: Meowscarada|Earthquake|p1a: Great Tusk', '|-crit|p1a: Great Tusk', '|-damage|p1a: Great Tusk|10/100',
    '|move|p1a: Great Tusk|Earthquake|p2a: Meowscarada', '|-crit|p2a: Meowscarada',
  ]);
  assert.equal(game.luck.against.crits, 1);
  assert.equal(game.luck.inFavour.crits, 1);
});

test('turns lost to paralysis count as luck', () => {
  const game = madeUp(['Great Tusk'], ['Zapdos'], [
    '|cant|p1a: Great Tusk|par', '|turn|2', '|cant|p1a: Great Tusk|frz', '|turn|3', '|cant|p1a: Great Tusk|flinch',
    '|cant|p2a: Zapdos|par', '|turn|4', '|cant|p1a: Great Tusk|slp',
  ]);
  assert.equal(game.luck.against.lostTurns, 3);
  assert.equal(game.luck.inFavour.lostTurns, 1);
  assert.deepEqual(game.turns[0]!.played, none);
});

test('a Pokémon keeps one name through Tera and forme changes', () => {
  const game = madeUp(['Ogerpon-Wellspring, F', 'Palafin, M'], ['Urshifu-*, M', 'Zapdos'], [
    '|-terastallize|p1a: Ogerpon-Wellspring|Water',
    '|detailschange|p1a: Ogerpon-Wellspring|Ogerpon-Wellspring-Tera, F, tera:Water',
    '|move|p1a: Ogerpon-Wellspring|Ivy Cudgel|p2a: Urshifu', '|turn|2',
    '|switch|p1a: Palafin|Palafin, M|100/100', '|turn|3',
    '|move|p1a: Palafin|Flip Turn|p2a: Urshifu',
    '|switch|p1a: Ogerpon-Wellspring|Ogerpon-Wellspring-Tera, F, tera:Water|100/100|[from] Flip Turn', '|turn|4',
    '|switch|p1a: Palafin|Palafin-Hero, M|100/100', '|turn|5',
  ]);
  const turns = game.turns;
  assert.deepEqual([turns[1]!.own.species, turns[1]!.own.types], ['Ogerpon-Wellspring', ['Water']]);
  assert.deepEqual(turns[1]!.played, to('Palafin'));
  assert.deepEqual(turns[3]!.bench.map(mon => mon.species), ['Palafin']);
  assert.deepEqual(turns[3]!.played, to('Palafin'));
  assert.equal(turns[4]!.own.species, 'Palafin');
  assert.equal(turns[0]!.opposing.species, 'Urshifu');
});

test('a hidden forme takes the first switch-in name, and a pasted set names its own Pokémon', () => {
  const lines = ['|switch|p2a: Urshifu|Urshifu-Rapid-Strike, M|100/100', '|turn|2'];
  const hidden = madeUp(['Great Tusk'], ['Zapdos', 'Urshifu-*, M'], lines);
  assert.deepEqual(hidden.turns[1]!.opposing.species, 'Urshifu-Rapid-Strike');
  const mine = madeUp(['Urshifu-*, M'], ['Zapdos'], [], 'Urshifu-Rapid-Strike @ Leftovers\n- Surging Strikes\n');
  assert.equal(mine.turns[0]!.own.species, 'Urshifu-Rapid-Strike');
  assert.deepEqual(mine.team, [{
    species: 'Urshifu-Rapid-Strike', types: ['Fighting', 'Water'], moves: ['surgingstrikes'], teraType: 'Fighting',
  }]);
});

test('a drag and the switches after it are not choices', () => {
  const game = madeUp(['Great Tusk', 'Kingambit'], ['Skarmory', 'Zapdos'], [
    '|move|p2a: Skarmory|Whirlwind|p1a: Great Tusk', '|drag|p1a: Kingambit|Kingambit|100/100', '|turn|2',
    '|-enditem|p1a: Kingambit|Eject Pack', '|switch|p1a: Great Tusk|Great Tusk|100/100',
  ]);
  assert.deepEqual(game.turns[0]!.played, none);
  assert.deepEqual(game.turns[0]!.reply, move('whirlwind'));
  assert.deepEqual(game.turns[1]!.played, none);
});

test('a switch forced by an item after the other side moved is not a choice', () => {
  const game = madeUp(['Great Tusk', 'Kingambit'], ['Skarmory'], [
    '|move|p2a: Skarmory|Brave Bird|p1a: Great Tusk', '|-damage|p1a: Great Tusk|60/100',
    '|-enditem|p1a: Great Tusk|Eject Button', '|switch|p1a: Kingambit|Kingambit|100/100',
  ]);
  assert.deepEqual(game.turns[0]!.played, none);
});

test('an Eject item lost to another move does not stop the choice', () => {
  const game = madeUp(['Slowking'], ['Great Tusk'], [
    '|move|p2a: Great Tusk|Knock Off|p1a: Slowking', '|-damage|p1a: Slowking|40/100',
    '|-enditem|p1a: Slowking|Eject Button|[from] move: Knock Off|[of] p2a: Great Tusk',
    '|move|p1a: Slowking|Future Sight|p2a: Great Tusk',
  ]);
  assert.deepEqual(game.turns[0]!.played, move('futuresight'));
});

test('a move the game makes by itself is not the choice', () => {
  const game = madeUp(['Hatterene'], ['Ting-Lu'], [
    '|move|p2a: Ting-Lu|Stealth Rock|p1a: Hatterene',
    '|move|p1a: Hatterene|Stealth Rock|p2a: Ting-Lu|[from] ability: Magic Bounce',
    '|move|p1a: Hatterene|Psychic|p2a: Ting-Lu', '|turn|2',
    '|cant|p1a: Hatterene|slp',
    '|move|p1a: Hatterene|Sleep Talk|p1a: Hatterene',
    '|move|p1a: Hatterene|Psyshock|p2a: Ting-Lu|[from] move: Sleep Talk',
    '|move|p2a: Ting-Lu|Outrage|p1a: Hatterene|[from] lockedmove', '|turn|3',
  ]);
  assert.deepEqual(game.turns[0]!.played, move('psychic'));
  assert.deepEqual(game.turns[1]!.played, move('sleeptalk'));
  assert.deepEqual(game.turns[1]!.reply, move('outrage'));
  assert.deepEqual(game.turns[2]!.own.shown, ['psychic', 'sleeptalk', 'psyshock']);
  assert.deepEqual(game.turns[2]!.opposing.shown, ['stealthrock', 'outrage']);
});

test('a move stopped by an ability is still the choice', () => {
  const game = madeUp(['Kingambit'], ['Farigiraf'], [
    '|move|p1a: Kingambit|Sucker Punch||[still]',
    '|cant|p2a: Farigiraf|ability: Armor Tail|Sucker Punch|[of] p1a: Kingambit',
    '|move|p2a: Farigiraf|Psychic|p1a: Kingambit',
  ]);
  assert.deepEqual(game.turns[0]!.played, move('suckerpunch'));
  assert.deepEqual(game.turns[0]!.reply, move('psychic'));
});

test('a knock-out by anything but a direct hit names no attack', () => {
  const cause = (...lines: string[]) => {
    const turn = madeUp(['Great Tusk', 'Kingambit'], ['Zapdos'], [...lines, '|faint|p1a: Great Tusk']).turns[0]!;
    assert.equal(turn.fainted, 'Great Tusk');
    return turn.faintedTo;
  };
  const hit = '|move|p2a: Zapdos|Hurricane|p1a: Great Tusk';
  const down = (from = '') => `|-damage|p1a: Great Tusk|0 fnt${from}`;
  assert.equal(cause(hit, down()), 'hurricane');
  assert.equal(cause(hit, '|-damage|p1a: Great Tusk|5/100', '|', down('|[from] psn')), null);
  assert.equal(cause('|move|p1a: Great Tusk|Head Smash|p2a: Zapdos', down('|[from] Recoil')), null);
  assert.equal(cause(hit, '|-end|p1a: Great Tusk|move: Future Sight', down()), null);
  assert.equal(cause('|move|p1a: Great Tusk|Explosion|p2a: Zapdos'), null);
  assert.equal(cause('|-activate|p1a: Great Tusk|confusion', down('|[from] confusion')), null);
});

test('typing changes last until the Pokémon leaves', () => {
  const game = madeUp(['Meowscarada', 'Kingambit'], ['Zapdos'], [
    '|-start|p1a: Meowscarada|typechange|Dark|[from] ability: Protean',
    '|move|p1a: Meowscarada|Knock Off|p2a: Zapdos', '|turn|2',
    '|switch|p1a: Kingambit|Kingambit|100/100', '|turn|3',
  ]);
  assert.deepEqual(game.turns[1]!.own.types, ['Dark']);
  assert.deepEqual(game.turns[2]!.bench[0]!.types, ['Grass', 'Dark']);
});

test('Transform copies the types from before Tera', () => {
  const game = madeUp(['Ditto'], ['Kingambit'], [
    '|-terastallize|p2a: Kingambit|Flying', '|-transform|p1a: Ditto|p2a: Kingambit|[from] ability: Imposter', '|turn|2',
  ]);
  assert.deepEqual(game.turns[1]!.own.types, ['Dark', 'Steel']);
  assert.deepEqual(game.turns[1]!.opposing.types, ['Flying']);
});

test('a Pokémon that comes in is standing, even if another fainted in its name', () => {
  const game = madeUp(['Great Tusk', 'Kingambit', 'Zoroark-Hisui'], ['Zapdos'], [
    '|switch|p1a: Kingambit|Kingambit|100/100', '|-damage|p1a: Kingambit|0 fnt|[from] psn', '|faint|p1a: Kingambit',
    '|switch|p1a: Great Tusk|Great Tusk|100/100', '|turn|2',
    '|switch|p1a: Kingambit|Kingambit|100/100', '|turn|3',
    '|switch|p1a: Great Tusk|Great Tusk|100/100', '|turn|4',
  ]);
  assert.deepEqual(game.turns[3]!.bench.map(mon => mon.species), ['Kingambit', 'Zoroark-Hisui']);
});

test('a revived Pokémon has lost its Tera', () => {
  const game = madeUp(['Great Tusk', 'Pawmot'], ['Zapdos'], [
    '|-terastallize|p1a: Great Tusk|Water', '|-damage|p1a: Great Tusk|0 fnt', '|faint|p1a: Great Tusk',
    '|switch|p1a: Pawmot|Pawmot|100/100', '|turn|2',
    '|move|p1a: Pawmot|Revival Blessing|p1a: Pawmot', '|-heal|p1: Great Tusk|50/100|[from] move: Revival Blessing',
    '|turn|3', '|switch|p1a: Great Tusk|Great Tusk|50/100', '|turn|4',
  ]);
  assert.deepEqual(game.turns[2]!.bench[0]!.types, ['Ground', 'Fighting']);
  assert.deepEqual(game.turns[3]!.own.types, ['Ground', 'Fighting']);
});

test('an Illusion is read as the log shows it', () => {
  const game = madeUp(['Great Tusk'], ['Zapdos', 'Kingambit', 'Zoroark-Hisui'], [
    '|switch|p2a: Kingambit|Kingambit|100/100', '|turn|2',
    '|move|p2a: Kingambit|Hyper Voice|p1a: Great Tusk', '|turn|3',
    '|move|p1a: Great Tusk|Headlong Rush|p2a: Kingambit', '|-damage|p2a: Kingambit|30/100',
    '|replace|p2a: Zoroark|Zoroark-Hisui', '|-end|p2a: Zoroark|Illusion', '|turn|4',
  ]);
  assert.equal(game.turns[2]!.opposing.species, 'Kingambit');
  const after = game.turns[3]!.opposing;
  assert.deepEqual([after.species, after.hp, after.shown], ['Zoroark-Hisui', 30, ['hypervoice']]);
});

test('a hit that breaks an Illusion and knocks out still names the attack', () => {
  const game = madeUp(['Great Tusk', 'Kingambit', 'Zoroark-Hisui'], ['Zapdos'], [
    '|switch|p1a: Kingambit|Kingambit|100/100', '|turn|2',
    '|move|p2a: Zapdos|Hurricane|p1a: Kingambit', '|-damage|p1a: Kingambit|0 fnt',
    '|replace|p1a: Zoroark|Zoroark-Hisui', '|-end|p1a: Zoroark|Illusion', '|faint|p1a: Zoroark',
  ]);
  assert.deepEqual([game.turns[1]!.fainted, game.turns[1]!.faintedTo], ['Zoroark-Hisui', 'hurricane']);
});

test('Court Change moves the hazards and Revival Blessing brings a Pokémon back', () => {
  const game = madeUp(['Cinderace', 'Pawmot'], ['Zapdos'], [
    '|-sidestart|p1: PlayerOne|Spikes', '|turn|2',
    '|move|p1a: Cinderace|Court Change|p1a: Cinderace', '|-swapsideconditions', '|turn|3',
    '|switch|p1a: Pawmot|Pawmot|100/100', '|-damage|p1a: Pawmot|0 fnt', '|faint|p1a: Pawmot',
    '|switch|p1a: Cinderace|Cinderace|100/100', '|turn|4',
    '|move|p1a: Cinderace|Revival Blessing|p1a: Cinderace', '|-heal|p1: Pawmot|50/100|[from] move: Revival Blessing',
    '|turn|5',
  ]);
  const [, spikes, swapped, down, revived] = game.turns;
  assert.deepEqual([spikes!.ownHazards, spikes!.opposingHazards], [['spikes'], []]);
  assert.deepEqual([swapped!.ownHazards, swapped!.opposingHazards], [[], ['spikes']]);
  assert.deepEqual(down!.bench, []);
  assert.deepEqual(revived!.bench.map(mon => [mon.species, mon.hp]), [['Pawmot', 50]]);
});

test('a turn nobody played is left out', () => {
  const played = '|move|p1a: Great Tusk|Earthquake|p2a: Zapdos';
  for (const ending of [['|-message|PlayerTwo forfeited.'], ['|-message|PlayerTwo lost due to inactivity.'], []]) {
    const game = madeUp(['Great Tusk'], ['Zapdos'], [played, '|', '|turn|2', '|', ...ending, '|win|PlayerOne']);
    assert.deepEqual(game.turns.map(turn => turn.turn), [1], ending[0]);
    assert.equal(game.result, 'win');
  }
});

test('a last turn that was played is kept, also when neither side could move', () => {
  const lastTurn = (...lines: string[]) =>
    madeUp(['Great Tusk', 'Kingambit'], ['Zapdos'], ['|turn|2', ...lines, '|win|PlayerOne']).turns.length;
  assert.equal(lastTurn('|move|p1a: Great Tusk|Earthquake|p2a: Zapdos'), 2);
  assert.equal(lastTurn('|switch|p1a: Kingambit|Kingambit|100/100'), 2);
  assert.equal(lastTurn('|drag|p1a: Kingambit|Kingambit|100/100'), 2);
  assert.equal(lastTurn('|cant|p1a: Great Tusk|par', '|cant|p2a: Zapdos|flinch'), 2);
  // Hurting itself in confusion writes neither a move nor a cant line.
  assert.equal(lastTurn('|-activate|p1a: Great Tusk|confusion', '|-damage|p1a: Great Tusk|80/100|[from] confusion'), 2);
});
