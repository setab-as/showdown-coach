import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

  test('stops quietly when input ends', async t => {
    const { code, reported, lines } = await startWith(await project(t), []);
    assert.equal(code, 1);
    assert.deepEqual([reported, lines], [[], []]);
  });

  test('stops quietly when started as a program and nothing can be typed', () => {
    // Without a username no report is made, so nothing is downloaded.
    const script = fileURLToPath(new URL('../src/start.ts', import.meta.url));
    const { status, stdout, stderr } = spawnSync(process.execPath, [script], { encoding: 'utf8', input: '' });
    assert.equal(status, 1);
    assert.match(stdout, /Your Showdown username/);
    assert.equal(stderr, '');
  });
});
