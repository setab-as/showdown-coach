# Recurring Mistakes Report Implementation Plan

**Goal:** A command that reads a player's saved Gen 9 OU replays and writes an HTML report of the mistakes they keep making.

**Architecture:** Five parts passing plain data along: fetch replays, read each game into facts, find habits with our own rules, price those turns with PS Dashboard's engine, render one HTML file. Only `src/engine/` imports the engine, so another engine can replace it. Task 1, the engine trial, is done. Task 8 checks the habits on new games before the report page is built.

**Tech Stack:** TypeScript run directly by Node.js 24, Node's built-in test runner, `@fulllifegames/eval-engine` and `@fulllifegames/replay-core` 1.2.3.

**Spec:** `docs/specs/2026-12-26-recurring-mistakes-design.md`. Trial results: `docs/engine-trial.md`.

## Global Constraints

- Node.js 24.2 or newer. Imports between our files end in `.ts`.
- Pin exactly: `@fulllifegames/eval-engine` 1.2.3, `@fulllifegames/replay-core` 1.2.3, `@pkmn/sim` 0.11.3, `@pkmn/mods` 0.11.3, `@pkmn/dex` 0.11.3, `@pkmn/data` 0.11.3, `@pkmn/client` 0.7.5, `@pkmn/protocol` 0.7.5, `@pkmn/smogon` 0.6.4, `@smogon/calc` 0.12.0.
- Format is `gen9ou` only. Only finished, saved public replays are read.
- "Points" are percentage points of win chance. The engine's score times 50 gives points.
- Rules never use the engine. The engine never decides what is a habit.
- Tests never use the network.
- `node_modules/`, `data/`, `teams/`, `report/` and `trial/` are never committed.
- Commit messages carry no tool or co-author credits.
- Ask the user before installing anything outside this folder.

## Review Focus

1. The username is typed with different capitals or spaces than on Showdown: it still finds the player's side. (Task 3)
2. The player's Pokémon was knocked out before it could move: the turn still counts for "stayed in" and "held Tera". (Tasks 2 and 6)
3. The player was trapped or locked into a move: the turn does not count, because the fix was not possible. (Task 6)
4. Every game was a win, or every game was a loss: the report shows a dash for the empty group, not `NaN`. (Tasks 7 and 9)
5. The run was stopped while saving a game: the next run prices that game again instead of crashing. (Task 7)

## Files

| File | Responsibility |
|---|---|
| `src/types.ts` | Shared data types |
| `src/habits.ts` | The habit rules |
| `src/fetch.ts` | Find and save replays |
| `src/teams.ts` | Load the player's teams and match one to a game |
| `src/set-data.ts` | Load and save usage stats and published sets |
| `src/read-game.ts` | Turn a game log into facts |
| `src/engine/build-teams.ts` | Fill in unknown sets |
| `src/engine/internals.ts` | The engine functions it does not export |
| `src/engine/price-game.ts` | Price the habit turns of one game |
| `src/engine/worker.ts` | Run `priceGame` in a worker thread |
| `src/engine/threads.ts` | Start, reuse and close the worker threads |
| `src/engine/version.ts` | The engine and pricing versions |
| `src/files.ts` | Save files so that a stop leaves no half file |
| `src/price-all.ts` | Price many games, saving each one |
| `src/summary.ts` | Add up habits across games |
| `src/report.ts` | Turn the summary into HTML |
| `src/cli.ts` | Read the command line and run everything |

---

### Task 1: Engine trial (done)

- [x] Results are in `docs/engine-trial.md`. Rebuilding and speed passed. The 7 of 10 limit was missed, and the user chose to go on with rules finding habits and the engine pricing them.

`trial/` stays on this computer as a reference: `grade.mjs`, `sets.mjs` and `usage.mjs` for team building, `turn-worker.mjs` for pricing, `rules-sketch.mjs` for the rules. Its code is not copied without tests.

---

### Task 2: Project setup and habit rules

**Files:**
- Create: `package.json`, `tsconfig.json`, `src/types.ts`, `src/habits.ts`
- Test: `test/habits.test.ts`

**Interfaces:**
- Produces, in `src/types.ts`:

```ts
export type Side = 'p1' | 'p2';
export interface Mon {
  species: string;
  types: string[];     // current types, after Tera
  hp: number;          // 0 to 100
  shown: string[];     // ids of moves used so far this game
}
export interface PlayedAction {
  kind: 'move' | 'switch' | 'none';   // 'none': knocked out or prevented before acting
  id: string;                         // move id, or species switched to; '' for 'none'
  tera: boolean;
}
export interface GameTurn {
  turn: number;
  own: Mon; opposing: Mon;            // active when the turn started
  bench: Mon[];                       // the player's other Pokémon that can still fight
  ownHazards: string[]; opposingHazards: string[];   // hazard move ids on each side
  played: PlayedAction; reply: PlayedAction;
  fainted: string | null;             // the player's first Pokémon to faint this turn
  faintedTo: string | null;           // id of the attack that did it, null if it was not an attack
  immune: boolean;                    // the player's attack did nothing to `opposing`
}
export interface TeamMember { species: string; types: string[]; moves: string[]; teraType: string | null }
export interface LuckCount { crits: number; misses: number; lostTurns: number }
export interface Game {
  id: string; opponent: string; side: Side; result: 'win' | 'loss' | 'tie';
  teamKnown: boolean;
  team: TeamMember[];                 // from the pasted team, else moves shown in the game and no Tera type
  turns: GameTurn[];
  luck: { against: LuckCount; inFavour: LuckCount };
}
export type HabitId = 'stayed-in' | 'bad-switch-in' | 'over-switched' | 'tera-held'
  | 'skipped-hazards' | 'skipped-removal' | 'bad-setup' | 'hit-immunity';
export type Fix = { kind: 'switch' | 'stay' | 'other' | 'not-setup' | 'tera' } | { kind: 'move'; moveIds: string[] };
export interface HabitTurn {
  habit: HabitId; turn: number;
  pokemon: string;                    // the player's Pokémon it is about; for switches, the one sent in
  versus: string;
  knockedOut: boolean;                // `pokemon` fainted this turn
  fix: Fix;
}
```

- Produces, in `src/habits.ts`: `export function findHabitTurns(game: Game): HabitTurn[]`, in turn order.

- [ ] **Step 1: Set up the project.** `package.json` has `"type": "module"`, `"private": true`, and scripts `test` (`node --test "test/**/*.test.ts"`), `check` (`tsc --noEmit`) and `report` (`node src/cli.ts`). Dev dependencies are `typescript` and `@types/node`; the only dependency so far is `@pkmn/dex`, for types and moves. `tsconfig.json` uses `strict`, `module` and `moduleResolution` `nodenext`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `noEmit` and `skipLibCheck`.

- [ ] **Step 2: Write the failing tests** in `test/habits.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHabitTurns } from '../src/habits.ts';
import type { Game, GameTurn, Mon, PlayedAction, TeamMember } from '../src/types.ts';

const mon = (species: string, types: string[], over: Partial<Mon> = {}): Mon =>
  ({ species, types, hp: 100, shown: [], ...over });
const valiant = mon('Iron Valiant', ['Fairy', 'Fighting']);
const gambit = mon('Kingambit', ['Dark', 'Steel']);
const lando = mon('Landorus-Therian', ['Ground', 'Flying']);
const slowking = mon('Slowking-Galar', ['Poison', 'Psychic']);   // beats Iron Valiant only
const braviary = mon('Braviary', ['Normal', 'Flying']);
const zamazenta = mon('Zamazenta', ['Fighting']);

const move = (id: string, tera = false): PlayedAction => ({ kind: 'move', id, tera });
const to = (species: string): PlayedAction => ({ kind: 'switch', id: species, tera: false });
const none: PlayedAction = { kind: 'none', id: '', tera: false };

const turn = (over: Partial<GameTurn> = {}): GameTurn => ({
  turn: 1, own: valiant, opposing: slowking, bench: [gambit], ownHazards: [], opposingHazards: [],
  played: move('shadowball'), reply: move('sludgebomb'), fainted: null, faintedTo: null, immune: false, ...over,
});
const member = (m: Mon, teraType: string | null, moves: string[] = []): TeamMember =>
  ({ species: m.species, types: m.types, moves, teraType });
const plain = [member(valiant, 'Ghost'), member(gambit, 'Fighting'), member(lando, 'Ghost')];
const game = (turns: Partial<GameTurn>[], team = plain): Game => ({
  id: 'g', opponent: 'Rival', side: 'p1', result: 'loss', teamKnown: true, team,
  turns: turns.map((t, i) => turn({ turn: i + 1, ...t })),
  luck: { against: { crits: 0, misses: 0, lostTurns: 0 }, inFavour: { crits: 0, misses: 0, lostTurns: 0 } },
});
const found = (turns: Partial<GameTurn>[], team = plain) =>
  findHabitTurns(game(turns, team)).map(h => `${h.habit}@${h.turn}`).sort();

const rocks = [member(lando, 'Ghost', ['stealthrock', 'uturn'])];
const defog = [member(lando, 'Ghost', ['defog', 'uturn'])];
const ko = { played: none, fainted: 'Iron Valiant', faintedTo: 'sludgebomb' };

const cases: [string, Partial<GameTurn>[], TeamMember[], string[]][] = [
  ['stayed in against a type that beats it', [{}], plain, ['stayed-in@1']],
  ['stayed in against a move already shown',
    [{ own: gambit, bench: [lando], opposing: { ...braviary, shown: ['closecombat'] } }], plain, ['stayed-in@1']],
  ['a move not shown yet is no warning', [{ own: gambit, bench: [lando], opposing: braviary }], plain, []],
  ['no healthy teammate to switch to', [{ bench: [{ ...gambit, hp: 24 }] }], plain, []],
  ['no teammate that is safe', [{ bench: [{ ...valiant, species: 'Other' }] }], plain, []],
  ['using Tera is not staying in', [{ played: move('shadowball', true) }], plain, []],
  ['a move that switches out is not staying in', [{ played: move('uturn') }], plain, []],
  ['switched into a weakness', [{ own: lando, opposing: zamazenta, played: to('Kingambit') }], plain, ['bad-switch-in@1']],
  ['a safe switch is fine', [{ played: to('Kingambit') }], plain, []],
  ['switched twice in a row',
    [{ own: lando, played: to('Kingambit') }, { own: gambit, bench: [lando], played: to('Landorus-Therian') }],
    plain, ['over-switched@2']],
  ['Tera never used and would have halved the hit', [ko], plain, ['stayed-in@1', 'tera-held@1']],
  ['only the first Tera chance counts', [ko, ko], plain, ['stayed-in@1', 'stayed-in@2', 'tera-held@1']],
  ['Tera used later with teammates left',
    [ko, { own: gambit, bench: [lando], played: move('ironhead', true) }], plain, ['stayed-in@1']],
  ['Tera used only with the last Pokémon',
    [ko, { own: gambit, bench: [], played: move('ironhead', true) }], plain, ['stayed-in@1', 'tera-held@1']],
  ['Tera would not have helped', [{ ...ko, faintedTo: 'shadowball' }], plain, ['stayed-in@1']],
  ['Tera type unknown', [ko], [member(valiant, null)], ['stayed-in@1']],
  ['hazards never set', [{ own: lando }, { own: lando }], rocks, ['skipped-hazards@1']],
  ['one turn is no chance to set hazards', [{ own: lando }], rocks, []],
  ['hazards set later', [{ own: lando }, { own: lando }, { own: lando, played: move('stealthrock') }], rocks, []],
  ['hazards were already up', [{ own: lando, opposingHazards: ['spikes'] }, { own: lando, opposingHazards: ['spikes'] }], rocks, []],
  ['hazards never removed', [{ own: lando, ownHazards: ['spikes'] }], defog, ['skipped-removal@1']],
  ['hazards removed later',
    [{ own: lando, ownHazards: ['spikes'] }, { own: lando, ownHazards: ['spikes'], played: move('defog') }], defog, []],
  ['set up in front of something that beats it', [{ played: move('calmmind') }], plain, ['bad-setup@1', 'stayed-in@1']],
  ['attacked into an immunity', [{ own: lando, played: move('earthpower'), immune: true }], plain, ['hit-immunity@1']],
];
for (const [name, turns, team, expected] of cases) {
  test(name, () => assert.deepEqual(found(turns, team), expected));
}

test('each habit carries its fix and its Pokémon', () => {
  const first = (turns: Partial<GameTurn>[], team = plain) => findHabitTurns(game(turns, team))[0];
  assert.deepEqual(first([{}]).fix, { kind: 'switch' });
  assert.deepEqual(first([{ own: lando }, { own: lando }], rocks).fix, { kind: 'move', moveIds: ['stealthrock'] });
  const sentIn = first([{ own: lando, opposing: zamazenta, played: to('Kingambit'), fainted: 'Kingambit' }]);
  assert.deepEqual([sentIn.pokemon, sentIn.versus, sentIn.knockedOut, sentIn.fix], ['Kingambit', 'Zamazenta', true, { kind: 'other' }]);
});
```

- [ ] **Step 3: Run `npm install`, then `npm test`.** Expected: FAIL, `src/habits.ts` not found.
- [ ] **Step 4: Implement `src/types.ts` and `src/habits.ts`** from the design's habit table. Fixes, by habit: `stayed-in` switch, `bad-switch-in` other, `over-switched` stay, `tera-held` tera, `skipped-hazards` and `skipped-removal` move, `bad-setup` not-setup, `hit-immunity` other. Hazard moves: `stealthrock`, `spikes`, `toxicspikes`, `stickyweb`, `ceaselessedge`, `stoneaxe`. Removal moves: `rapidspin`, `mortalspin`, `defog`, `tidyup`, `courtchange`. Boosting moves are status moves that raise the user's own stats in `@pkmn/dex`, plus `bellydrum`. Moves that switch out have `selfSwitch` there.
- [ ] **Step 5: Run `npm test` and `npm run check`.** Expected: all pass, no type errors.
- [ ] **Step 6: Commit** as `Add project setup and habit rules`.

---

### Task 3: Fetch replays

**Files:**
- Create: `src/fetch.ts`
- Test: `test/fetch.test.ts`

**Interfaces:**
- Consumes: `Side` from `src/types.ts`; `ReplayData` type from `@fulllifegames/replay-core`.
- Produces:

```ts
export type FetchJson = (url: string) => Promise<unknown>;
export interface FoundGames { games: ReplayData[]; notice: string | null }
export function sideOf(replay: Pick<ReplayData, 'players'>, user: string): Side | null;
export function findGames(options: {
  user: string; count: number; dir: string; fetchJson: FetchJson; pauseMs?: number;   // pauseMs defaults to 500
}): Promise<FoundGames>;
```

Search address: `https://replay.pokemonshowdown.com/search.json?user=<user>&format=gen9ou`, with `&before=<uploadtime of the last result>` for later pages. A page of 51 results means there is another page. Replay address: `https://replay.pokemonshowdown.com/<id>.json`, saved as `<dir>/<id>.json`.

- [ ] **Step 1: Write the failing tests**, using a fake `fetchJson` that records the addresses asked for and a temporary `dir`:

| Test | Assertion |
|---|---|
| `sideOf ignores capitals, spaces and punctuation` | `sideOf({ players: ['Some One!', 'x'] }, 'someone') === 'p1'`; a user who is in neither slot gives `null` |
| `the username is escaped in the address` | user `a b&c` produces `user=a%20b%26c` |
| `a full page asks for the next one` | first page has 51 results; the second address contains `before=` and the 51st result's upload time; an id on both pages appears once in `games` |
| `short games are skipped and replaced` | a game whose log stops at `\|turn\|4` is left out, and the search continues until `count` games are found |
| `a saved replay is not downloaded again` | a second call asks only for search addresses |
| `nothing found explains why` | `games` is empty and `notice` is `No public Gen 9 OU replays found for <user>. Only battles saved as public replays can be read.` |
| `Showdown is down` | `fetchJson` throws; saved games for that user are returned and `notice` starts with `Could not reach Showdown` |

- [ ] **Step 2: Run `npm test`.** Expected: the new tests FAIL, `src/fetch.ts` not found.
- [ ] **Step 3: Install the pinned engine and peer packages, then implement `src/fetch.ts`.** Compare names with `toId` from `replay-core`. Requests run one at a time.
- [ ] **Step 4: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 5: Commit** as `Add replay search and saving`.

---

### Task 4: Teams, usage stats and published sets

**Files:**
- Create: `src/teams.ts`, `src/set-data.ts`, `THIRD_PARTY_NOTICES.md`
- Test: `test/teams.test.ts`, `test/set-data.test.ts`, `test/fixtures/usage-small.json`, `test/fixtures/sets-small.json`

**Interfaces:**
- Consumes: `FetchJson` from `src/fetch.ts`.
- Produces:

```ts
export function loadTeams(dir: string): Promise<string[]>;            // one Showdown export per .txt file
export function teamFor(log: string, side: Side, teams: string[]): string | null;
export interface SetData {
  usage: SmogonUsageStats | null;                                     // type from replay-core
  topTera: Map<string, string>;                                       // species id to its most used Tera type
  published: Record<string, unknown>[];                               // the saved files, OU first, then Ubers
  notices: string[];
}
export function loadSetData(options: { dir: string; fetchJson: FetchJson }): Promise<SetData>;
```

- [ ] **Step 1: Write the failing tests:**

| Test | Assertion |
|---|---|
| `matches a team by its six species` | order does not matter; one different species gives `null` |
| `hidden forms still match` | preview line `\|poke\|p1\|Urshifu-*, M\|` matches a team with `Urshifu-Rapid-Strike` |
| `no teams folder is fine` | `loadTeams` on a missing folder gives `[]` |
| `usage stats are read` | from the fixture, the first listed Pokémon's top move, item and Tera type come out as the file gives them |
| `files download once` | the second `loadSetData` call never calls `fetchJson` |
| `a site is down` | with nothing saved, `usage` is `null`, `published` is `[]`, and `notices` has one line each starting `Could not load usage stats` and `Could not load published sets` |

- [ ] **Step 2: Run `npm test`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement both files.** Addresses are `https://data.pkmn.cc/stats/<format>.json` and `https://data.pkmn.cc/sets/<format>.json` for `gen9ou` and `gen9ubers`, each falling back to the same path under `https://pkmn.github.io/smogon/data/`. The readers are adapted from PS Dashboard's `src/lib/smogon/stats-parse.ts` and `src/lib/smogon-sets.ts`: name the source in a comment, and put PS Dashboard's full MIT notice in `THIRD_PARTY_NOTICES.md`. Fixtures are three Pokémon cut from the real files. Saved files are kept until deleted, so prices stay comparable between runs.
- [ ] **Step 4: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 5: Commit** as `Add team matching, usage stats and published sets`.

---

### Task 5: Read a game

**Files:**
- Create: `src/read-game.ts`
- Test: `test/read-game.test.ts`, `test/fixtures/short-game.json`, `test/fixtures/short-game-team.txt`

**Interfaces:**
- Consumes: types from `src/types.ts`; `teamFor` output as `teamText`.
- Produces: `export function readGame(replay: ReplayData, side: Side, teamText: string | null): Game`

- [ ] **Step 1: Make the fixture.** Take one short public Gen 9 OU replay (8 to 20 turns) that has a Pokémon knocked out before it moved, a U-turn or similar, hazards and a Tera. Replace both names with `PlayerOne` and `PlayerTwo` everywhere, and remove chat and join lines. Write a team export that fits what `PlayerOne` showed.

- [ ] **Step 2: Write the failing tests.** The first five use the fixture, with expected values read off its log by hand. The rest use short made-up logs:

| Test | Assertion |
|---|---|
| `every turn is read once` | `turns` holds 1 to the last turn in order |
| `result and opponent come from the player's side` | `p1` gives one result and `PlayerTwo`, `p2` the opposite and `PlayerOne` |
| `a Pokémon knocked out before moving has no action` | on that turn `played.kind` is `none`, and `fainted` and `faintedTo` are set |
| `a pivot is a move, not a switch` | on the U-turn turn `played` is `{ kind: 'move', id: 'uturn', tera: false }` |
| `a pasted team fills moves and Tera types` | with the team, `teamKnown` is true and every member has four moves and a Tera type; without it, `teamKnown` is false, Tera types are `null`, and moves are only those shown |
| `only moves shown before the turn count` | a move first used on turn 3 is missing from `shown` on turn 3 and present on turn 4 |
| `replacing a fainted Pokémon is not a choice` | the replacement does not appear as `played` on either turn |
| `Tera changes the types` | after `-terastallize` to Ghost, `types` is `['Ghost']` from the next turn |
| `an immunity counts only for a Pokémon already out` | `immune` is true when the target was out at the start of the turn, and false when it switched in or used Tera that turn |
| `luck leaves out moves that always crit` | a crit from Flower Trick is not counted; one from Earthquake counts `against` when the player is hit |
| `turns lost to paralysis count as luck` | `cant` with `par`, `frz` or `flinch` adds to `lostTurns` |

- [ ] **Step 3: Run `npm test`.** Expected: the new tests FAIL.
- [ ] **Step 4: Implement `readGame`.** Use `parseReplayLog` from `replay-core` where its snapshots hold the fact, and the log lines otherwise. A switch is the player's choice only if it comes before any move, faint or drag on their side that turn.
- [ ] **Step 5: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 6: Try it on the trial games.** Run `readGame` and `findHabitTurns` on the five full games in `trial/replays/user/` with the saved team. Expected, using the numbering in `docs/engine-trial.md`:
  - `stayed-in` includes game 1 turn 8, game 2 turn 6, game 4 turn 11 and game 5 turn 9;
  - `bad-switch-in` includes game 2 turn 14 and game 5 turn 8;
  - `tera-held` is exactly game 1 turn 6 and game 2 turn 6;
  - `skipped-hazards` is in games 1, 4, 5 and 6 only.

  Any difference from `trial/rules-sketch.mjs` is explained, not ignored.
- [ ] **Step 7: Commit** as `Read game logs into facts`.

---

### Task 6: Price one game

**Files:**
- Create: `src/engine/build-teams.ts`, `src/engine/internals.ts`, `src/engine/price-game.ts`
- Modify: `src/types.ts`
- Test: `test/price-game.test.ts`

**Interfaces:**
- Consumes: `Game`, `HabitTurn`, `SetData`.
- Produces, in `src/types.ts`:

```ts
export interface PricedTurn extends HabitTurn {
  playedLabel: string;            // what the player did, in words
  fixLabel: string | null;        // the action it was compared with; null when not priced
  cost: number | null;            // points, against the opponent's real reply
  costExpected: number | null;    // points, against the replies the engine expected
}
export interface PricedGame {
  id: string; opponent: string; result: Game['result']; teamKnown: boolean;
  turns: PricedTurn[]; notRebuilt: number[]; luck: Game['luck']; pricedWith: string;
}
```

- Produces, in `src/engine/price-game.ts`:

```ts
export function priceGame(input: {
  replay: ReplayData; game: Game; habits: HabitTurn[]; teamText: string | null; data: SetData; pricedWith: string;
}): Promise<PricedGame>;
```

- [ ] **Step 1: Write the failing tests** on the fixture from Task 5. Price it once with hand-picked `habits` and share the result:

| Test | Assertion |
|---|---|
| `every habit turn comes back` | each input habit is in `turns` once, except those whose fix was not a legal choice |
| `prices are plausible` | each `cost` and `costExpected` is `null` or between -100 and 100 |
| `the same input gives the same prices` | pricing twice gives equal results |
| `a fix that was not possible drops the turn` | a `stayed-in` habit on a turn where the player had no switch is missing from `turns` |
| `knocked out before moving` | both prices are numbers, using the engine's guess at the move |
| `the opponent was knocked out before moving` | both prices are numbers, using the engine's guess at the reply |
| `the opponent could not move` | after full paralysis, `cost` is `null` and `costExpected` is a number |
| `a guessed move is not its own fix` | when the guess is the fix itself, both prices are `null` |
| `a turn that cannot be rebuilt still counts` | a habit on a turn past the end of the log stays in `turns` with both prices `null`, and its number is in `notRebuilt` |
| `pasted sets are used as they are` | for the pasted team, `build-teams` returns the same item, ability, moves, nature, EVs, IVs and Tera type |

- [ ] **Step 2: Run `npm test`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement `build-teams.ts`** in the order tested in `trial/grade.mjs`: `inferOpponentTeam`, `withStandIns`, `enrichTeamInfos` with `judgeItemsByDamage`, `applyPastedTeam` for the player's side, `solveReplaySpreads`, `buildTeamsFromReplay`. Then set each Tera type from the first of: seen in the log, pasted team, `topTera`, the published set.
- [ ] **Step 4: Implement `internals.ts`.** It re-exports `advancePosition`, `createRootPosition`, `createMatchupCache`, `subSearchDepth1` and `cellSeeds` by file path from the engine's `dist/`, because its package does not export them. The exact version pin keeps this safe. No other file imports from `dist/`.
- [ ] **Step 5: Implement `priceGame`:**
  1. One `reconstructBranchRuntime` call with `capturePositions` for the turns in `habits`.
  2. Per turn, `autoTurnSettings(faintedFraction, false)`, with Tera on for both sides if unused. Search it as in the trial: `searchPosition` for `matrix`, `searchTreesOrchestrated` for `mcts`.
  3. Find the played moves with `matchPlayedSide`, or `phantomStayIn` for a side that was knocked out before acting, the same way for both sides.
  4. Pick the fix: among options that fit `fix.kind`, the one with the highest `ev`. Only `tera` may use Tera, and it means the played move with Tera. `other` leaves out the played move, and for `bad-switch-in` every switch to that Pokémon.
  5. `cost` is fix minus played, one turn deeper, over the 16 seeds from `cellSeeds`, against the real reply. The played move and the fix use the same seeds. Times 50 for points, from the player's side.
  6. `costExpected` is the same, averaged over the engine's expected replies by their weights.
- [ ] **Step 6: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 7: Commit** as `Price habit turns with PS Dashboard's engine`.

---

### Task 7: Price many games and add up the habits

**Files:**
- Create: `src/price-all.ts`, `src/engine/worker.ts`, `src/summary.ts`
- Test: `test/price-all.test.ts`, `test/summary.test.ts`

**Interfaces:**
- Consumes: `readGame`, `findHabitTurns`, `priceGame`, `teamFor`, `sideOf`.
- A turn's *price* is `cost` and its *check* is `costExpected`. For `tera-held` the two swap, as the design explains. Every number below uses the price.
- Produces:

```ts
// src/price-all.ts
export type PriceJob = Parameters<typeof priceGame>[0];
export interface PriceRun { priced: PricedGame[]; failed: { id: string; reason: string }[] }
export function setDataTag(data: SetData): string;   // short hash of the usage stats, Tera types and published sets
export function pricedWithTag(teamText: string | null, habits: HabitTurn[], dataTag: string): string;   // engine version, pricing version, short hash of the team, the habits and the set data
export function priceAll(options: {
  games: ReplayData[]; user: string; teams: string[]; data: SetData; dir: string;
  workers?: number;                                    // default: processor cores minus 1, at least 1
  price?: (job: PriceJob) => Promise<PricedGame>;      // default: run in worker threads
  onProgress?: (done: number, total: number, id: string) => void;
}): Promise<PriceRun>;

// src/summary.ts
export interface Example { gameId: string; gameNumber: number; opponent: string; turn: number; cost: number; played: string; fix: string }
export interface HabitStats {
  id: HabitId; count: number; games: number; knockedOut: number;
  mostly: { pokemon: string; count: number } | null;   // when it is a third of the turns or more
  averageCost: number | null; margin: number | null;   // margin is two standard errors
  totalCost: number;                                   // sum of the prices
  perWin: number | null; perLoss: number | null;       // null when there are no such games
  examples: Example[];                                 // the 3 most costly, only those above zero
}
export interface HabitReport {
  ranked: HabitStats[];        // in 3 or more games with a clear cost, most total points first
  unclear: HabitStats[];       // in 3 or more games without one, most frequent first
  games: { total: number; wins: number; losses: number; ties: number };
  luck: Game['luck'];          // added up over all games
  notRebuilt: number;
  smallSample: boolean;        // fewer than 15 games
}
export function summarise(games: PricedGame[]): HabitReport;
```

- [ ] **Step 1: Write the failing `summarise` tests** with made-up `PricedGame`s:

| Test | Assertion |
|---|---|
| `a habit needs three different games` | five turns in two games gives nothing in `ranked` or `unclear`; a third game lists it |
| `a clear cost is ranked` | costs 8, 10, 12 with positive `costExpected`: in `ranked`, `averageCost` 10, `margin` 2.31 within 0.01 |
| `a noisy cost is not` | costs 20, -20, 3: in `unclear`, not in `ranked` |
| `the safety check can hold a habit back` | costs 8, 10, 12 with `costExpected` averaging below zero: in `unclear` |
| `held Tera uses the cautious price` | `tera-held` with `cost` 30, 30, 30 and `costExpected` 8, 10, 12: `averageCost` is 10. With `costExpected` averaging below zero: in `unclear` |
| `habits rank by total points` | six turns at 5 come before three turns at 8 |
| `turns without a price still count` | `cost: null` adds to `count` and not to `averageCost` or `totalCost` |
| `fewer than three prices is unclear` | three games, two prices: in `unclear` |
| `the most common Pokémon is named` | 2 of 5 turns names it; 1 of 5 each gives `null` |
| `rates are null when there are no wins or no losses` | three wins: `perLoss` is `null` |
| `under 15 games is a small sample` | 14 is, 15 is not |
| `examples are the most costly turns` | costs 5, -3, 9, 7, 2: examples cost 9, 7, 5; a habit with only negative costs has none |

- [ ] **Step 2: Write the failing `priceAll` tests**, passing a fake `price`:

| Test | Assertion |
|---|---|
| `results keep the order of the games` | even when the first game finishes last |
| `saved games are not priced again` | a second run never calls `price` |
| `a changed team or rule prices the game again` | same game, edited team text: `price` is called |
| `other set data prices the game again` | priced once with empty set data, then with filled data: `price` is called again. With the same data: it is not |
| `a half-written save is priced again` | `<dir>/<id>.json` contains `{"id":`; no error, `price` is called, and the file is valid afterwards |
| `one bad game does not stop the rest` | `price` throws for the second of three; `priced` has two and `failed` has its id and message |
| `never runs more than the worker limit` | with `workers: 2`, no more than 2 run at once |
| `saved games take their facts from the log` | a saved file with an old `luck` or `opponent`: the result has the ones just read, and `price` is not called |
| `prices in a worker thread` | without `price`, the short saved game comes back priced, and the test ends without open threads |
| `a worker that dies fails one game` | the game is in `failed` with a reason and the next game is still priced |

- [ ] **Step 3: Run `npm test`.** Expected: the new tests FAIL.
- [ ] **Step 4: Implement the three files.** Save to a temporary name and rename it when complete, so a stopped run leaves no half file. Raise the pricing version whenever `src/engine/` changes what a price means. Workers are reused and are given the set data once, not with every game. `gameNumber` is the game's position in the input, from 1.
- [ ] **Step 5: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 6: Commit** in small pieces, each with its tests and passing both commands.

---

### Task 8: Check the habits on new games (decides what the report shows)

**Files:**
- Create: `docs/habit-check.md`

**Needs from the user:** at least three new full Gen 9 OU games, saved as public replays, that were not used in Task 1, and the team they used.

- [ ] **Step 1: Run fetch, `priceAll` and `summarise` on the new games** with a small script in `trial/`. Record the time per game. Expected: 5 minutes or less each.
- [ ] **Step 2: Check every habit turn against the log.** Each one must show what its rule says it shows. A wrong one is a bug: add a failing test, fix the rule, and run this step again.
- [ ] **Step 3: Show the user the 10 most costly habit turns**, or all of them if there are fewer: what they played, the fix, the points, and what happened next, in plain words. Ask whether each one makes sense.
- [ ] **Step 4: Write `docs/habit-check.md`** with the results, leaving out player names, replay links and ids, and commit it as `Add habit check results`.

| Check | Must be |
|---|---|
| Habit turns that are true to the log | all |
| Time per game | 5 minutes or less |
| Costly turns that make sense to the user | at least 7 of 10 |

- [ ] **Step 5: Stop and report to the user.** If the last check fails, propose a report that shows how often each habit happens and leaves out the points. Do not start Task 9 without their answer.

---

### Task 9: The report page, without points

**Files:**
- Create: `src/report.ts`
- Modify: `src/habits.ts`, `src/summary.ts`
- Test: `test/habits.test.ts`, `test/summary.test.ts`, `test/report.test.ts`

**Interfaces:**
- Consumes: `PricedGame`; `PriceRun['failed']`.
- Produces, replacing the types of the same name from Task 7:

```ts
// src/summary.ts
export interface Example {
  gameId: string; gameNumber: number; opponent: string; turn: number;
  pokemon: string; versus: string;   // the player's Pokémon it is about, and the one it faced
  played: string;
  suggestion: string | null;   // the fix, when its price is 1 or more and its check is not below zero
}
export interface HabitStats {
  id: HabitId; count: number; games: number; knockedOut: number;
  mostly: { pokemon: string; count: number } | null;   // when it is a third of the turns or more
  perWin: number | null; perLoss: number | null;       // null when there are no such games
  examples: Example[];                                 // up to 3, see Step 4
}
export interface HabitReport {
  habits: HabitStats[];        // in 3 or more games, most games first, then most turns
  games: { total: number; wins: number; losses: number; ties: number };
  luck: Game['luck'];
  notRebuilt: number;
  smallSample: boolean;        // fewer than 15 games
}

// src/report.ts
export function renderReport(report: HabitReport, options: {
  user: string; showNames: boolean; publicMode: boolean;
  teamUnknown: number;                               // games read without the player's team
  notices: string[]; failed: PriceRun['failed'];
}): string;   // a complete HTML page, styles included, no scripts and no outside files
```

- [ ] **Step 1: Write the failing immunity tests** in `test/habits.test.ts`, on the fix of the `hit-immunity` turn:

| Test | Assertion |
|---|---|
| `an immune attack is compared with the best attack by type` | Darkrai knowing Dark Pulse, Psyshock, Focus Blast and Nasty Plot used Psyshock on Kingambit: `{ kind: 'move', moveIds: ['focusblast'] }` |
| `equally good attacks are all allowed` | two attacks tied for the highest type multiplier are both in `moveIds` |
| `another attack of the same type is not a fix` | Earth Power met an ability: the team's Earthquake is not in `moveIds` |
| `without another attack any action will do` | only status moves or attacks that also do nothing are known: `{ kind: 'other' }` |

- [ ] **Step 2: Implement it in `src/habits.ts`.** The known moves are those in `game.team` for that Pokémon. Leave out status moves, moves of the played move's type, and moves the type chart cannot judge or gives 0. Run both commands and commit.
- [ ] **Step 3: Write the failing summary tests.** Tests about costs, margins and `ranked` or `unclear` go. The others stay, adapted to `habits`. New ones:

| Test | Assertion |
|---|---|
| `habits rank by games, then by times` | 4 turns in 4 games come before 9 turns in 3 games; with equal games, more turns come first |
| `examples are the costliest turns the engine agrees on` | prices 5, 9, 7, 2 with checks above zero: 9, 7, 5 in that order, each with its suggestion |
| `a turn the two prices disagree on has no suggestion` | price 20 and check -1: `suggestion` is `null`, and it comes after a turn with prices 2 and 2 |
| `a check of exactly zero is enough` | price 72 and check 0: it has its suggestion |
| `a tiny gain is not suggested` | price 0.9 and check 5: `suggestion` is `null`; price 1: it has one |
| `other turns fill up the examples` | no price of 1 or more: three examples without a suggestion, knock-outs first, then in game and turn order |
| `held Tera puts the cautious price first` | `tera-held` with `cost` 30 and `costExpected` 1 comes after `cost` 5 and `costExpected` 10 |

- [ ] **Step 4: Implement it in `src/summary.ts`**, and remove what no longer has a use. Run both commands and commit.
- [ ] **Step 5: Write the failing report tests:**

| Test | Assertion |
|---|---|
| `shows three habits in full and the rest in one line` | four in: the fourth is only in the `Also seen` line, with its count |
| `the page shows no points` | no `pts`, `points` or `%` in the visible text |
| `turns link to that turn of the replay` | `https://replay.pokemonshowdown.com/gen9ou-1?turn=8` |
| `an example names both Pokémon` | `Game 12, turn 8` is followed by `: Iron Valiant against Pecharunt`, escaped, also in public mode |
| `an example without a suggestion shows only what was played` | contains the played label and no `Try:` |
| `one is written as one time` | `1 time in`, never `1 times` |
| `opponents are hidden by default` | the opponent's name is absent, `Game 12` is present; with `showNames` the name is present |
| `public mode hides names, links and ids` | no opponent or player name, no `replay.pokemonshowdown.com`, no replay id, even with `showNames` on. Failed games are only counted, because a reason can hold a name |
| `names cannot break the page` | opponent `<img src=x>` appears only as `&lt;img src=x&gt;`; the same for the player's name, notices and failure reasons |
| `empty groups show a dash` | `perLoss: null` renders `–`; the page never contains `NaN`, `null` or `undefined` |
| `small samples get a warning` | `smallSample` shows `Based on under 15 games, so these patterns may not hold up.` |
| `no habits is a real answer` | with none, shows `No habit showed up in three or more games.` |
| `limits are always stated` | contains the four sentences below |

Habit titles and explanations, exactly:

| Id | Title | Explanation |
|---|---|---|
| `stayed-in` | Stayed in against something that beats your Pokémon | The opposing Pokémon had a type or a move that hits yours hard, and a teammate was safe to bring in. |
| `bad-switch-in` | Switched into a weakness | You brought in a Pokémon that the opposing one hits hard. |
| `over-switched` | Switched two turns in a row | You chose to switch right after switching. |
| `tera-held` | Held Tera while a Pokémon was knocked out | Tera would have at least halved the hit that knocked it out. |
| `skipped-hazards` | Never set hazards | A Pokémon that knows a hazard move was out for two or more turns, and you set none all game. |
| `skipped-removal` | Never removed hazards | A Pokémon that can clear hazards was out while they were on your side, and you cleared none all game. |
| `bad-setup` | Set up in front of something that beats your Pokémon | You used a boosting move while the opposing Pokémon could hit yours hard. |
| `hit-immunity` | Attacked into an immunity | Your attack did nothing to a Pokémon that was already out. |

Limits, exactly:

```
A habit is a pattern in your games. Sometimes it was still the right play.
Suggested moves are an engine's opinion. It partly guesses your opponent's sets, and it can be wrong.
Suggestions are made knowing what your opponent did that turn, which you could not know.
Only saved public replays are included, so this may not represent all of your games.
```

- [ ] **Step 6: Implement `renderReport`** in the order of the design's sketch: summary line, top three habits, the `Also seen` line, luck, notices, failed games, limits. It must be readable on a phone and in dark mode. Run both commands and commit.
- [ ] **Step 7: Open a page made from real games** in the browser at phone and desktop widths, in light and dark. Expected: nothing overflows and the links open at the right turn. Then stop for the user.

---

### Task 10: The command, README and sample

**Files:**
- Create: `src/cli.ts`, `docs/sample-report.html`
- Modify: `README.md`
- Test: `test/cli.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces, in `src/cli.ts`:

```ts
export interface CliOptions { user: string; games: number; showNames: boolean; publicMode: boolean }
export function parseCli(argv: string[]): CliOptions;   // throws an Error with a readable message
export function run(options: CliOptions, given: {
  root: string;                         // holds data/, teams/ and report/
  fetchJson: FetchJson;
  log: (line: string) => void;
  price?: (job: PriceJob) => Promise<PricedGame>;   // for tests
}): Promise<number>;                    // the exit code
```

- [ ] **Step 1: Write the failing tests:** `--user` is required (message contains `--user`); `--games` defaults to 30; `--games 0`, `-5` and `abc` are rejected (message contains `--games`); `--show-names` and `--public` are off by default; an unknown option is rejected by name. And for `run`, with a made-up `fetchJson` and `price` in a temporary folder:

| Test | Assertion |
|---|---|
| `a run writes the report` | code 0, `report/index.html` holds the player's name, its path and one line per game are logged |
| `a public run writes its own file` | `report/public.html` exists without either player's name, and `report/index.html` is not touched |
| `no games found writes no page` | code 1, the notice is logged, no `report` folder |
| `no game could be read` | every game fails: code 1, the reasons are logged, no page |
| `missing set data is said on the page` | the set data addresses fail: code 0, and the notice is in the page |
| `games without a saved team are counted` | no `teams` folder: the page says a game was read without your team |
- [ ] **Step 2: Implement `src/cli.ts`.** It runs fetch, teams, set data, `priceAll`, `summarise` and report in turn, prints one progress line per game, writes `report/index.html`, or `report/public.html` with `--public`, and prints its path. With no games found it prints the notice and exits with code 1 without writing a page. Importing the file for tests must not start a run.
- [ ] **Step 3: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 4: Run it for real** on the user's username with `--games 30`. Check three habit examples by hand against the replays. Stop the run partway once and confirm it resumes.
- [ ] **Step 5: Update `README.md`:** what it does, how to install and run it, where to put teams, the limits, credit to PS Dashboard's engine by FullLifeGames with a link and what this project adds, and this line: `This is an unofficial fan project. It is not affiliated with Nintendo, The Pokémon Company, Smogon or Pokémon Showdown.`
- [ ] **Step 6: Make `docs/sample-report.html`** with `--public`. Show it to the user, and commit it only after they say yes, since it is built from their games.
- [ ] **Step 7: Commit** as `Add the report command and README`.

---

### Task 11: The double-click file

**Files:**
- Create: `make-report.cmd`, `src/start.ts`, `.gitattributes`
- Modify: `README.md`
- Test: `test/start.test.ts`

**Interfaces:**
- Consumes: `run` and the real `fetchJson` from `src/cli.ts`.
- Produces, in `src/start.ts`:

```ts
export function start(given: {
  root: string;
  ask: (question: string) => Promise<string>;
  log: (line: string) => void;
  report: (user: string) => Promise<number>;   // runs the report with the default options, gives the exit code
}): Promise<number>;
```

- [ ] **Step 1: Write the failing tests** in a temporary folder:

| Test | Assertion |
|---|---|
| `asks for the username and runs the report` | the answer, trimmed, reaches `report`; its code is returned |
| `the last username is offered` | after a run with code 0, the next question contains the name, and an empty answer uses it |
| `a failed run is not remembered` | `report` gives 1: the next question offers nothing |
| `an empty answer without a last username asks again` | `report` is not called until a name is given |
| `a damaged last-user file is ignored` | no error, nothing offered |

- [ ] **Step 2: Implement `src/start.ts`.** The last username is kept in `data/last-user.json`. Started directly, it asks through `node:readline/promises`.
- [ ] **Step 3: Write `make-report.cmd`** for Windows, with CRLF line endings kept by `.gitattributes`. It works from its own folder, whatever the path holds. In order: find Node.js (also in `%ProgramFiles%\nodejs`, for a computer that has not been restarted since installing it), check that it is 24.2 or newer, run `npm ci` when `node_modules` is missing and say so, run `src/start.ts`, and open `report\index.html` only on code 0. On any failure it says what is wrong in one plain sentence and waits for a key. The username never passes through the batch file.
- [ ] **Step 4: Update `README.md`:** on Windows, double-click `make-report.cmd`; the commands stay for everyone else.
- [ ] **Step 5: Run `npm test` and `npm run check`**, and run `make-report.cmd` once in each failing case that can be set up safely. Expected: all pass, and each message is right.
- [ ] **Step 6: Commit** in small pieces.
