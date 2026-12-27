# showdown-coach: recurring mistakes report

Date: 2026-12-26
Status: approved 2026-12-26. Revised after the [engine trial](../engine-trial.md) and approved again the
same day. Revised on 2026-12-27 after the [habit check](../habit-check.md): the report shows no points.

Items marked **(my call)** were not discussed. They are proposals to correct while reading.

## What it is and why

A tool that reads many of one player's finished Gen 9 OU replays and reports the mistakes that
keep coming back, with example turns and what to try instead.

Existing tools (PS Dashboard, Stockkarp, RotomReview, showdown-game-review) review one game at a
time. In the ones checked on 2026-12-26, none said it tracks repeated mistakes across a player's
games. That is the gap this fills: "you blundered turn 14" helps with one game, "you do this in a
third of your games" helps with all of them.

It should also be good enough to show publicly, for example on LinkedIn.

## What changed after the engine trial

The first design let the engine decide what was a mistake, then sorted those mistakes into habits. In
the trial, five of the eight mistakes it flagged were right and three only partly right, and it could not
judge when to use Tera. So the two jobs are now split:

- **This project's own rules find the habits**, by reading the game log.
- **The engine only prices the turns the rules found.** It never decides what is a habit.

## What changed after the habit check

The design then ranked habits by their average cost in points. On eight games no habit had a clear cost, and the
largest mistake of the three new games was priced as a small gain. The habits themselves were right 23 times out
of 23, and the player agreed with 7 of the 9 costliest turns. So, as the player chose:

- **No points in the report.** Habits are ranked by how often they happen, which is a fact from the log.
- **The engine picks the example turns** and the move suggested for each, without a number.
- **An attack into an immunity is compared with an attack that works**, not with any other action.

## Goals

- Give a username, get a report on the last 30 or so OU games.
- Name the top three habits, how often each happens, how often it ended in a knock-out, and link to
  the exact turns with something to try instead.
- Keep luck separate from mistakes.
- Be clear about which parts are this project's work and which come from the engine.

## Not in the first version

- VGC, Random Battles, other tiers or generations
- A hosted website or browser extension
- A win model of our own (it can replace the engine later)
- Combining several usernames in one report **(my call)**
- A list of single mistakes picked by the engine. The trial showed one grade is too noisy to state as fact.
- Two habits from the first design: "missed a chance to set up" and "used Tera too early". The log alone
  can't show either one, and the engine sees no cost in using Tera early.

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

Option 1 was picked because it leaves the most time for the habit report, which is the new part. After
the trial it borrows from option 3: rules do the finding, and option 1's engine does the pricing.

## What you do and see

```
npm run report -- --user <name> --games 30
```

On Windows, double-clicking `make-report.cmd` does the same: it asks for the username, offers the last one used, and
opens the finished report.

It shows progress per game, then writes one HTML file to open in a browser:

```
Gen 9 OU · 30 games · 14 wins, 16 losses

1. Stayed in against something that beats your Pokémon
   The opposing Pokémon had a type or a move that hits yours hard, and a teammate was safe to bring in.
   41 times in 22 of 30 games. Knocked out that turn 19 times.
   Mostly Iron Valiant (14 times). 1.1 times per win, 1.6 per loss.
   Game 12, turn 8: Iron Valiant against Pecharunt    You: Shadow Ball    Try: switch to Kingambit
   ...

2. Never set hazards
   ...

3. Held Tera while a Pokémon was knocked out
   ...

Also seen: Switched into a weakness (9 times in 7 games)

Luck: 11 crits, misses and lost turns went against you, 8 went your way.
```

The numbers above are invented to show the layout. Each turn links to that turn of the replay on Showdown.

## How it works

Five parts, each usable and testable alone.

**1. Fetch.** Searches public replays by username and format, 51 per page, using the upload time of
the last result to get the next page. Saves each replay to `data/`, so nothing is downloaded twice.
Requests go one at a time with a short pause. Games that end before turn 5 are skipped **(my call)**.

**2. Read.** Turns a game log into plain facts for each turn: which Pokémon were out, their types and
health, which moves had been shown, the hazards, whether Tera was used, what each side did, and who was
knocked out. No engine is involved.

- The player's own teams go in `teams/` as Showdown exports. A team is used when its six species
  match the ones shown at team preview. Without a match, only moves shown in the game are known, the
  Tera habit is skipped for that game, and the report says so.

**3. Find habits.** Our own rules check every turn. They judge by what the player could see at the time.
There are two exceptions: the rules marked with a star need to know how the turn ended, and the hazard rules
look at the rest of the game to see whether it was ever done.

"Beats" means: the opposing Pokémon has a type, or a damaging move it has already shown, that is super
effective. "Safe" means: not beaten by it, and at 25% health or more **(my call)**.

| Habit | Found when | Fix it is compared with |
|---|---|---|
| Stayed in too long | the opposing Pokémon beats yours, a teammate is safe, and you didn't switch, use a move that switches out (such as U-turn), or use Tera | the best switch |
| Switched into a weakness | you chose to switch in a Pokémon that the opposing one beats | the best other action |
| Switched too much | you chose to switch on two turns in a row | the best move |
| Held Tera too long* | a hit knocked out your Pokémon, Tera would have at least halved it, and Tera was never used, or only with your last Pokémon | the same move with Tera |
| Never set hazards | a Pokémon that knows a hazard move was out for two or more turns with none up, and you set none all game | the hazard move |
| Never removed hazards | a Pokémon that knows a removal move was out while hazards were on your side, and you removed none all game | the removal move |
| Set up at the wrong time | you used a boosting move while the opposing Pokémon beat yours | the best action that isn't a boost |
| Attacked into an immunity* | your attack did nothing to a Pokémon that was already out when you chose it | your known attack of another type that the type chart favours most, or the best other action if there is none |

- The Tera and hazard habits count at most once per game, at the first turn they happen.
- One turn can count toward two habits, because each has its own fix.
- Forced switches after a faint are left out. Team preview leads are left out of the first version **(my call)**.
- "Attacked into an immunity" is new, because it is easy to spot and always worth knowing **(my call)**.

A quick try on the five trial games found 31 habit turns. "Stayed in too long" came up 20 times and
"never set hazards" in four of the five games. All four turns behind the trial's clearest habit were found.

**4. Price.** The engine rebuilds only the turns the rules found. For each one it compares what the player
did with the fix.

- Unknown sets are filled the way PS Dashboard's app does it: published Smogon sets, usage stats, and the
  damage seen in the log. An unknown Tera type is the most used one. Both files are saved locally.
- If a habit's fix allows several actions, the engine's normal search picks one. It is then priced
  separately, so a lucky number can't pick itself.
- The price is the fix minus the played move, searched one turn deeper than normal and averaged over 16
  dice rolls. It can be negative, and negative prices are kept.
- It is priced twice: against what the opponent really did, and against what the engine expected them to do.
  The first counts most. It is fair on average, because the opponent chose without knowing the
  player's choice. The second is only a safety check, because the engine guessed replies poorly in the trial.
- "Held Tera too long" is the exception, and the two prices swap roles. Its rule picks turns by the very hit that
  Tera would have softened, so the price against the real reply is hindsight. The price against the expected
  replies counts most, and the other one is the safety check.
- Neither price is shown. They only decide which turns become examples, and whether the fix is suggested.
- A Pokémon knocked out before it could move leaves no move in the log. The engine then guesses the move, for
  either side, so turns that went well and turns that went badly are treated alike.
- A turn that can't be rebuilt still counts toward the habit, but gets no price. A turn where the fix was not
  possible, such as being trapped or locked into a move, is dropped.
- Results are saved per game with the engine version and settings, so a stopped run picks up where
  it left off. Several games run at once, leaving one processor core free **(my call)**.

This is the only part that touches the engine. Another engine can replace it.

**5. Report.** Ranks habits by the number of games they appear in, then by the number of times. Some habits count at
most once per game, so ranking by times alone would always put those last **(my call)**.

- A habit must appear in at least 3 different games to be listed **(my call)**.
- The top three are shown in full, and any others in one line.
- Each habit links to up to 3 example turns. Turns where the fix is worth at least 1 point, and the safety check is
  not below zero, come first, highest first, with the fix as the suggested move. Other turns can fill the rest,
  knock-outs first, without a suggestion **(my call)**.
- The Pokémon it happens to most is named when it makes up a third of the turns or more **(my call)**.
- Under 15 games, the report warns that patterns may not hold up **(my call)**.
- Luck is counted from the log: critical hits, misses, and turns lost to paralysis, freezing or flinching.
  Moves that always crit are left out. No win chance is attached to luck, because the engine's own luck
  number failed the trial.
- Opponents' names are hidden unless `--show-names` is passed **(my call)**. The turn links still
  lead to public replays that show them, so `--public` removes the links and the player's own name as well, for
  screenshots and the sample report.

## Two checks before building the report page

**1. The engine trial (done).** Rebuilding turns and speed passed. The third limit, 7 of 10 flagged
mistakes making sense, was missed. The player chose to continue with the split described above.

**2. Habits on new games (done).** It passed, but the points were dropped for the reasons above.
The rules above were written after seeing the trial games, so they need games
that were not used there. On at least three new full games by the player:

- every habit turn must be a fact: the log shows what the rule says it shows, and
- at least 7 of the 10 most costly habit turns must make sense to the player.

If the first fails, fix the rules. If only the second fails, leave the points out and report how often each
habit happens, which is still useful **(my call)**.

## If something goes wrong

- **No replays found:** say so, and explain that only battles saved as public replays can be read.
- **Showdown or the stats site is down:** use what is saved locally, and say what is missing.
- **One game fails:** record why, carry on, and list it at the end of the report.

## Limits the report must state

- A habit is a pattern in the log, and staying in or switching was sometimes still the right play.
- Suggested moves are the engine's opinion. It partly guesses the opponent's sets, and it has blind spots.
- Suggestions are made knowing what the opponent did that turn.
- Only saved public replays are seen, which may not represent all of the player's games.

## Making it postable

- The README credits PS Dashboard's engine by name with a link, and says what this project adds: the
  habit rules, the pricing method and the report.
- Dependency licences are kept. Both engine packages are MIT, which allows this use as long as the
  licence notice stays with any copy of the code.
- `data/`, `teams/` and generated reports are never committed. One sample report made with
  `--public` is, so visitors can see the result.
- A disclaimer says the project is unofficial and not linked to Nintendo, Smogon or Showdown.

## Testing

- **Read:** one short saved replay, with the facts of chosen turns checked against the log.
- **Habits:** small hand-written turns, at least one that fires each rule and one that must not.
- **Fetch:** saved search results, including paging and an empty result. Tests never use the network.
- **Price:** the same saved replay priced for real, checked for its shape rather than exact numbers.
- **Report:** `--public` output contains no opponent names and no replay links.

## Setup

TypeScript on Node.js 24, which is installed. The engine needs 20 or newer, and 24 runs TypeScript
without a build step. Engine package versions are pinned exactly, because the project is young and
changes often.

## Left to the builder

File layout, test runner, exact wording and styling of the report, and engine search settings, as long as
a game takes 5 minutes or less.
