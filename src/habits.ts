import { Dex } from '@pkmn/dex';
import type { Fix, Game, GameTurn, HabitId, HabitTurn, Mon } from './types.ts';

const dex = Dex.forGen(9);

const HAZARD_MOVES = ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'ceaselessedge', 'stoneaxe'];
const REMOVAL_MOVES = ['rapidspin', 'mortalspin', 'defog', 'tidyup', 'courtchange'];
const SAFE_HP = 25;
// Attacks the type chart does not decide: fixed or returned damage, one-hit knock-outs.
const FIXED_DAMAGE_MOVES = ['seismictoss', 'nightshade', 'ruination', 'superfang', 'counter', 'mirrorcoat',
  'metalburst', 'comeuppance', 'endeavor', 'finalgambit', 'fissure', 'guillotine', 'horndrill', 'sheercold'];
// Attacks whose real type depends on the user or the field, so the dex type proves nothing.
const CHANGING_TYPE_MOVES = ['terablast', 'terastarstorm', 'weatherball', 'terrainpulse', 'ivycudgel',
  'ragingbull', 'revelationdance', 'judgment'];
// Setup moves the dex lists no `boosts` for, because their code applies them.
// Curse only counts for a user that is not Ghost type.
const UNLISTED_BOOSTING_MOVES = ['bellydrum', 'curse', 'tidyup', 'takeheart', 'stockpile', 'stuffcheeks'];

/** Damage multiplier of an attacking type against a Pokémon of these types. */
function effectiveness(type: string, types: string[]): number {
  return dex.getImmunity(type, types) ? 2 ** dex.getEffectiveness(type, types) : 0;
}

/** Damage multiplier of an attack, or null when the type chart cannot tell. */
function attackEffectiveness(moveId: string, types: string[]): number | null {
  const move = dex.moves.get(moveId);
  if (move.category === 'Status') return null;
  if (FIXED_DAMAGE_MOVES.includes(move.id) || CHANGING_TYPE_MOVES.includes(move.id)) return null;
  const multiplier = effectiveness(move.type, types);
  // Freeze-Dry hits Water for 2 where Ice would hit for 0.5.
  return move.id === 'freezedry' && types.includes('Water') ? multiplier * 4 : multiplier;
}

/** Judged only by what the player could see: its types and the attacks it has shown. */
function beats(opposing: Mon, target: Mon): boolean {
  return opposing.types.some(type => effectiveness(type, target.types) > 1)
    || opposing.shown.some(id => (attackEffectiveness(id, target.types) ?? 0) > 1);
}

function switchesOut(moveId: string): boolean {
  // Revival Blessing is flagged selfSwitch in the dex, but the user stays in.
  return moveId !== 'revivalblessing' && Boolean(dex.moves.get(moveId).selfSwitch);
}

export function isBoostingMove(moveId: string, user: Mon): boolean {
  if (moveId === 'curse' && user.types.includes('Ghost')) return false;
  if (UNLISTED_BOOSTING_MOVES.includes(moveId)) return true;
  const move = dex.moves.get(moveId);
  return move.category === 'Status'
    && ['self', 'allies', 'adjacentAllyOrSelf'].includes(move.target)
    && Object.values(move.boosts ?? {}).some(stages => stages > 0);
}

function habitTurn(habit: HabitId, turn: GameTurn, pokemon: string, fix: Fix): HabitTurn {
  return {
    habit,
    turn: turn.turn,
    pokemon,
    versus: turn.opposing.species,
    knockedOut: turn.fainted === pokemon,
    fix,
  };
}

/**
 * What to try instead of an attack that did nothing: the known attack of another type that the type chart favours
 * most, or any other action when there is none.
 */
function immunityFix(game: Game, { own, opposing }: GameTurn, usedId: string): Fix {
  const usedType = dex.moves.get(usedId).type;
  const attacks = (game.team.find(member => member.species === own.species)?.moves ?? [])
    .filter(id => dex.moves.get(id).type !== usedType)
    .map(id => ({ id, multiplier: attackEffectiveness(id, opposing.types) ?? 0 }))
    .filter(({ multiplier }) => multiplier > 0);
  const best = Math.max(...attacks.map(({ multiplier }) => multiplier));
  const moveIds = attacks.filter(({ multiplier }) => multiplier === best).map(({ id }) => id);
  return moveIds.length ? { kind: 'move', moveIds } : { kind: 'other' };
}

/** The habits that can happen on any turn, any number of times. */
function turnHabits(game: Game, turn: GameTurn, previous: GameTurn | undefined): HabitTurn[] {
  const { own, opposing, bench, played } = turn;
  const found: HabitTurn[] = [];
  const threatened = beats(opposing, own);
  const move = played.kind === 'move' ? played.id : null;

  const stayed = played.kind !== 'switch' && !played.tera && !(move && switchesOut(move));
  if (stayed && threatened && bench.some(mon => mon.hp >= SAFE_HP && !beats(opposing, mon))) {
    found.push(habitTurn('stayed-in', turn, own.species, { kind: 'switch' }));
  }

  if (played.kind === 'switch') {
    const sentIn = bench.find(mon => mon.species === played.id);
    if (sentIn && beats(opposing, sentIn)) {
      found.push(habitTurn('bad-switch-in', turn, played.id, { kind: 'other' }));
    }
    if (previous?.played.kind === 'switch') {
      found.push(habitTurn('over-switched', turn, played.id, { kind: 'stay' }));
    }
  }

  if (move && !played.tera && threatened && isBoostingMove(move, own)) {
    found.push(habitTurn('bad-setup', turn, own.species, { kind: 'not-setup' }));
  }
  if (move && turn.immune) {
    found.push(habitTurn('hit-immunity', turn, own.species, immunityFix(game, turn, move)));
  }
  return found;
}

/** The first knock-out that Tera could have softened, if Tera was still being held. */
function heldTera(game: Game): HabitTurn | null {
  const used = game.turns.findIndex(turn => turn.played.tera);
  // Using it only once the bench is empty still counts as holding it too long.
  if (used >= 0 && game.turns[used].bench.length > 0) return null;
  const chances = used >= 0 ? game.turns.slice(0, used) : game.turns;

  for (const turn of chances) {
    const { own, played, fainted, faintedTo } = turn;
    // A Pokémon that was only just switched in had no chance to use Tera.
    if (!faintedTo || fainted !== own.species || played.kind === 'switch') continue;
    const teraType = game.team.find(member => member.species === own.species)?.teraType;
    // Stellar leaves the Pokémon's defensive types as they were.
    if (!teraType || teraType === 'Stellar') continue;
    const before = attackEffectiveness(faintedTo, own.types);
    const after = attackEffectiveness(faintedTo, [teraType]);
    if (before !== null && after !== null && before > 0 && after <= before / 2) {
      return habitTurn('tera-held', turn, own.species, { kind: 'tera' });
    }
  }
  return null;
}

/** A team Pokémon's moves out of `moveIds`. */
function knownMoves(game: Game, species: string, moveIds: string[]): string[] {
  const member = game.team.find(candidate => candidate.species === species);
  return member ? member.moves.filter(id => moveIds.includes(id)) : [];
}

function everPlayed(game: Game, moveIds: string[]): boolean {
  return game.turns.some(({ played }) => played.kind === 'move' && moveIds.includes(played.id));
}

function skippedHazards(game: Game): HabitTurn | null {
  if (everPlayed(game, HAZARD_MOVES)) return null;
  const chances = game.turns.filter(turn =>
    turn.opposingHazards.length === 0 && knownMoves(game, turn.own.species, HAZARD_MOVES).length > 0);
  // The same Pokémon has to have been out twice; report the first of those turns.
  const first = chances.find(turn =>
    chances.filter(other => other.own.species === turn.own.species).length >= 2);
  if (!first) return null;
  const moveIds = knownMoves(game, first.own.species, HAZARD_MOVES);
  return habitTurn('skipped-hazards', first, first.own.species, { kind: 'move', moveIds });
}

function skippedRemoval(game: Game): HabitTurn | null {
  if (everPlayed(game, REMOVAL_MOVES)) return null;
  const first = game.turns.find(turn =>
    turn.ownHazards.length > 0 && knownMoves(game, turn.own.species, REMOVAL_MOVES).length > 0);
  if (!first) return null;
  const moveIds = knownMoves(game, first.own.species, REMOVAL_MOVES);
  return habitTurn('skipped-removal', first, first.own.species, { kind: 'move', moveIds });
}

/** Every turn of the game that shows one of the habits, in turn order. */
export function findHabitTurns(game: Game): HabitTurn[] {
  const found = game.turns.flatMap((turn, i) => turnHabits(game, turn, game.turns[i - 1]));
  for (const once of [heldTera(game), skippedHazards(game), skippedRemoval(game)]) {
    if (once) found.push(once);
  }
  return found.sort((a, b) => a.turn - b.turn);
}
