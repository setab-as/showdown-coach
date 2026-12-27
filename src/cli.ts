import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { toId } from '@fulllifegames/replay-core';
import { findGames, type FetchJson } from './fetch.ts';
import { saveText } from './files.ts';
import { priceAll, type PriceJob } from './price-all.ts';
import { renderReport } from './report.ts';
import { loadSetData } from './set-data.ts';
import { summarise } from './summary.ts';
import { loadTeams } from './teams.ts';
import type { PricedGame } from './types.ts';

export interface CliOptions { user: string; games: number; showNames: boolean; publicMode: boolean }

const DEFAULT_GAMES = 30;
const USAGE = 'Usage: node src/cli.ts --user <name> [--games <number>] [--show-names] [--public]';
const DOWNLOAD_TIMEOUT_MS = 20_000;

const OPTIONS = {
  user: { type: 'string' },
  games: { type: 'string' },
  'show-names': { type: 'boolean' },
  public: { type: 'boolean' },
} as const;

/** What is wrong is the name, not how the command was typed, so the usage line would not help. */
class UsernameError extends Error {}

/** The command line's options. Throws an Error with a sentence for the person who typed them. */
export function parseCli(argv: string[]): CliOptions {
  // Not strict, so that what is wrong can be said in our own words. The tokens are checked here instead.
  const { values, tokens } = parseArgs({ args: argv, options: OPTIONS, strict: false, tokens: true });
  for (const token of tokens) {
    if (token.kind === 'positional') throw new Error(`Unexpected argument ${token.value}.`);
    if (token.kind !== 'option') continue;
    if (!Object.hasOwn(OPTIONS, token.name)) throw new Error(`Unknown option ${token.rawName}.`);
    if (OPTIONS[token.name as keyof typeof OPTIONS].type === 'boolean') {
      if (token.value !== undefined) throw new Error(`${token.rawName} takes no value.`);
    } else if (token.value === undefined || (!token.inlineValue && token.value.startsWith('--'))) {
      throw new Error(`${token.rawName} needs a value.`);
    }
  }

  const user = (values.user as string | undefined)?.trim();
  if (!user) throw new Error('Give your Showdown username with --user.');
  if (!toId(user)) throw new UsernameError('A Showdown username needs at least one letter or number.');
  const games = (values.games as string | undefined) ?? String(DEFAULT_GAMES);
  if (!/^\d+$/.test(games) || Number(games) < 1) throw new Error('--games must be a whole number of 1 or more.');
  return { user, games: Number(games), showNames: values['show-names'] === true, publicMode: values.public === true };
}

/** Fetches the player's games, finds the habits in them and writes the report. Gives back the exit code. */
export async function run({ user, games: count, showNames, publicMode }: CliOptions, { root, fetchJson, log, price }: {
  root: string;                         // holds data/, teams/ and report/
  fetchJson: FetchJson;
  log: (line: string) => void;
  price?: (job: PriceJob) => Promise<PricedGame>;   // for tests
}): Promise<number> {
  log(`Looking for Gen 9 OU games by ${user}.`);
  const found = await findGames({ user, count, dir: join(root, 'data', 'replays'), fetchJson });
  if (found.notice) log(found.notice);
  if (!found.games.length) return 1;
  log(`Found ${found.games.length} ${found.games.length === 1 ? 'game' : 'games'}.`);

  const teams = await loadTeams(join(root, 'teams'));
  const data = await loadSetData({ dir: join(root, 'data', 'sets'), fetchJson });
  data.notices.forEach(line => log(line));

  log('A first run with many games can take 20 minutes or more. It is safe to stop: '
    + 'finished games are kept for the next run.');
  const { priced, failed } = await priceAll({
    games: found.games, user, teams, data, dir: join(root, 'data', 'prices'), price,
    onProgress: (done, total) => log(`Game ${done} of ${total} done`),
  });
  for (const { id, reason } of failed) log(`${id} could not be read: ${reason}`);
  if (!priced.length) return 1;

  const html = renderReport(summarise(priced), {
    user, showNames, publicMode, failed,
    teamUnknown: priced.filter(game => !game.teamKnown).length,
    notices: [...(found.notice ? [found.notice] : []), ...data.notices],
  });
  await mkdir(join(root, 'report'), { recursive: true });
  const path = join(root, 'report', publicMode ? 'public.html' : 'index.html');
  await saveText(path, html);
  log(`Report written to ${path}`);
  return 0;
}

export const downloadJson: FetchJson = async url => {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
};

/** The whole command: what is typed goes in, the exit code comes out. */
export async function main(argv: string[], { root, fetchJson, log, logError }: {
  root: string; fetchJson: FetchJson; log: (line: string) => void; logError: (line: string) => void;
}): Promise<number> {
  let options: CliOptions;
  try {
    options = parseCli(argv);
  } catch (error) {
    logError((error as Error).message);
    if (!(error instanceof UsernameError)) logError(USAGE);
    return 1;
  }
  try {
    return await run(options, { root, fetchJson, log });
  } catch (error) {
    logError(`The report could not be made: ${(error as Error).message.split('\n')[0]}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2), {
    root: fileURLToPath(new URL('..', import.meta.url)),
    fetchJson: downloadJson,
    log: line => console.log(line),
    logError: line => console.error(line),
  });
}
