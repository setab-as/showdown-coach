// What make-report.cmd runs: asks for the username, then makes the report with the usual options.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { downloadJson, main } from './cli.ts';
import { saveJson } from './files.ts';

/** The username of the last report that was made, or null. */
async function readLastUser(path: string): Promise<string | null> {
  try {
    const user: unknown = (JSON.parse(await readFile(path, 'utf8')) as { user?: unknown } | null)?.user;
    return typeof user === 'string' && user.trim() ? user : null;
  } catch {
    return null;
  }
}

export async function start({ root, ask, log, report }: {
  root: string;
  ask: (question: string) => Promise<string>;       // fails when nothing more can be typed
  log: (line: string) => void;
  report: (user: string) => Promise<number>;       // runs the report with the default options, gives the exit code
}): Promise<number> {
  const path = join(root, 'data', 'last-user.json');
  const last = await readLastUser(path);
  const question = last ? `Your Showdown username (press Enter for ${last}): ` : 'Your Showdown username: ';

  let user = '';
  while (!user) {
    let answer: string;
    try {
      answer = await ask(question);
    } catch {
      return 1;
    }
    user = answer.trim() || last || '';
    if (!user) log('A username is needed to find your games.');
  }

  const code = await report(user);
  if (code === 0) {
    // The report is made either way, so not being able to remember the name is no failure.
    await mkdir(join(root, 'data'), { recursive: true }).then(() => saveJson(path, { user })).catch(() => {});
  }
  return code;
}

/** One line typed at the terminal. Closed afterwards, so that Ctrl+C stops the report as usual. */
async function askAtTerminal(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const closed = new AbortController();
  terminal.on('close', () => closed.abort());
  try {
    return await terminal.question(question, { signal: closed.signal });
  } finally {
    terminal.close();
  }
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const log = (line: string) => console.log(line);
  process.exitCode = await start({
    root, log, ask: askAtTerminal,
    report: user => main([`--user=${user}`],
      { root, fetchJson: downloadJson, log, logError: line => console.error(line) }),
  });
}
