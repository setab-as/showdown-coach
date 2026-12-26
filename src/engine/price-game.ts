import { parsePlayedActions } from '@fulllifegames/eval-engine';
import {
  formatEnforcesSleepClause, getBranchSimulatorFormat, parseReplayLogWithObservations, type ReplayData,
} from '@fulllifegames/replay-core';
import type { SetData } from '../set-data.ts';
import type { Game, HabitTurn, PricedGame, PricedTurn } from '../types.ts';
import { buildTeams } from './build-teams.ts';
import { playedLabel } from './labels.ts';
import { priceTurn, RULES } from './price-turn.ts';
import { rebuildTurns } from './rebuild.ts';

/** Estimates what each habit turn of one game cost. Turns without any habit are not looked at. */
export async function priceGame({ replay, game, habits, teamText, data, pricedWith }: {
  replay: ReplayData;
  game: Game;
  habits: HabitTurn[];
  teamText: string | null;
  data: SetData;
  pricedWith: string;
}): Promise<PricedGame> {
  const { side } = game;
  const seen = parseReplayLogWithObservations(replay.log);
  const teams = await buildTeams({ log: replay.log, seen, side, teamText, data });
  const numbers = [...new Set(habits.map(({ turn }) => turn))].sort((a, b) => a - b);
  const boards = await rebuildTurns({ replay, teams, seen, turns: numbers });
  const sleepClause = formatEnforcesSleepClause(getBranchSimulatorFormat(replay));

  const turns: PricedTurn[] = [];
  const notRebuilt: number[] = [];
  for (const number of numbers) {
    const here = habits.filter(({ turn }) => turn === number);
    // A snapshot holds the lines that led up to it, so a turn's lines are in the next one.
    const played = parsePlayedActions(seen.snapshots[number]?.log ?? [], RULES);
    const board = boards.get(number);
    const turn = game.turns.find(each => each.turn === number);
    // An error in one turn must not lose the prices of the others.
    const priced = board && turn
      && await priceTurn({ board, turn, side, played, habits: here, sleepClause }).catch(() => null);
    if (priced) {
      turns.push(...priced);
    } else {
      notRebuilt.push(number);
      turns.push(...here.map(habit =>
        ({ ...habit, playedLabel: playedLabel(played, side, null), fixLabel: null, cost: null, costExpected: null })));
    }
  }

  const { id, opponent, result, teamKnown, luck } = game;
  return { id, opponent, result, teamKnown, turns, notRebuilt, luck, pricedWith };
}
