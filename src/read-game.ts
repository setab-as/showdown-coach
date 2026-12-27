import { parsePastedTeam, parseReplayLog, toId, type ReplayData, type TurnSnapshot } from '@fulllifegames/replay-core';
import { Dex } from '@pkmn/dex';
import { isShownAs } from './teams.ts';
import type { Game, GameTurn, LuckCount, Mon, PlayedAction, Side, TeamMember } from './types.ts';

const dex = Dex.forGen(9);
const HAZARDS = ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'];
const LOST_TURN_REASONS = ['par', 'frz', 'flinch'];
const FORCED_SWITCH_ITEMS = ['ejectbutton', 'ejectpack'];

/** One Pokémon as the log has shown it up to the line being read. */
interface Pokemon {
  preview: string;                 // as team preview shows it, such as `Urshifu-*`
  name: string;                    // the one species name it goes by all game
  forme: string;                   // current forme
  hp: number;
  shown: string[];
  fainted: boolean;
  tera: string | null;
  changedTypes: string[] | null;   // Protean, Soak, Transform and the like, until it leaves
  addedTypes: string[];
  transformed: boolean;
  killedBy: string | null;         // the attack whose direct hit took its last HP
}

interface Team {
  all: Pokemon[];
  byNickname: Map<string, Pokemon>;
}

type PastedSet = ReturnType<typeof parsePastedTeam>[number];

const newPokemon = (preview: string, name: string): Pokemon => ({
  preview, name, forme: name, hp: 100, shown: [], fainted: false, tera: null,
  changedTypes: null, addedTypes: [], transformed: false, killedBy: null,
});

/** `p1a: Nickname` or `p1: Nickname` as its side and nickname. */
function ident(text: string): [Side, string] {
  return [text.slice(0, 2) as Side, text.slice(text.indexOf(': ') + 2)];
}

const speciesOf = (details: string) => details.split(',')[0]!;
const withoutStar = (name: string) => name.replace(/-\*$/, '');
const baseOf = (name: string) => dex.species.get(withoutStar(name)).baseSpecies;

/** A condition such as `40/100 tox` or `0 fnt` as a percentage. */
function hpOf(condition: string): number {
  const [current, max] = condition.split(' ')[0]!.split('/').map(Number);
  return current ? Math.max(1, Math.round(current * 100 / (max || 100))) : 0;
}

/** Team preview and every nickname in the log, so that each Pokémon has its one name from turn 1. */
function readTeam(lines: string[][], side: Side, sets: PastedSet[]): Team {
  const all = lines
    .filter(line => line[1] === 'poke' && line[2] === side)
    .map(line => newPokemon(speciesOf(line[3]!), withoutStar(speciesOf(line[3]!))));

  const unused = [...sets];
  const named = new Set<Pokemon>();
  // Exact names first, so that a hidden form does not take the set an exact name needs.
  for (const pokemon of [...all].sort((a, b) => Number(a.preview.endsWith('-*')) - Number(b.preview.endsWith('-*')))) {
    const index = unused.findIndex(set => isShownAs(set.species, pokemon.preview));
    if (index < 0) continue;
    pokemon.name = pokemon.forme = unused.splice(index, 1)[0]!.species;
    named.add(pokemon);
  }

  const byNickname = new Map<string, Pokemon>();
  const bound = new Set<Pokemon>();
  for (const [, type, who, details] of lines) {
    if (type !== 'switch' && type !== 'drag' && type !== 'replace') continue;
    const [owner, nickname] = ident(who!);
    if (owner !== side || byNickname.has(nickname)) continue;
    const species = speciesOf(details!);
    const free = all.filter(pokemon => !bound.has(pokemon));
    let pokemon = free.find(candidate => isShownAs(species, candidate.preview))
      ?? free.find(candidate => baseOf(candidate.preview) === baseOf(species));
    if (!pokemon) all.push(pokemon = newPokemon(species, species));
    if (pokemon.preview.endsWith('-*') && !named.has(pokemon)) pokemon.name = pokemon.forme = species;
    bound.add(pokemon);
    byNickname.set(nickname, pokemon);
  }
  return { all, byNickname };
}

function typesBeforeTera(pokemon: Pokemon): string[] {
  return [...(pokemon.changedTypes ?? dex.species.get(pokemon.forme).types), ...pokemon.addedTypes];
}

function typesOf(pokemon: Pokemon): string[] {
  // Stellar leaves the Pokémon's defensive types as they were.
  if (pokemon.tera && pokemon.tera !== 'Stellar') return [pokemon.tera];
  return typesBeforeTera(pokemon);
}

const asMon = (pokemon: Pokemon): Mon =>
  ({ species: pokemon.name, types: typesOf(pokemon), hp: pokemon.hp, shown: [...pokemon.shown] });

const noAction = (): PlayedAction => ({ kind: 'none', id: '', tera: false });

function hazardsOn(snapshot: TurnSnapshot, side: Side): string[] {
  return HAZARDS.filter(id => id in snapshot[side].sideConditions);
}

function resultFor(lines: string[][], player: string): Game['result'] {
  const winner = lines.find(line => line[1] === 'win')?.[2];
  return winner === undefined ? 'tie' : toId(winner) === toId(player) ? 'win' : 'loss';
}

function teamMembers(mine: Team, sets: PastedSet[] | null): TeamMember[] {
  if (!sets) {
    return mine.all.map(({ name, shown }) =>
      ({ species: name, types: [...dex.species.get(name).types], moves: [...shown], teraType: null }));
  }
  return sets.map(set => {
    const types = [...dex.species.get(set.species).types];
    // A set with no Tera type line has its first type, as on Showdown.
    return { species: set.species, types, moves: set.moves.map(toId), teraType: set.teraType || types[0]! };
  });
}

/** The plain facts of a game, turn by turn, from the side of `side`. */
export function readGame(replay: ReplayData, side: Side, teamText: string | null): Game {
  const lines = replay.log.split(/\r?\n/).map(line => line.split('|'));
  const snapshots = parseReplayLog(replay.log);
  const sets = teamText === null ? null : parsePastedTeam(teamText)
    .map(set => ({ ...set, species: dex.species.get(set.species).name }));
  const other: Side = side === 'p1' ? 'p2' : 'p1';
  const teams = {
    [side]: readTeam(lines, side, sets ?? []),
    [other]: readTeam(lines, other, []),
  } as Record<Side, Team>;

  const turns: GameTurn[] = [];
  const luck: Record<'against' | 'inFavour', LuckCount> = {
    against: { crits: 0, misses: 0, lostTurns: 0 },
    inFavour: { crits: 0, misses: 0, lostTurns: 0 },
  };
  const luckOf = (sufferer: Side) => sufferer === side ? luck.against : luck.inFavour;

  const active = {} as Record<Side, Pokemon>;
  // What the active Pokémon was when it came in, to undo what an Illusion did to the one it posed as.
  const atEntry = {} as Record<Side, { hp: number; shown: string[]; tera: string | null }>;
  const find = (who: string) => {
    const [owner, nickname] = ident(who);
    return { owner, pokemon: teams[owner].byNickname.get(nickname)! };
  };

  // State of the turn being read.
  let turn: GameTurn | undefined;
  let actions = {} as Record<Side, PlayedAction>;
  // Set once a later line can no longer be what the side chose.
  let noMove = {} as Partial<Record<Side, boolean>>;
  let noSwitch = {} as Partial<Record<Side, boolean>>;
  let anyMove = false;                               // chosen switches all come before the first move
  let attack: { by: Side; id: string; chosen: boolean } | null = null;
  let outAtStart: Pokemon | undefined;
  let played = false;                                // a line that only a turn being played has

  for (const parts of lines) {
    const [, type, who = '', detail = ''] = parts;
    const from = parts.find(part => part.startsWith('[from]'));

    switch (type) {
      case 'turn': {
        const number = Number(who);
        const snapshot = snapshots.find(candidate => candidate.turn === number)!;
        turn = {
          turn: number,
          own: asMon(active[side]),
          opposing: asMon(active[other]),
          bench: teams[side].all.filter(pokemon => pokemon !== active[side] && !pokemon.fainted).map(asMon),
          ownHazards: hazardsOn(snapshot, side),
          opposingHazards: hazardsOn(snapshot, other),
          played: noAction(), reply: noAction(), fainted: null, faintedTo: null, immune: false,
        };
        turns.push(turn);
        actions = { [side]: turn.played, [other]: turn.reply } as Record<Side, PlayedAction>;
        noMove = {};
        noSwitch = {};
        anyMove = false;
        attack = null;
        outAtStart = active[other];
        played = false;
        break;
      }
      case 'switch':
      case 'drag': {
        played = true;
        const { owner, pokemon } = find(who);
        const leaving = active[owner];
        if (leaving) Object.assign(leaving, { changedTypes: null, addedTypes: [], transformed: false });
        active[owner] = pokemon;
        pokemon.forme = speciesOf(detail);
        pokemon.hp = hpOf(parts[4]!);
        // The line says how it stands now. What was recorded can be an Illusion's doing, or from before a revival.
        pokemon.fainted = false;
        pokemon.tera = detail.match(/, tera:(\w+)/)?.[1] ?? null;
        atEntry[owner] = { hp: pokemon.hp, shown: [...pokemon.shown], tera: pokemon.tera };
        if (type === 'switch' && turn && !noSwitch[owner] && !anyMove) {
          Object.assign(actions[owner], { kind: 'switch', id: pokemon.name });
        }
        noMove[owner] = noSwitch[owner] = true;
        attack = null;
        break;
      }
      case 'replace': {   // an Illusion broke
        const { owner, pokemon } = find(who);
        const posedAs = active[owner];
        pokemon.forme = speciesOf(detail);
        pokemon.hp = posedAs.hp;
        pokemon.tera = posedAs.tera;
        pokemon.shown = [...new Set([...pokemon.shown, ...posedAs.shown.slice(atEntry[owner].shown.length)])];
        // The hit that broke the Illusion was on the Pokémon now revealed.
        pokemon.killedBy = posedAs.killedBy;
        Object.assign(posedAs, atEntry[owner], { killedBy: null });
        active[owner] = pokemon;
        break;
      }
      case 'detailschange':
      case '-formechange':
        find(who).pokemon.forme = speciesOf(detail);
        break;
      case 'move': {
        played = true;
        const { owner, pokemon } = find(who);
        const id = toId(detail);
        // Called by another move, an ability or an item. A locked move is still the Pokémon's own.
        const called = from !== undefined && !from.includes('lockedmove');
        const own = !called || from.includes('Sleep Talk');
        if (own && !pokemon.transformed && id !== 'struggle' && !pokemon.shown.includes(id)) pokemon.shown.push(id);
        attack = { by: owner, id, chosen: !called && !noMove[owner] };
        if (called) break;
        if (turn && !noMove[owner]) Object.assign(actions[owner], { kind: 'move', id });
        noMove[owner] = noSwitch[owner] = true;
        anyMove = true;
        break;
      }
      case 'cant': {
        played = true;
        // An ability that blocks a move is named first, with the Pokémon it stopped under [of].
        const stopped = parts.find(part => part.startsWith('[of] '))?.slice(5) ?? who;
        const [owner] = ident(stopped);
        noSwitch[owner] = true;
        // A sleeping Pokémon can still go on to use Sleep Talk or Snore.
        if (detail !== 'slp') noMove[owner] = true;
        attack = null;
        if (LOST_TURN_REASONS.includes(detail)) luckOf(owner).lostTurns++;
        break;
      }
      case '-activate':
        // Hurting itself in confusion writes no move or cant line.
        if (detail === 'confusion') played = true;
        break;
      case '-enditem':
        // With a [from], another move took the item, so it forces nothing.
        if (!from && FORCED_SWITCH_ITEMS.includes(toId(detail))) {
          const { owner } = find(who);
          noMove[owner] = noSwitch[owner] = true;
        }
        break;
      case '-terastallize': {
        const { owner, pokemon } = find(who);
        pokemon.tera = detail;
        if (turn) actions[owner].tera = true;
        break;
      }
      case '-damage':
      case '-heal':
      case '-sethp': {
        const { owner, pokemon } = find(who);
        pokemon.hp = hpOf(detail);
        if (pokemon.hp > 0) pokemon.fainted = false;   // Revival Blessing
        const directHit = type === '-damage' && pokemon.hp === 0 && !from && attack && attack.by !== owner;
        pokemon.killedBy = directHit ? attack!.id : null;
        break;
      }
      case 'faint': {
        const { owner, pokemon } = find(who);
        pokemon.hp = 0;
        pokemon.fainted = true;
        pokemon.tera = null;   // fainting ends Tera, so a revived Pokémon is without it
        noMove[owner] = noSwitch[owner] = true;
        if (turn && owner === side && turn.fainted === null) {
          turn.fainted = pokemon.name;
          turn.faintedTo = pokemon.killedBy;
        }
        break;
      }
      case '-start': {
        const { pokemon } = find(who);
        if (detail === 'typeadd') pokemon.addedTypes = [parts[4]!];
        if (detail === 'typechange') {
          const copied = parts.find(part => part.startsWith('[of] '));
          pokemon.changedTypes = copied ? typesOf(find(copied.slice(5)).pokemon) : parts[4]!.split('/');
        }
        break;
      }
      case '-transform': {
        const { pokemon } = find(who);
        pokemon.changedTypes = typesBeforeTera(find(detail).pokemon);
        pokemon.transformed = true;
        break;
      }
      case '-immune': {
        const { pokemon } = find(who);
        if (turn && attack?.chosen && attack.by === side && pokemon === outAtStart && !turn.reply.tera
          && dex.moves.get(attack.id).category !== 'Status') turn.immune = true;
        break;
      }
      case '-crit':
        if (!(attack && dex.moves.get(attack.id).willCrit)) luckOf(ident(who)[0]).crits++;
        break;
      case '-miss':
        luckOf(ident(who)[0]).misses++;
        break;
      // Damage after these comes from no attack made just now.
      case '-end':
        if (/Future Sight|Doom Desire/.test(detail)) attack = null;
        break;
      case '':
      case 'upkeep':
        attack = null;
        break;
    }
  }
  // A forfeit or a timeout ends the game at the start of a turn, which then has nothing to judge.
  if (!played) turns.pop();

  return {
    id: replay.id,
    opponent: replay.players[side === 'p1' ? 1 : 0]!,
    side,
    result: resultFor(lines, replay.players[side === 'p1' ? 0 : 1]!),
    teamKnown: sets !== null,
    team: teamMembers(teams[side], sets),
    turns,
    luck,
  };
}
