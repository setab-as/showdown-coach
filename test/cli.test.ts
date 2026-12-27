import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCli } from '../src/cli.ts';

describe('the command line', () => {
  test('only the username is needed', () => {
    assert.deepEqual(parseCli(['--user', 'Some One']),
      { user: 'Some One', games: 30, showNames: false, publicMode: false });
  });

  test('every option is read', () => {
    assert.deepEqual(parseCli(['--user=someone', '--games', '5', '--show-names', '--public']),
      { user: 'someone', games: 5, showNames: true, publicMode: true });
  });

  test('a username is required', () => {
    for (const argv of [[], ['--user'], ['--user', ''], ['--user', '   '], ['--user', '--public']]) {
      assert.throws(() => parseCli(argv), /--user/, argv.join(' '));
    }
  });

  test('the number of games must be a whole number of 1 or more', () => {
    for (const games of [['0'], ['-5'], ['abc'], ['1.5'], ['']]) {
      assert.throws(() => parseCli(['--user', 'someone', '--games', ...games]), /--games/, games[0]);
    }
    assert.throws(() => parseCli(['--user', 'someone', '--games']), /--games/);
  });

  test('anything else is rejected by name', () => {
    assert.throws(() => parseCli(['--user', 'someone', '--colour']), /--colour/);
    assert.throws(() => parseCli(['--user', 'someone', '-x']), /-x/);
    assert.throws(() => parseCli(['--user', 'someone', 'extra']), /extra/);
    assert.throws(() => parseCli(['--user', 'someone', '--public=no']), /--public/);
  });
});
