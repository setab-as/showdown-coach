import {
  buildChoiceLockContext, reconstructBranchRuntime, reconstructionReached, serializeLiveBattle, validateBranchRuntime,
} from '@fulllifegames/eval-engine';
import {
  finalPlayedTurn, getBranchSimulatorFormat, type parseReplayLogWithObservations, type ReplayData,
} from '@fulllifegames/replay-core';
import type { BuiltTeams } from './build-teams.ts';

const MS_PER_TURN = 60_000;

/**
 * The board at the start of each of `turns`, in the engine's text form. The game is replayed once. A turn that could
 * not be rebuilt is missing from the result.
 */
export async function rebuildTurns({ replay, teams, seen, turns }: {
  replay: ReplayData;
  teams: BuiltTeams;
  seen: Pick<ReturnType<typeof parseReplayLogWithObservations>, 'snapshots' | 'observations'>;
  turns: number[];
}): Promise<Map<number, string>> {
  const { snapshots, observations } = seen;
  const wanted = new Set(turns);
  const lastTurn = finalPlayedTurn(snapshots);
  const snapshotFor = (turn: number) => snapshots[Math.min(turn, snapshots.length) - 1] ?? null;
  const positions = new Map<number, string>();

  const runtime = await reconstructBranchRuntime({
    format: getBranchSimulatorFormat(replay),
    ...teams,
    replayLog: replay.log,
    targetTurn: lastTurn,
    snapshot: snapshotFor(lastTurn),
    playerNames: [replay.players[0]!, replay.players[1]!],
    choiceLocks: buildChoiceLockContext(replay.log, teams, observations),
    deadlineMs: MS_PER_TURN * lastTurn,
    capturePositions: {
      snapshotFor,
      onPosition(turn, battle) {
        if (wanted.has(turn)) positions.set(turn, serializeLiveBattle(battle));
      },
    },
  });

  // The turn it stops at is not always handed out above.
  const { battle } = runtime.battleStream;
  if (wanted.has(lastTurn) && !positions.has(lastTurn) && battle
    && !validateBranchRuntime(runtime) && reconstructionReached(runtime, lastTurn)) {
    positions.set(lastTurn, serializeLiveBattle(battle));
  }
  return positions;
}
