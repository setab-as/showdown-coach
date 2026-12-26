// The search of a turn and the matching of what was played follow PS Dashboard's src/hooks/evaluation/sweep-core.ts
// (https://github.com/FullLifeGames/PSDashboard, MIT licence, see THIRD_PARTY_NOTICES.md).
import {
  autoTurnSettings, createLocalTreeExecutor, deserializeBattleExact, matchPlayedSide, phantomStayIn, searchPosition,
  searchTreesOrchestrated, type EvalResult, type EvalSettings, type PlayedTurn, type RankedChoice,
} from '@fulllifegames/eval-engine';
import type { GameRules } from '@fulllifegames/replay-core';
import type { Pokemon } from '@pkmn/sim';
import type { GameTurn, HabitTurn, PricedTurn, Side } from '../types.ts';
import { bestOf, fittingOptions } from './choose-fix.ts';
import {
  advancePosition, cellSeeds, createMatchupCache, createRootPosition, legalChoices, subSearchDepth1,
} from './internals.ts';
import { optionLabel, playedLabel } from './labels.ts';

const POINTS = 50;                  // the engine scores a position from -1 to 1
const MIN_REPLY_WEIGHT = 0.05;      // rarer replies are left out, to save time
export const RULES: GameRules = { gen: 9, mod: undefined };

interface Reply { choice: string; weight: number }

function search(board: string, settings: EvalSettings): EvalResult | Promise<EvalResult> {
  return settings.mode === 'mcts'
    ? searchTreesOrchestrated(createLocalTreeExecutor(board), settings)
    : searchPosition(board, settings);
}

/** The engine's best guess at the move of a Pokémon that was knocked out before it could use it. */
function guessMove(result: EvalResult, side: Side, played: PlayedTurn, tera: boolean): RankedChoice | null {
  // Tera comes before any move, so the log shows whether it was part of the choice.
  const options = result.perSide[side].filter(({ choice }) => / terastallize\b/.test(choice) === tera);
  const possible = { ...result, perSide: { ...result.perSide, [side]: options } };
  return phantomStayIn(possible, side, played, RULES, result.playedBounds?.[side]?.[0]);
}

/**
 * A tree search lists a pivot move without who comes in, and the engine would then pick freely. This names the
 * Pokémon the log shows, in the form the engine uses for its other searches.
 */
function withTarget(option: RankedChoice, played: PlayedTurn[Side], team: Pokemon[]): RankedChoice {
  const target = played?.pivotTarget;
  if (!target || option.choice.includes(' > ')) return option;
  const index = team.findIndex(({ species, isActive, fainted }) => species.name === target && !isActive && !fainted);
  if (index === -1) return option;
  return { ...option, choice: `${option.choice} > switch ${index + 1}`, label: `${option.label} → ${target}` };
}

/** The replies the engine expects and how often, without the rare ones. */
function expectedReplies({ matrix }: EvalResult, side: Side): Reply[] {
  const choices = matrix?.[`${side}Choices`] ?? [];
  const replies = choices.map((choice, i) => ({ choice, weight: matrix!.mixes[side][i]! }));
  const kept = replies.filter(({ weight }) => weight >= MIN_REPLY_WEIGHT);
  const total = kept.reduce((sum, { weight }) => sum + weight, 0);
  return kept.map(({ choice, weight }) => ({ choice, weight: weight / total }));
}

/**
 * How many points `fix` was better than `played` against one reply: each searched one turn deeper than normal and
 * averaged over the same 16 dice rolls.
 */
function pricer(board: string, side: Side, played: string, settings: EvalSettings) {
  const root = createRootPosition(board);
  const cache = createMatchupCache('standard');
  const values = new Map<string, number>();
  const pair = (own: string, reply: string): [string, string] => side === 'p1' ? [own, reply] : [reply, own];

  const value = (own: string, reply: string) => {
    const key = `${own} | ${reply}`;
    let mean = values.get(key);
    if (mean === undefined) {
      const scores = cellSeeds(root, ...pair(played, reply)).map(seed =>
        subSearchDepth1(advancePosition(root, ...pair(own, reply), seed).serialized, settings, cache).score);
      mean = scores.reduce((sum, score) => sum + score, 0) / scores.length * (side === 'p1' ? POINTS : -POINTS);
      values.set(key, mean);
    }
    return mean;
  };
  return (fix: string, reply: string) => value(fix, reply) - value(played, reply);
}

/**
 * Prices the habits of one turn. `board` is the rebuilt start of the turn and `played` what the log shows of it. A
 * habit is left out when its fix was not a legal choice.
 */
export async function priceTurn({ board, turn, side, played, habits, sleepClause }: {
  board: string;
  turn: GameTurn;
  side: Side;
  played: PlayedTurn;
  habits: HabitTurn[];
  sleepClause: boolean;
}): Promise<PricedTurn[]> {
  const other: Side = side === 'p1' ? 'p2' : 'p1';
  const { sides } = deserializeBattleExact(board);
  const teamOf = (who: Side) => sides[who === 'p1' ? 0 : 1]!.pokemon;
  const teraType = teamOf(side).find(({ isActive }) => isActive)?.teraType ?? null;
  const everyone = sides.flatMap(({ pokemon }) => pokemon);
  const faintedFraction = everyone.filter(({ fainted }) => fainted).length / everyone.length;

  const shared = { tera: true, sleepClause };
  const result = await search(board, {
    ...autoTurnSettings(faintedFraction, false), ...shared,
    keepPlayed: played.p1 || played.p2 ? played : undefined,
    // The search for a forced win only moves the overall score, which is not used here.
    prove: false,
  });

  // Both sides are read the same way, or turns that went well would be priced differently from turns that went badly.
  const read = (who: Side, tera: boolean) => {
    const acted = matchPlayedSide(result, who, played, result.playedBounds);
    return acted ? withTarget(acted, played[who], teamOf(who)) : guessMove(result, who, played, tera);
  };
  const own = read(side, turn.played.tera);
  const reply = read(other, turn.reply.tera);
  const legal = legalChoices(createRootPosition(board), side, { tera: true });
  const fitting = <T extends { choice: string }>(options: T[], habit: HabitTurn) =>
    fittingOptions(options, habit.fix, own?.choice ?? null, turn.own);
  const costOf = own && pricer(board, side, own.choice, { depth: 1, samples: 1, mode: 'matrix', ...shared });
  const replies = expectedReplies(result, other);

  return habits.filter(habit => fitting(legal, habit).length > 0).map(habit => {
    const fits = bestOf(fitting(result.perSide[side], habit));
    // The Tera fix is the same move, so it brings in the same Pokémon.
    const best = fits && habit.fix.kind === 'tera' ? withTarget(fits, played[side], teamOf(side)) : fits;
    // When the move is a guess it can be the fix itself, which would say nothing about what the habit cost.
    const fix = best?.choice === own?.choice ? null : best;
    const cost = costOf && fix && reply ? costOf(fix.choice, reply.choice) : null;
    const costExpected = costOf && fix && replies.length
      ? replies.reduce((sum, { choice, weight }) => sum + weight * costOf(fix.choice, choice), 0)
      : null;
    const priced = cost !== null || costExpected !== null;
    return {
      ...habit,
      playedLabel: playedLabel(played, side, teraType),
      fixLabel: fix && priced ? optionLabel(fix.label, teraType) : null,
      cost,
      costExpected,
    };
  });
}
