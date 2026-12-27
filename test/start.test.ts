import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../src/cli.ts';
import { start } from '../src/start.ts';

async function project(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'start-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

/** One start, with these answers typed in turn. Input ends when they run out. */
async function startWith(root: string, answers: string[], code = 0) {
  const questions: string[] = [];
  const reported: string[] = [];
  const lines: string[] = [];
  const result = await start({
    root,
    ask: async question => {
      questions.push(question);
      const answer = answers[questions.length - 1];
      if (answer === undefined) throw new Error('input ended');
      return answer;
    },
    log: line => lines.push(line),
    report: async user => {
      reported.push(user);
      return code;
    },
  });
  return { code: result, questions, reported, lines };
}

const PLAIN = 'Your Showdown username: ';

describe('starting without the command line', () => {
  test('asks for the username and runs the report', async t => {
    const { code, questions, reported } = await startWith(await project(t), ['  Some One  '], 3);
    assert.deepEqual(questions, [PLAIN]);
    assert.deepEqual(reported, ['Some One']);
    assert.equal(code, 3);
  });

  test('offers the last username', async t => {
    const root = await project(t);
    await startWith(root, ['Some One']);
    const next = await startWith(root, ['']);
    assert.deepEqual(next.questions, ['Your Showdown username (press Enter for Some One): ']);
    assert.deepEqual(next.reported, ['Some One']);
    assert.deepEqual((await startWith(root, ['another'])).reported, ['another']);
    assert.match((await startWith(root, [''])).questions[0]!, /another/);
  });

  test('does not remember a failed run', async t => {
    const root = await project(t);
    await startWith(root, ['Some One'], 1);
    assert.deepEqual((await startWith(root, ['x'])).questions, [PLAIN]);
  });

  test('asks again after an empty answer when there is no last username', async t => {
    const { questions, reported, lines } = await startWith(await project(t), ['', '   ', 'Some One']);
    assert.deepEqual(questions, [PLAIN, PLAIN, PLAIN]);
    assert.deepEqual(reported, ['Some One']);
    assert.equal(lines.length, 2);
  });

  test('ignores a damaged last-user file', async t => {
    const root = await project(t);
    await mkdir(join(root, 'data'));
    for (const damaged of ['{"user":', 'null', '{"user":7}', '{"user":"  "}']) {
      await writeFile(join(root, 'data', 'last-user.json'), damaged);
      const { code, questions } = await startWith(root, ['Some One'], 1);
      assert.deepEqual(questions, [PLAIN], damaged);
      assert.equal(code, 1);
    }
  });

  test('says only what is wrong with a username nobody can have', async t => {
    const root = await project(t);
    const errors: string[] = [];
    const code = await start({
      root,
      ask: async () => '???',
      log: () => {},
      report: user => main([`--user=${user}`], {
        root,
        fetchJson: async () => { throw new Error('nothing should be downloaded'); },
        log: () => {},
        logError: line => errors.push(line),
      }),
    });
    assert.equal(code, 1);
    // Nothing about the command line, which this person never typed.
    assert.deepEqual(errors, ['A Showdown username needs at least one letter or number.']);
  });

  test('stops quietly when input ends', async t => {
    const { code, reported, lines } = await startWith(await project(t), []);
    assert.equal(code, 1);
    assert.deepEqual([reported, lines], [[], []]);
  });
});

/**
 * start.ts run as a program from a copy in a temporary folder, beside a made-up cli.ts. It sees nothing of this
 * project's saved data and has no way to download anything.
 */
async function program(t: TestContext, input: string) {
  const root = await project(t);
  await mkdir(join(root, 'src'));
  for (const file of ['start.ts', 'files.ts']) {
    await copyFile(new URL(`../src/${file}`, import.meta.url), join(root, 'src', file));
  }
  await writeFile(join(root, 'src', 'cli.ts'), `export const downloadJson = null;
export async function main(argv: string[]) {
  console.log('REPORT ' + argv.join(' '));
  return 0;
}
`);
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, 'src', 'start.ts')],
    { encoding: 'utf8', input });
  return { root, status, stdout, stderr };
}

describe('start.ts run as a program', () => {
  test('asks, then makes the report for the name typed', async t => {
    const { root, status, stdout, stderr } = await program(t, 'Some One\n');
    assert.equal(status, 0, stderr);
    assert.match(stdout, /Your Showdown username: [\s\S]*REPORT --user=Some One/);
    assert.deepEqual(JSON.parse(await readFile(join(root, 'data', 'last-user.json'), 'utf8')), { user: 'Some One' });
  });

  test('stops quietly when nothing can be typed', async t => {
    const { status, stdout, stderr } = await program(t, '');
    assert.equal(status, 1);
    assert.match(stdout, /Your Showdown username/);
    assert.doesNotMatch(stdout, /REPORT/);
    assert.equal(stderr, '');
  });
});
