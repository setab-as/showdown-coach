# showdown-coach: recurring mistakes report

Date: 2026-12-26
Status: approved 2026-12-26

Items marked **(my call)** were not discussed. They are proposals to correct while reading.

## What it is and why

A tool that reads many of one player's finished Gen 9 OU replays and reports the mistakes that
keep coming back, with what each one costs.

Existing tools (PS Dashboard, Stockkarp, RotomReview, showdown-game-review) review one game at a
time. In the ones checked on 2026-12-26, none said it tracks repeated mistakes across a player's
games. That is the gap this fills: "you blundered turn 14" helps with one game, "you do this in a
third of your games" helps with all of them.

It should also be good enough to show publicly, for example on LinkedIn.

## Goals

- Give a username, get a report on the last 30 or so OU games.
- Name the top three habits, what each costs in win chance, and link to the exact turns.
- Keep luck separate from mistakes.
- Be clear about which parts are this project's work and which come from the engine.

## Not in the first version

- VGC, Random Battles, other tiers or generations
- A hosted website or browser extension
- A win model of our own (it can replace the engine later)
- Combining several usernames in one report **(my call)**

## What would make it a failure

- Reporting habits that are really engine noise, so the advice is wrong.
- Being usable during a live game. It only reads finished, saved replays.
- Publishing other players' names or games without meaning to.

## Approaches considered

1. **PS Dashboard's engine, in TypeScript (picked).** It already reads replays, guesses hidden
   sets, rebuilds each turn, and grades the move. The cost is relying on one person's beta project.
2. **poke-engine, in Python.** It powers the Foul Play bot, which peaked at 1879 in Gen 9 OU.
   Replay reading, set guessing and grading would all have to be written here.
3. **No engine, in Python.** Count habits in wins and losses. Simplest, but it can't tell a bad
   play from a good one that didn't work out.

Option 1 was picked because it leaves the most time for the habit report, which is the new part.

## What you do and see

```
npm run report -- --user <name> --games 30
```

It shows progress per game, then writes one HTML file to open in a browser:

```
Gen 9 OU · 30 games · 14 wins, 16 losses · 412 of 437 turns graded

1. Stayed in when you should have switched        -9 pts per time
   17 times in 11 games   wins: 0.4 per game   losses: 0.8 per game
   Worst: game 12 turn 8 (-24)   game 3 turn 15 (-19)   ...

2. Passed on removing hazards                     -6 pts per time
   ...

3. Used Tera too early                            -11 pts per time
   ...

Luck: 3 of your 16 losses were mostly luck.
```

The numbers above are invented to show the layout. "Points" are percentage points of win chance.
Each turn links to that replay on Showdown.

## How it works

Four parts, each usable and testable alone.

**1. Fetch.** Searches public replays by username and format, 51 per page, using the upload time of
the last result to get the next page. Saves each replay to `data/`, so nothing is downloaded twice.
Requests go one at a time with a short pause. Games that end before turn 5 are skipped **(my call)**.

**2. Grade.** For each game, rebuilds every turn, searches it, and records for the player's side:
the move played, the engine's best move, the win chance, and how much the played move gave up.

- The player's own teams go in `teams/` as Showdown exports. A team is used when its six species
  match the ones shown at team preview. Without a match, the player's sets are guessed too, and the
  report says so.
- The opponent's unknown sets are filled from public usage stats, saved locally after the first download.
- A turn the engine can't rebuild is skipped and counted, never guessed.
- Results are saved per game with the engine version and settings, so a stopped run picks up where
  it left off.
- Several games are graded at once, leaving one processor core free **(my call)**.

This is the only part that touches the engine. Everything after it reads our own format, so another
engine can replace it.

**3. Find habits.** Looks at turns where the played move gave up at least 5 points, the level where
PS Dashboard starts calling a move an inaccuracy. It compares the kind of move played with the kind
the engine wanted:

| Habit | Played | Engine wanted |
|---|---|---|
| Stayed in too long | any move | a switch |
| Switched too much | a switch | any move |
| Passed on removing hazards | anything else | Rapid Spin, Defog and similar |
| Passed on setting hazards | anything else | Stealth Rock, Spikes and similar |
| Set up at the wrong time | a stat-boosting move | an attack or a switch |
| Missed a chance to set up | an attack | a stat-boosting move |
| Used Tera too early | a move with Tera | not using Tera |
| Held Tera too long | a move without Tera | a move with Tera |

One turn counts toward one habit only: Tera first, then hazards, then setup, then switching
**(my call)**.

Two kinds of mistake are totalled below the ranking instead of competing for the top three
**(my call)**: picking the wrong attack, which would be common for everyone and says little about
what to change, and "other", for mistakes that fit nothing here. A large "other" total means this
table is missing a habit.

Forced switches after a faint are left out. Team preview leads are left out of the first version **(my call)**.

**4. Report.** Ranks habits by total win chance lost across all games.

- A habit must appear in at least 3 different games to be listed **(my call)**.
- Under 15 graded games, the report warns that patterns may not hold up **(my call)**.
- How often each habit appears in wins and in losses is shown, but does not affect the ranking.
- A loss counts as "mostly luck" when bad luck cost the player more win chance than their own
  mistakes did.
- Opponents' names are hidden unless `--show-names` is passed **(my call)**. The turn links still
  lead to public replays that show them, so `--public` removes the links as well, for screenshots
  and the sample report.

## First step: test the engine before building on it

Grade three of the player's own games with a throwaway script. Continue only if:

- at least 90% of turns can be rebuilt,
- a game takes 5 minutes or less, so 30 games fit in about 2.5 hours even one at a time, and
- the player agrees with at least 7 of the 10 biggest mistakes it flags.

These limits are **my call**. If it fails, stop and return to option 2 before writing the report.

The engine package does report luck and decisions separately (checked in its source while writing
the plan). Its luck figure can include some engine error, so the report calls it an estimate. The
package only grades single turns, so the loop that walks through a whole game is written here.

## If something goes wrong

- **No replays found:** say so, and explain that only battles saved as public replays can be read.
- **Showdown or the stats site is down:** use what is saved locally, and say what is missing.
- **One game fails:** record why, carry on, and list it at the end of the report.

## Limits the report must state

- Grades are estimates. The opponent's sets are partly guessed.
- The engine has blind spots, and if it is wrong the same way every time, that can look like a habit.
- Only saved public replays are seen, which may not represent all of the player's games.

## Making it postable

- The README credits PS Dashboard's engine by name with a link, and says what this project adds.
- Dependency licences are kept. Both engine packages are MIT, which allows this use as long as the
  licence notice stays with any copy of the code.
- `data/`, `teams/` and generated reports are never committed. One sample report made with
  `--public` is, so visitors can see the result.
- A disclaimer says the project is unofficial and not linked to Nintendo, Smogon or Showdown.

## Testing

- **Habits:** small hand-written lists of graded turns, one per row of the table, plus the tie-break
  order and the 3-game minimum.
- **Fetch:** saved search results, including paging and an empty result. Tests never use the network.
- **Grade:** one short saved replay graded for real, checked for its shape rather than exact numbers.
- **Report:** `--public` output contains no opponent names and no replay links.

## Setup

TypeScript on Node.js 24. The engine needs 20 or newer, and 24 runs TypeScript without a build step.
Node.js is not installed on this computer yet. Engine package versions are pinned exactly, because the project is young and changes often.

## Left to the builder

File layout, test runner, exact wording and styling of the report, and engine search settings
within the time limit above.
