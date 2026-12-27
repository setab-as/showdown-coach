import { parseArgs } from 'node:util';

export interface CliOptions { user: string; games: number; showNames: boolean; publicMode: boolean }

const DEFAULT_GAMES = 30;

const OPTIONS = {
  user: { type: 'string' },
  games: { type: 'string' },
  'show-names': { type: 'boolean' },
  public: { type: 'boolean' },
} as const;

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
  const games = (values.games as string | undefined) ?? String(DEFAULT_GAMES);
  if (!/^\d+$/.test(games) || Number(games) < 1) throw new Error('--games must be a whole number of 1 or more.');
  return { user, games: Number(games), showNames: values['show-names'] === true, publicMode: values.public === true };
}
