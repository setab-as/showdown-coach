# Recurring Mistakes Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A command that reads a player's saved Gen 9 OU replays and writes an HTML report of the mistakes they keep making.

**Architecture:** Four parts passing plain data along: fetch replays, grade each game with PS Dashboard's engine, find habits in the graded turns, render one HTML file. Only `src/engine/` imports the engine; it outputs our own `GradedGame` type, so another engine can replace it. Task 1 is a throwaway trial that decides whether the rest goes ahead.

**Tech Stack:** TypeScript run directly by Node.js 24, Node's built-in test runner, `@fulllifegames/eval-engine` and `@fulllifegames/replay-core` 1.2.3.

**Spec:** `docs/superpowers/specs/2026-12-26-recurring-mistakes-design.md`

## Global Constraints

- Node.js 24. The engine needs 20 or newer, but running `.ts` files without a build step needs 22.18 or newer. Imports between our files end in `.ts`.
- Pin exactly: `@fulllifegames/eval-engine` 1.2.3, `@fulllifegames/replay-core` 1.2.3, `@pkmn/sim` 0.11.3, `@pkmn/mods` 0.11.3. Other peers: `@pkmn/dex` and `@pkmn/data` ^0.11.3, `@pkmn/client` and `@pkmn/protocol` ^0.7.5, `@smogon/calc` ^0.12.0.
- Format is `gen9ou` only. Only finished, saved public replays are read.
- "Points" are percentage points of win chance. The engine's regret unit times 50 gives points (0.1 is 5 points).
- Tests never use the network.
- `node_modules/`, `data/`, `teams/`, `report/` and `trial/` are never committed.
- Commit messages carry no tool or co-author credits.
- Ask the user before installing Node.js or anything else outside this folder.

## Review Focus

1. The username is typed with different capitals or spaces than on Showdown: it still finds the player's side. (Task 3)
2. The player was asleep, flinched, or was knocked out before moving: the turn is not counted as their mistake. (Task 5)
3. Rapid Spin or Defog when there are no hazards on the player's side: not treated as hazard removal. (Task 5)
4. Every game was a win, or every game was a loss: the report shows a dash for the empty group, not `NaN`. (Tasks 2 and 7)
5. The run was stopped while saving a game: the next run grades that game again instead of crashing. (Task 6)

## Files

| File | Responsibility |
|---|---|
| `src/types.ts` | Shared data types |
| `src/habits.ts` | Sort mistakes into habits and rank them |
| `src/fetch.ts` | Find and save replays |
| `src/teams.ts` | Load the player's teams and match one to a game |
| `src/usage.ts` | Load and save usage stats |
| `src/engine/action-kind.ts` | Say what kind of action a move is |
| `src/engine/grade-game.ts` | Grade one game |
| `src/engine/worker.ts` | Run `gradeGame` in a worker thread |
| `src/grade-all.ts` | Grade many games, saving each one |
| `src/report.ts` | Turn results into HTML |
| `src/cli.ts` | Read the command line and run everything |

---

### Task 1: Engine trial (throwaway, decides whether to continue)

**Files:**
- Create: `trial/` (never committed), `docs/engine-trial.md` (committed)

**Needs from the user:** permission to install Node.js 24, and three of their own saved Gen 9 OU replays, ideally with the team they used.

- [ ] **Step 1: Install Node.js 24** once the user agrees, then open a new shell and run `node --version`. Expected: `v24.` and up.

- [ ] **Step 2: Set up `trial/`** with its own `package.json` (`"type": "module"`) and the pinned packages from Global Constraints. Run the engine's own example, `examples/evaluate-turn.mjs`, on one replay at turn 3. Expected: it prints a win chance and three options per side.

- [ ] **Step 3: Write `trial/grade.mjs`**, which grades one whole replay and prints each turn. The engine package grades single turns, so this script supplies the loop:
  1. `parseReplayLog(log)` for snapshots, `finalPlayedTurn(snapshots)` for the last turn.
  2. `buildTeamsFromReplay(log, { p1Info, p2Info })`. For the player's side, the info is `applyPastedTeam(inferOpponentTeam(log, side), parsePastedTeam(teamText)).info`. Print both teams' sets and check the pasted team really appears.
  3. One `reconstructBranchRuntime` call with `capturePositions`, saving `serializeLiveBattle(battle)` for every turn. Set `deadlineMs` to 60,000 per turn.
  4. Per turn, `autoTurnSettings(faintedFraction, false)`. Mode `matrix` uses `searchPosition`; mode `mcts` uses `searchTreesOrchestrated(createLocalTreeExecutor(position), settings)`. `faintedFraction` is fainted Pokémon over all Pokémon in the snapshot.
  5. `parsePlayedActions(snapshotLog, { gen: 9 })` for what was played, `matchPlayedSide` to find it among the options, and `createLocalExecutor(position).evalCells([...])` with the two played choices for the expected result.
  6. `analyzeTurn(...)`, passing the next turn's score as `scoreAfter`, plus `detectSacks` and `detectRolls`.

- [ ] **Step 4: Grade the three games.** Record for each: turns rebuilt out of turns played, total time, and whether `chanceDelta` moves the right way on turns with a crit or miss.

- [ ] **Step 5: Show the user the 10 biggest mistakes** across the three games: turn link, what they played, what the engine wanted, points lost. Ask agree or disagree on each.

- [ ] **Step 6: Write `docs/engine-trial.md`** with the results against the design's limits, leaving out opponents' names, and commit it.

| Check | Must be |
|---|---|
| Turns rebuilt | at least 90% |
| Time per game | 5 minutes or less |
| Mistakes the user agrees with | at least 7 of 10 |

- [ ] **Step 7: Stop and report to the user.** If any check fails, do not start Task 2. Return to option 2 in the design. If all pass, get their go-ahead.

---

### Task 2: Project setup and habits

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `src/types.ts`, `src/habits.ts`
- Test: `test/habits.test.ts`

**Interfaces:**
- Produces, in `src/types.ts`:

```ts
export type Side = 'p1' | 'p2';
export type ActionKind = 'attack' | 'setup' | 'hazard-set' | 'hazard-removal' | 'status' | 'switch';
export interface Action { kind: ActionKind; label: string; tera: boolean }
export interface GradedTurn {
  turn: number;
  winChance: number;   // 0 to 100, the player's, before the turn
  played: Action;
  best: Action;
  lost: number;        // points given up
  mistake: boolean;    // the engine's final verdict, after its own leniency
}
export interface GradedGame {
  id: string;
  opponent: string;
  result: 'win' | 'loss' | 'tie';
  turns: GradedTurn[];
  notRebuilt: number[];   // turns the engine could not rebuild or grade
  noChoice: number[];     // turns where the player's choice never showed
  luck: number | null;    // points, positive means luck favoured the player
  teamKnown: boolean;
  gradedWith: string;
}
```

- Produces, in `src/habits.ts`:

```ts
export type HabitId = 'tera-early' | 'tera-late' | 'skipped-removal' | 'skipped-hazards'
  | 'bad-setup' | 'missed-setup' | 'stayed-in' | 'over-switched';
export type MistakeId = HabitId | 'wrong-attack' | 'other';
export interface Example { gameId: string; gameNumber: number; opponent: string; turn: number; lost: number; played: string; best: string }
export interface MistakeStats {
  id: MistakeId; count: number; games: number; totalLost: number; averageLost: number;
  perWin: number | null; perLoss: number | null;   // null when there are no such games
  examples: Example[];                             // the 3 most costly
}
export interface HabitReport {
  habits: MistakeStats[];      // in at least 3 games, most total points first
  unranked: MistakeStats[];    // 'wrong-attack' and 'other'
  games: { total: number; wins: number; losses: number; ties: number };
  turnsGraded: number;
  turnsTotal: number;          // graded plus notRebuilt; noChoice is left out
  luckLosses: number;
  smallSample: boolean;        // fewer than 15 games
}
export function classify(turn: GradedTurn): MistakeId | null;
export function findHabits(games: GradedGame[]): HabitReport;
```

- [ ] **Step 1: Set up the project.** `package.json` has `"type": "module"`, `"private": true`, and scripts `test` (`node --test "test/**/*.test.ts"`), `check` (`tsc --noEmit`) and `report` (`node src/cli.ts`). Dev dependencies are `typescript` and `@types/node`. `tsconfig.json` uses `strict`, `module` and `moduleResolution` `nodenext`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `noEmit` and `skipLibCheck`. `.gitignore` lists the five folders from Global Constraints.

- [ ] **Step 2: Write the failing tests** in `test/habits.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, findHabits } from '../src/habits.ts';
import type { Action, ActionKind, GradedGame, GradedTurn } from '../src/types.ts';

const act = (kind: ActionKind, tera = false): Action => ({ kind, label: kind, tera });
const turn = (played: Action, best: Action, lost = 10, mistake = true): GradedTurn =>
  ({ turn: 1, winChance: 50, played, best, lost, mistake });
const game = (id: string, result: GradedGame['result'], turns: GradedTurn[], luck: number | null = 0): GradedGame =>
  ({ id, opponent: 'Rival', result, turns, notRebuilt: [], noChoice: [], luck, teamKnown: true, gradedWith: 'test' });
const stay = (lost = 10) => turn(act('attack'), act('switch'), lost);

const table: [string, Action, Action, string][] = [
  ['Tera too early', act('attack', true), act('attack'), 'tera-early'],
  ['Tera held too long', act('attack'), act('attack', true), 'tera-late'],
  ['removal skipped', act('attack'), act('hazard-removal'), 'skipped-removal'],
  ['hazards skipped', act('switch'), act('hazard-set'), 'skipped-hazards'],
  ['setup at the wrong time, attack wanted', act('setup'), act('attack'), 'bad-setup'],
  ['setup at the wrong time, switch wanted', act('setup'), act('switch'), 'bad-setup'],
  ['setup missed', act('attack'), act('setup'), 'missed-setup'],
  ['stayed in', act('attack'), act('switch'), 'stayed-in'],
  ['switched too much', act('switch'), act('attack'), 'over-switched'],
  ['wrong attack', act('attack'), act('attack'), 'wrong-attack'],
  ['nothing fits', act('status'), act('attack'), 'other'],
  ['Tera comes before switching', act('attack', true), act('switch'), 'tera-early'],
  ['hazards come before setup', act('setup'), act('hazard-removal'), 'skipped-removal'],
];
for (const [name, played, best, expected] of table) {
  test(`classify: ${name}`, () => assert.equal(classify(turn(played, best)), expected));
}

test('a turn the engine did not call a mistake is ignored', () => {
  assert.equal(classify(turn(act('attack'), act('switch'), 9, false)), null);
});

test('a habit needs three different games', () => {
  const two = [game('a', 'loss', [stay(), stay(), stay()]), game('b', 'loss', [stay()])];
  assert.deepEqual(findHabits(two).habits, []);
  assert.equal(findHabits([...two, game('c', 'win', [stay()])]).habits[0].id, 'stayed-in');
});

test('habits rank by total points and keep the three worst examples', () => {
  const tera = turn(act('attack', true), act('attack'), 30);
  const games = ['a', 'b', 'c', 'd'].map((id, i) => game(id, 'loss', [stay(5 + i), tera]));
  const report = findHabits(games);
  assert.deepEqual(report.habits.map(h => h.id), ['tera-early', 'stayed-in']);
  assert.deepEqual(report.habits[1].examples.map(e => e.lost), [8, 7, 6]);
  assert.equal(report.habits[0].averageLost, 30);
});

test('wrong attacks never enter the ranking', () => {
  const wrong = turn(act('attack'), act('attack'), 40);
  const report = findHabits(['a', 'b', 'c'].map(id => game(id, 'loss', [wrong])));
  assert.deepEqual(report.habits, []);
  assert.equal(report.unranked.find(m => m.id === 'wrong-attack')?.count, 3);
});

test('rates are null when there are no wins or no losses', () => {
  const report = findHabits(['a', 'b', 'c'].map(id => game(id, 'win', [stay()])));
  assert.equal(report.habits[0].perWin, 1);
  assert.equal(report.habits[0].perLoss, null);
});

test('a loss is mostly luck when bad luck cost more than the mistakes did', () => {
  const report = findHabits([
    game('unlucky', 'loss', [stay(10)], -25),
    game('own fault', 'loss', [stay(30)], -25),
    game('unknown', 'loss', [], null),
    game('won anyway', 'win', [], -25),
  ]);
  assert.equal(report.luckLosses, 1);
});

test('counts turns and warns under 15 games', () => {
  const g = { ...game('a', 'win', [stay()]), notRebuilt: [2], noChoice: [3] };
  const report = findHabits([g]);
  assert.deepEqual([report.turnsGraded, report.turnsTotal, report.smallSample], [1, 2, true]);
  assert.equal(findHabits(Array.from({ length: 15 }, (_, i) => game(`${i}`, 'win', []))).smallSample, false);
});
```

- [ ] **Step 3: Run `npm install`, then `npm test`.** Expected: FAIL, `src/habits.ts` not found.
- [ ] **Step 4: Implement `src/types.ts` and `src/habits.ts`.** `classify` checks in this order: Tera, hazards, setup, switching, then `wrong-attack` when both are attacks, then `other`. `gameNumber` is the game's position in the input, from 1.
- [ ] **Step 5: Run `npm test` and `npm run check`.** Expected: all pass, no type errors.
- [ ] **Step 6: Commit** as `Add project setup and habit detection`.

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

### Task 4: Teams and usage stats

**Files:**
- Create: `src/teams.ts`, `src/usage.ts`, `THIRD_PARTY_NOTICES.md`
- Test: `test/teams.test.ts`, `test/usage.test.ts`, `test/fixtures/usage-small.json`

**Interfaces:**
- Consumes: `FetchJson` from `src/fetch.ts`.
- Produces:

```ts
export function loadTeams(dir: string): Promise<string[]>;            // one Showdown export per .txt file
export function teamFor(log: string, side: Side, teams: string[]): string | null;
export function loadUsage(options: { file: string; fetchJson: FetchJson }):
  Promise<{ stats: SmogonUsageStats | null; notice: string | null }>;  // SmogonUsageStats from replay-core
```

- [ ] **Step 1: Write the failing tests:**

| Test | Assertion |
|---|---|
| `matches a team by its six species` | order does not matter; one different species gives `null` |
| `hidden forms still match` | preview line `\|poke\|p1\|Urshifu-*, M\|` matches a team with `Urshifu-Rapid-Strike` |
| `no teams folder is fine` | `loadTeams` on a missing folder gives `[]` |
| `usage stats are read` | from the fixture, the first listed Pokémon's top move and item come out as the file gives them |
| `usage stats download once` | the second `loadUsage` call never calls `fetchJson` |
| `usage site is down` | with nothing saved, `stats` is `null` and `notice` starts with `Could not load usage stats` |

- [ ] **Step 2: Run `npm test`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement both files.** Stats come from `https://data.pkmn.cc/stats/gen9ou.json`, falling back to `https://pkmn.github.io/smogon/data/stats/gen9ou.json`. The reader for that file is not in the engine package. Adapt `parseSmogonChaosStats` from PS Dashboard's `src/lib/smogon/stats-parse.ts`, with a comment naming the source, and put PS Dashboard's full MIT notice in `THIRD_PARTY_NOTICES.md`. The fixture is three Pokémon cut from the real file. Saved stats are kept until the file is deleted, so grades stay comparable between runs.
- [ ] **Step 4: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 5: Commit** as `Add team matching and usage stats`.

---

### Task 5: Grade one game

**Files:**
- Create: `src/engine/action-kind.ts`, `src/engine/grade-game.ts`
- Test: `test/action-kind.test.ts`, `test/grade-game.test.ts`, `test/fixtures/short-game.json`

**Interfaces:**
- Consumes: types from `src/types.ts`; `teamFor` output as `teamText`; `loadUsage` stats.
- Produces:

```ts
export function moveKind(moveId: string, hazardsOnOwnSide: boolean): ActionKind;
export function gradeGame(input: {
  replay: ReplayData; side: Side; teamText: string | null; usage: SmogonUsageStats | null; gradedWith: string;
}): Promise<GradedGame>;
```

- [ ] **Step 1: Write the failing `moveKind` tests:**

```ts
const cases: [string, boolean, ActionKind][] = [
  ['earthquake', false, 'attack'],
  ['stealthrock', false, 'hazard-set'], ['spikes', false, 'hazard-set'],
  ['toxicspikes', false, 'hazard-set'], ['stickyweb', false, 'hazard-set'],
  ['ceaselessedge', false, 'hazard-set'], ['stoneaxe', false, 'hazard-set'],
  ['rapidspin', true, 'hazard-removal'], ['rapidspin', false, 'attack'],
  ['mortalspin', true, 'hazard-removal'], ['mortalspin', false, 'attack'],
  ['defog', true, 'hazard-removal'], ['defog', false, 'status'],
  ['tidyup', true, 'hazard-removal'], ['tidyup', false, 'setup'],
  ['courtchange', true, 'hazard-removal'],
  ['swordsdance', false, 'setup'], ['bellydrum', false, 'setup'], ['shellsmash', false, 'setup'],
  ['recover', false, 'status'], ['willowisp', false, 'status'],
];
```

- [ ] **Step 2: Implement `moveKind`.** Hazard moves are fixed lists, as in the tests. Setup is any status move that raises the user's own stats in `@pkmn/dex`, plus a fixed list for moves whose boosts are in code, such as Belly Drum. Run `npm test`. Expected: these pass.

- [ ] **Step 3: Make the fixture.** Take one short public Gen 9 OU replay (8 to 15 turns) that includes a turn where one side could not move. Replace both names with `PlayerOne` and `PlayerTwo` everywhere in the file, and remove chat and join lines.

- [ ] **Step 4: Write the failing `gradeGame` tests** on the fixture. Grade it once for each side and share the results between tests:

| Test | Assertion |
|---|---|
| `every turn is accounted for once` | turns in `turns`, `notRebuilt` and `noChoice` together are exactly 1 to the last turn, with no repeats |
| `most turns are graded` | `notRebuilt` is at most 10% of the turns |
| `the two sides mirror each other` | on any shared turn, both sides' `winChance` add up to 100, within 1 |
| `numbers are sane` | `winChance` is 0 to 100, `lost` is 0 or more, and `lost` is at least 5 whenever `mistake` is true |
| `a turn the player could not act on is not a mistake` | that turn is in `noChoice` and not in `turns` |
| `result and opponent come from the player's side` | one side is `win`, the other `loss`; opponents are `PlayerTwo` and `PlayerOne` |
| `luck is opposite for the two sides` | both are numbers and add up to 0, within 0.1 |

- [ ] **Step 5: Implement `gradeGame`** following the six steps proven in Task 1, then:
  - `mistake` is true when the engine's `tier` is set on the player's side, `regret` is at least 0.1, and `riskPaidOff` is not set. `lost` is `regret * 50`.
  - A turn goes to `noChoice` when `played` is null because nothing was chosen, or `neverActed` or `prevented` is set, or `choiceCount` is 1.
  - A turn goes to `notRebuilt` when no position was captured or the search threw an error.
  - `luck` comes from `buildGameReport`: `diceAnchorTotal` if present, otherwise `chanceTotal`, times 50, with the sign flipped for `p2`. It is `null` when under three turns were graded.
  - Hazards on the player's side come from the snapshot's `sideConditions`.
- [ ] **Step 6: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 7: Commit** as `Grade a whole game with PS Dashboard's engine`.

---

### Task 6: Grade many games

**Files:**
- Create: `src/grade-all.ts`, `src/engine/worker.ts`
- Test: `test/grade-all.test.ts`

**Interfaces:**
- Consumes: `gradeGame`, `teamFor`, `sideOf`.
- Produces:

```ts
export type GradeJob = Parameters<typeof gradeGame>[0];
export interface GradeRun { graded: GradedGame[]; failed: { id: string; reason: string }[] }
export function gradedWithTag(teamText: string | null): string;   // engine version, 'auto', and a short hash of the team
export function gradeAll(options: {
  games: ReplayData[]; user: string; teams: string[]; usage: SmogonUsageStats | null; dir: string;
  workers?: number;                                    // default: processor cores minus 1, at least 1
  grade?: (job: GradeJob) => Promise<GradedGame>;      // default: run in worker threads
  onProgress?: (done: number, total: number, id: string) => void;
}): Promise<GradeRun>;
```

- [ ] **Step 1: Write the failing tests**, passing a fake `grade`:

| Test | Assertion |
|---|---|
| `results keep the order of the games` | even when the first game finishes last |
| `saved games are not graded again` | a second run never calls `grade` |
| `a changed team grades the game again` | same game, edited team text: `grade` is called |
| `a half-written save is graded again` | `<dir>/<id>.json` contains `{"id":`; no error, `grade` is called, and the file is valid afterwards |
| `one bad game does not stop the rest` | `grade` throws for the second of three; `graded` has two and `failed` has its id and message |
| `never runs more than the worker limit` | with `workers: 2`, no more than 2 run at once |

- [ ] **Step 2: Run `npm test`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement both files.** Save to a temporary name and rename it when complete, so a stopped run leaves no half file.
- [ ] **Step 4: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 5: Commit** as `Grade many games and resume stopped runs`.

---

### Task 7: The report page

**Files:**
- Create: `src/report.ts`
- Test: `test/report.test.ts`

**Interfaces:**
- Consumes: `HabitReport`, `MistakeStats` from `src/habits.ts`; `GradeRun['failed']`.
- Produces:

```ts
export function renderReport(report: HabitReport, options: {
  user: string; showNames: boolean; publicMode: boolean;
  teamUnknown: number;                               // games graded without the player's team
  notices: string[]; failed: GradeRun['failed'];
}): string;   // a complete HTML page, styles included, no outside files
```

Habit titles, exactly:

| Id | Title |
|---|---|
| `stayed-in` | Stayed in when you should have switched |
| `over-switched` | Switched when you should have stayed in |
| `skipped-removal` | Passed on removing hazards |
| `skipped-hazards` | Passed on setting hazards |
| `bad-setup` | Set up at the wrong time |
| `missed-setup` | Missed a chance to set up |
| `tera-early` | Used Tera too early |
| `tera-late` | Held Tera too long |

- [ ] **Step 1: Check the turn link.** Open `https://replay.pokemonshowdown.com/<id>?turn=5` for a real replay. If it opens at turn 5, use that form. If not, link to the replay and show the turn number in the text.

- [ ] **Step 2: Write the failing tests:**

| Test | Assertion |
|---|---|
| `shows at most three habits` | four habits in, the fourth title is not in the page |
| `opponents are hidden by default` | the opponent's name is absent, `game 12` is present; with `showNames` the name is present |
| `public mode hides names, links and ids` | no opponent name, no `replay.pokemonshowdown.com`, no replay id, including in the list of failed games, even with `showNames` also on |
| `names cannot break the page` | opponent `<img src=x>` appears only as `&lt;img src=x&gt;` |
| `empty groups show a dash` | `perLoss: null` renders `–`; the page never contains `NaN` or `null` |
| `small samples get a warning` | `smallSample` shows `Based on under 15 games, so these patterns may not hold up.` |
| `no habits is a real answer` | with none, shows `No habit showed up in three or more games.` |
| `limits are always stated` | contains the three sentences below |

```
Grades are estimates, because the opponent's sets are partly guessed.
If the engine is wrong the same way every time, that can look like a habit.
Only saved public replays are included, so this may not represent all of your games.
```

- [ ] **Step 3: Run `npm test`.** Expected: the new tests FAIL.
- [ ] **Step 4: Implement `renderReport`** in the order of the design's sketch: summary line, top three habits, unranked totals, luck, notices, failed games, limits. The luck line says `estimated`. It must be readable on a phone and in dark mode.
- [ ] **Step 5: Run `npm test` and `npm run check`, then open a page made from test data** in the browser at phone and desktop widths. Expected: all pass and nothing overflows.
- [ ] **Step 6: Commit** as `Add the report page`.

---

### Task 8: The command, README and sample

**Files:**
- Create: `src/cli.ts`, `docs/sample-report.html`
- Modify: `README.md`
- Test: `test/cli.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: `parseCli(argv: string[]): { user: string; games: number; showNames: boolean; publicMode: boolean }`, which throws an `Error` with a readable message.

- [ ] **Step 1: Write the failing tests:** `--user` is required (message contains `--user`); `--games` defaults to 30; `--games 0`, `-5` and `abc` are rejected (message contains `--games`); `--show-names` and `--public` are off by default.
- [ ] **Step 2: Implement `src/cli.ts`.** It runs fetch, teams, usage, grading, habits and report in turn, prints one progress line per game, writes `report/index.html` and prints its path. With no games found it prints the notice and exits with code 1 without writing a page. Importing the file for tests must not start a run.
- [ ] **Step 3: Run `npm test` and `npm run check`.** Expected: all pass.
- [ ] **Step 4: Run it for real** on the user's username with `--games 30`. Check three habit examples by hand against the replays. Stop the run partway once and confirm it resumes.
- [ ] **Step 5: Update `README.md`:** what it does, how to install and run it, where to put teams, the limits, credit to PS Dashboard's engine by FullLifeGames with a link and what this project adds, and this line: `This is an unofficial fan project. It is not affiliated with Nintendo, The Pokémon Company, Smogon or Pokémon Showdown.`
- [ ] **Step 6: Make `docs/sample-report.html`** with `--public`. Show it to the user, and commit it only after they say yes, since it is built from their games.
- [ ] **Step 7: Commit** as `Add the report command and README`.
