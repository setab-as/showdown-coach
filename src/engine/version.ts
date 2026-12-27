// What made a price. A save made with another version is priced again.
import { readFileSync } from 'node:fs';

// Raise this whenever a change to src/engine/, to src/read-game.ts or to a package they use changes what a price means.
export const PRICING_VERSION = 1;

export const ENGINE_VERSION: string = JSON.parse(readFileSync(
  new URL('../../node_modules/@fulllifegames/eval-engine/package.json', import.meta.url), 'utf8')).version;
