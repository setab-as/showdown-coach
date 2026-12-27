import type { Game, HabitId, LuckCount, PricedGame, PricedTurn } from './types.ts';

export interface Example {
  gameId: string; gameNumber: number; opponent: string; turn: number; cost: number; played: string; fix: string;
}
export interface HabitStats {
  id: HabitId; count: number; games: number; knockedOut: number;
  mostly: { pokemon: string; count: number } | null;   // when it is a third of the turns or more
  averageCost: number | null; margin: number | null;   // margin is two standard errors
  totalCost: number;                                   // sum of the prices
  perWin: number | null; perLoss: number | null;       // null when there are no such games
  examples: Example[];                                 // the 3 most costly, only those above zero
}
export interface HabitReport {
  ranked: HabitStats[];        // in 3 or more games with a clear cost, most total points first
  unclear: HabitStats[];       // in 3 or more games without one, most frequent first
  games: { total: number; wins: number; losses: number; ties: number };
  luck: Game['luck'];          // added up over all games
  notRebuilt: number;
  smallSample: boolean;        // fewer than 15 games
}

const MIN_GAMES = 3;           // a habit seen in fewer is not listed
const MIN_PRICES = 3;          // fewer cannot make a cost clear
const SMALL_SAMPLE = 15;
const EXAMPLES = 3;

interface Found { game: PricedGame; gameNumber: number; turn: PricedTurn }

/**
 * A turn's price is what is shown and added up, and its check only has to agree that the fix was better. Held Tera
 * turns are picked by the very hit Tera would have softened, so the price against that reply is only the check.
 */
function priceAndCheck({ habit, cost, costExpected }: PricedTurn): { price: number | null; check: number | null } {
  return habit === 'tera-held' ? { price: costExpected, check: cost } : { price: cost, check: costExpected };
}

const isNumber = (value: number | null): value is number => value !== null;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Two standard errors of the average, or null with fewer than two values. */
function marginOf(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = sum(values) / values.length;
  const variance = sum(values.map(value => (value - mean) ** 2)) / (values.length - 1);
  return 2 * Math.sqrt(variance / values.length);
}

/** The Pokémon with the most turns, if that is a third of them or more. */
function mostCommon(found: Found[]): HabitStats['mostly'] {
  const counts = new Map<string, number>();
  for (const { turn } of found) counts.set(turn.pokemon, (counts.get(turn.pokemon) ?? 0) + 1);
  // The sort is stable, so of two with the same count the one seen first stays ahead.
  const [pokemon, count] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
  return count * 3 >= found.length ? { pokemon, count } : null;
}

function examplesOf(found: Found[]): Example[] {
  return found
    .flatMap(({ game, gameNumber, turn }) => {
      const { price } = priceAndCheck(turn);
      return price !== null && price > 0 ? [{
        gameId: game.id, gameNumber, opponent: game.opponent, turn: turn.turn, cost: price,
        played: turn.playedLabel, fix: turn.fixLabel!,
      }] : [];
    })
    .sort((a, b) => b.cost - a.cost)
    .slice(0, EXAMPLES);
}

function statsOf(id: HabitId, found: Found[], total: HabitReport['games']): HabitStats {
  const prices = found.map(({ turn }) => priceAndCheck(turn).price).filter(isNumber);
  const perGame = (result: Game['result'], count: number) =>
    count ? found.filter(({ game }) => game.result === result).length / count : null;
  return {
    id,
    count: found.length,
    games: new Set(found.map(({ gameNumber }) => gameNumber)).size,
    knockedOut: found.filter(({ turn }) => turn.knockedOut).length,
    mostly: mostCommon(found),
    averageCost: prices.length ? sum(prices) / prices.length : null,
    margin: marginOf(prices),
    totalCost: sum(prices),
    perWin: perGame('win', total.wins),
    perLoss: perGame('loss', total.losses),
    examples: examplesOf(found),
  };
}

/** Whether the cost is far enough above zero to be stated. */
function isClear({ averageCost, margin }: HabitStats, found: Found[]): boolean {
  const priced = found.filter(({ turn }) => priceAndCheck(turn).price !== null).length;
  const checks = found.map(({ turn }) => priceAndCheck(turn).check).filter(isNumber);
  return priced >= MIN_PRICES && averageCost! > 0 && averageCost! >= margin! && sum(checks) > 0;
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

  const ranked: HabitStats[] = [];
  const unclear: HabitStats[] = [];
  for (const [id, found] of habits) {
    const stats = statsOf(id, found, total);
    if (stats.games >= MIN_GAMES) (isClear(stats, found) ? ranked : unclear).push(stats);
  }

  return {
    ranked: ranked.sort((a, b) => b.totalCost - a.totalCost),
    unclear: unclear.sort((a, b) => b.count - a.count),
    games: total,
    luck: {
      against: addLuck(games.map(game => game.luck.against)),
      inFavour: addLuck(games.map(game => game.luck.inFavour)),
    },
    notRebuilt: sum(games.map(game => game.notRebuilt.length)),
    smallSample: games.length < SMALL_SAMPLE,
  };
}
