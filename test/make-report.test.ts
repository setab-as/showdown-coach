// make-report.cmd, run by the real cmd in a copy of the folder, with stand-ins for node and npm.
import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OPEN = 'start "" "report\\index.html"';
const source = () => readFileSync(new URL('../make-report.cmd', import.meta.url), 'utf8');
const script = (...lines: string[]) => ['@echo off', ...lines, ''].join('\r\n');

/** A stand-in for node: it says which version it is, and reports what it was asked to run. */
const fakeNode = (version: string, code = 0) => script(
  `if "%~1"=="--version" (echo v${version}& exit /b 0)`,
  'echo RAN %*',
  `exit /b ${code}`,
);
/** A stand-in for npm, which leaves what an install leaves behind when it succeeds. */
const fakeNpm = (code = 0) => script(
  'echo NPM %*',
  ...(code ? [] : ['mkdir node_modules', 'echo {}> node_modules\\.package-lock.json']),
  `exit /b ${code}`,
);

interface Given { node?: string; npm?: string; installed?: boolean; whole?: boolean }

/** A folder whose name holds what a batch file can trip over, with a copy of make-report.cmd in it. */
async function setUp(t: TestContext, { node, npm = fakeNpm(), installed = true, whole = true }: Given) {
  const temp = await mkdtemp(join(tmpdir(), 'make-report-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const folder = join(temp, 'habit report (a & b) 100%!');
  const tools = join(temp, 'tools');
  const programFiles = join(temp, 'program files');
  for (const dir of [folder, tools, programFiles]) await mkdir(dir);
  // Stands for the rest of the project, which a stand-in node never reads.
  if (whole) {
    await mkdir(join(folder, 'src'));
    await writeFile(join(folder, 'src', 'start.ts'), '');
  }
  if (installed) {
    await mkdir(join(folder, 'node_modules'));
    await writeFile(join(folder, 'node_modules', '.package-lock.json'), '{}');
  }
  // The line that opens the browser is swapped for one that only says so.
  assert.ok(source().includes(OPEN));
  await writeFile(join(folder, 'make-report.cmd'), source().replace(OPEN, 'echo OPENED'));
  if (node) await writeFile(join(tools, 'node.cmd'), node);
  await writeFile(join(tools, 'npm.cmd'), npm);

  /** As a double click would, from some other folder. A key is there to be pressed. */
  const run = () => {
    const system = process.env.SystemRoot!;
    const { status, stdout, stderr } = spawnSync(
      join(system, 'System32', 'cmd.exe'), ['/d', '/s', '/c', `""${join(folder, 'make-report.cmd')}""`],
      {
        cwd: temp, encoding: 'utf8', input: '\r\n', windowsVerbatimArguments: true, timeout: 120_000,
        env: {
          SystemRoot: system, PATH: `${tools};${join(system, 'System32')}`, PATHEXT: '.COM;.EXE;.BAT;.CMD',
          ProgramFiles: programFiles,
        },
      },
    );
    return { status, output: stdout + stderr, waited: stdout.includes('Press any key') };
  };
  return { folder, programFiles, run };
}

describe('make-report.cmd', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  test('says to extract the whole folder when it is run on its own', async t => {
    const { run } = await setUp(t, { node: fakeNode('24.2.0'), installed: false, whole: false });
    const { status, output, waited } = run();
    assert.equal(status, 1, output);
    assert.match(output, /extract the whole folder/);
    assert.doesNotMatch(output, /NPM|RAN|OPENED|internet/);
    assert.ok(waited, output);
  });

  test('asks for Node.js when there is none', async t => {
    const { status, output, waited } = (await setUp(t, {})).run();
    assert.equal(status, 1, output);
    assert.match(output, /Node\.js is needed.*version 24\.2 .*https:\/\/nodejs\.org/);
    assert.doesNotMatch(output, /NPM|RAN|OPENED/);
    assert.ok(waited, output);
  });

  test('asks for a newer Node.js when it is too old', async t => {
    for (const version of ['24.1.0', '24.0.2', '22.12.0', '8.0.0']) {
      const { status, output, waited } = (await setUp(t, { node: fakeNode(version) })).run();
      assert.equal(status, 1, output);
      assert.match(output, /too old.*version 24\.2 .*https:\/\/nodejs\.org/);
      assert.doesNotMatch(output, /RAN|OPENED/);
      assert.ok(waited, output);
    }
  });

  test('accepts Node.js 24.2 and newer', async t => {
    for (const version of ['24.2.0', '24.10.0', '25.0.0']) {
      const { status, output } = (await setUp(t, { node: fakeNode(version) })).run();
      assert.equal(status, 0, `${version}: ${output}`);
      assert.match(output, /OPENED/);
    }
  });

  test('does not use a Node.js whose version it cannot read', async t => {
    for (const version of ['', 'next', '24', '24.x.0']) {
      const { status, output, waited } = (await setUp(t, { node: fakeNode(version) })).run();
      assert.equal(status, 1, `${version}: ${output}`);
      assert.match(output, /version 24\.2 /);
      assert.doesNotMatch(output, /RAN|OPENED/);
      assert.ok(waited, output);
    }
  });

  test('installs what is needed the first time only, then opens the report', async t => {
    const { run } = await setUp(t, { node: fakeNode('24.2.0'), installed: false });
    const first = run();
    assert.equal(first.status, 0, first.output);
    assert.match(first.output, /only happens once[\s\S]*NPM ci[\s\S]*RAN src\\start\.ts[\s\S]*OPENED/);
    assert.ok(!first.waited, first.output);
    const second = run();
    assert.equal(second.status, 0, second.output);
    assert.match(second.output, /OPENED/);
    assert.doesNotMatch(second.output, /NPM|only happens once/);
  });

  test('says that installing failed, and tries again the next time', async t => {
    const { folder, run } = await setUp(t, { node: fakeNode('24.2.0'), npm: fakeNpm(1), installed: false });
    await mkdir(join(folder, 'node_modules'));   // what a stopped install can leave
    const { status, output, waited } = run();
    assert.equal(status, 1, output);
    assert.match(output, /NPM ci[\s\S]*Installing did not work/);
    assert.doesNotMatch(output, /RAN|OPENED/);
    assert.ok(waited, output);
    assert.match(run().output, /NPM ci/);
  });

  test('keeps the window open when the report fails', async t => {
    for (const code of [1, -1]) {
      const { status, output, waited } = (await setUp(t, { node: fakeNode('24.2.0', code) })).run();
      assert.equal(status, 1, output);
      assert.match(output, /The report was not made\. If something went wrong, it is shown above\./);
      assert.doesNotMatch(output, /OPENED/);
      assert.ok(waited, output);
    }
  });

  test('finds a Node.js that was only just installed', async t => {
    const { folder, programFiles, run } = await setUp(t, {});
    // The real node.exe, because a stand-in cannot be one. It runs a made-up start.ts.
    await mkdir(join(programFiles, 'nodejs'));
    await copyFile(process.execPath, join(programFiles, 'nodejs', 'node.exe'));
    await writeFile(join(folder, 'src', 'start.ts'), 'console.log(`STARTED in ${process.cwd()}`);\n');
    const { status, output } = run();
    assert.equal(status, 0, output);
    assert.ok(output.includes(`STARTED in ${folder}`), output);
    assert.match(output, /OPENED/);
  });

  test('has Windows line endings', () => {
    assert.ok(existsSync(new URL('../.gitattributes', import.meta.url)));
    assert.doesNotMatch(source().replaceAll('\r\n', ''), /[\r\n]/);
  });
});
