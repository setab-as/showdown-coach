import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENGINE_VERSION, PRICING_VERSION } from '../src/engine/version.ts';

test('the engine version is the pinned one', () => {
  const { dependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(ENGINE_VERSION, dependencies['@fulllifegames/eval-engine']);
});

test('the pricing version is a whole number from 1', () => {
  assert.ok(Number.isInteger(PRICING_VERSION) && PRICING_VERSION >= 1);
});
