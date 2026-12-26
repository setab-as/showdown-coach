// Engine functions its package does not export, taken from its built files. The exact version pin in package.json
// keeps this safe. No other file imports from `dist/`.
export { createMatchupCache } from '../../node_modules/@fulllifegames/eval-engine/dist/eval-function.js';
export {
  advancePosition, createRootPosition, legalChoices,
} from '../../node_modules/@fulllifegames/eval-engine/dist/forward-model.js';
export { subSearchDepth1 } from '../../node_modules/@fulllifegames/eval-engine/dist/search/position.js';
export { cellSeeds } from '../../node_modules/@fulllifegames/eval-engine/dist/search/root-quantile.js';
