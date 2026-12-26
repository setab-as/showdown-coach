// The order of the steps follows PS Dashboard's src/lib/app-team-build.ts and src/hooks/useTeamKnowledge.ts
// (https://github.com/FullLifeGames/PSDashboard, MIT licence, see THIRD_PARTY_NOTICES.md).
import {
  applyPastedTeam, buildTeamsFromReplay, enrichTeamInfos, inferOpponentTeam, judgeItemsByDamage, parsePastedTeam,
  solveReplaySpreads, toId, withStandIns, type parseReplayLogWithObservations,
} from '@fulllifegames/replay-core';
import type { SetData } from '../set-data.ts';
import type { Side } from '../types.ts';
import { readPublishedSets } from './published-sets.ts';

export type BuiltTeams = ReturnType<typeof buildTeamsFromReplay>;

const SIDES: Side[] = ['p1', 'p2'];

/**
 * Both teams as they are played in the engine. The player's own sets come from the pasted team, and everything else
 * from what the log showed, filled up with published sets, usage stats and the damage seen.
 */
export async function buildTeams({ log, seen, side, teamText, data }: {
  log: string;
  seen: Pick<ReturnType<typeof parseReplayLogWithObservations>, 'observations' | 'speedOrders'>;
  side: Side;
  teamText: string | null;
  data: SetData;
}): Promise<BuiltTeams> {
  const pasted = teamText === null ? null : parsePastedTeam(teamText);
  const shown = { p1: inferOpponentTeam(log, 'p1'), p2: inferOpponentTeam(log, 'p2') };
  const published = await readPublishedSets(data.published,
    [...shown.p1.pokemon, ...shown.p2.pokemon].map(pokemon => pokemon.species));

  const whole = withStandIns(shown, log, data.usage, pasted ? { [side]: pasted } : {});
  const filled = enrichTeamInfos(whole, data.usage, published.assumptions, {}, judgeItemsByDamage);
  if (pasted) filled[side] = applyPastedTeam(filled[side], pasted).info;

  const known = {
    p1Info: filled.p1, p2Info: filled.p2, usageStats: data.usage, setAssumptions: published.assumptions,
  };
  const inferredSpreads = solveReplaySpreads(log, seen.observations, { ...known, speedOrders: seen.speedOrders });
  const teams = buildTeamsFromReplay(log, { ...known, inferredSpreads });

  for (const owner of SIDES) {
    const revealed = new Map(shown[owner].pokemon
      .filter(({ teraType }) => teraType.source === 'revealed' && teraType.value)
      .map(({ species, teraType }) => [toId(species), teraType.value]));
    for (const set of teams[`${owner}Team`]) {
      const id = toId(set.species);
      const inLog = revealed.get(id);
      if (inLog) set.teraType = inLog;
      // A pasted set without a Tera type has its first type, which is what the simulator takes for a blank one.
      else if (set.teraType || (pasted && owner === side)) continue;
      else set.teraType = data.topTera.get(id) ?? published.teraTypeFor(set.species, set.moves) ?? undefined;
    }
  }
  return teams;
}
