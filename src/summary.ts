import type { Game, HabitId, LuckCount, PricedGame, PricedTurn } from './types.ts';

export interface Example {
  gameId: string; gameNumber: number; opponent: string; turn: number;
  pokemon: string; versus: string;   // the player's Pokémon and the one it faced, as in the habit turn
  played: string;
  suggestion: string | null;   // the fix, when its price is 1 or more and its check is not below zero
}
export interface HabitStats {
  id: HabitId; count: number; games: number; knockedOut: number;
  mostly: { pokemon: string; count: number } | null;   // when it is a third of the turns or more
  perWin: number | null; perLoss: number | null;       // null when there are no such games
  examples: Example[];                                 // up to 3, those with a suggestion first
}
export interface HabitReport {
  habits: HabitStats[];        // in 3 or more games, most games first, then most turns
  games: { total: number; wins: number; losses: number; ties: number };
  luck: Game['luck'];          // added up over all games
  notRebuilt: number;
  smallSample: boolean;        // fewer than 15 games
}

const MIN_GAMES = 3;           // a habit seen in fewer is not listed
const SMALL_SAMPLE = 15;
const EXAMPLES = 3;
const MIN_GAIN = 1;            // points: a smaller one is not worth suggesting

interface Found { game: PricedGame; gameNumber: number; turn: PricedTurn }

/**
 * A turn's price says how much better the fix was, and its check only has to agree that it was not worse. Held Tera
 * turns are picked by the very hit Tera would have softened, so the price against that reply is only the check.
 */
function priceAndCheck({ habit, cost, costExpected }: PricedTurn): { price: number | null; check: number | null } {
  return habit === 'tera-held' ? { price: costExpected, check: cost } : { price: cost, check: costExpected };
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The Pokémon with the most turns, if that is a third of them or more. */
function mostCommon(found: Found[]): HabitStats['mostly'] {
  const counts = new Map<string, number>();
  for (const { turn } of found) counts.set(turn.pokemon, (counts.get(turn.pokemon) ?? 0) + 1);
  // The sort is stable, so of two with the same count the one seen first stays ahead.
  const [pokemon, count] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
  return count * 3 >= found.length ? { pokemon, count } : null;
}

/** The turns with something to suggest, the biggest gain first, then the others, knock-outs first. */
function examplesOf(found: Found[]): Example[] {
  return found
    .map(each => {
      const { price, check } = priceAndCheck(each.turn);
      const suggested = price !== null && price >= MIN_GAIN && check !== null && check >= 0;
      return { ...each, gain: suggested ? price : null };
    })
    .sort((a, b) => Number(b.gain !== null) - Number(a.gain !== null)
      || (b.gain ?? 0) - (a.gain ?? 0)
      || (a.gain === null ? Number(b.turn.knockedOut) - Number(a.turn.knockedOut) : 0)
      || a.gameNumber - b.gameNumber
      || a.turn.turn - b.turn.turn)
    .slice(0, EXAMPLES)
    .map(({ game, gameNumber, turn, gain }) => ({
      gameId: game.id, gameNumber, opponent: game.opponent, turn: turn.turn,
      pokemon: turn.pokemon, versus: turn.versus,
      played: turn.playedLabel, suggestion: gain === null ? null : turn.fixLabel,
    }));
}

function statsOf(id: HabitId, found: Found[], total: HabitReport['games']): HabitStats {
  const perGame = (result: Game['result'], count: number) =>
    count ? found.filter(({ game }) => game.result === result).length / count : null;
  return {
    id,
    count: found.length,
    games: new Set(found.map(({ gameNumber }) => gameNumber)).size,
    knockedOut: found.filter(({ turn }) => turn.knockedOut).length,
    mostly: mostCommon(found),
    perWin: perGame('win', total.wins),
    perLoss: perGame('loss', total.losses),
    examples: examplesOf(found),
  };
}

function addLuck(counts: LuckCount[]): LuckCount {
  return {
    crits: sum(counts.map(each => each.crits)),
    misses: sum(counts.map(each => each.misses)),
    lostTurns: sum(counts.map(each => each.lostTurns)),
  };
}

/** The habits of many games added up. */
export function summarise(games: PricedGame[]): HabitReport {
  const ended = (result: Game['result']) => games.filter(game => game.result === result).length;
  const total = { total: games.length, wins: ended('win'), losses: ended('loss'), ties: ended('tie') };

  const habits = new Map<HabitId, Found[]>();
  games.forEach((game, index) => {
    for (const turn of game.turns) {
      const found = habits.get(turn.habit) ?? [];
      habits.set(turn.habit, found);
      found.push({ game, gameNumber: index + 1, turn });
    }
  });

  return {
    habits: [...habits]
      .map(([id, found]) => statsOf(id, found, total))
      .filter(stats => stats.games >= MIN_GAMES)
      .sort((a, b) => b.games - a.games || b.count - a.count),
    games: total,
    luck: {
      against: addLuck(games.map(game => game.luck.against)),
      inFavour: addLuck(games.map(game => game.luck.inFavour)),
    },
    notRebuilt: sum(games.map(game => game.notRebuilt.length)),
    smallSample: games.length < SMALL_SAMPLE,
  };
}
