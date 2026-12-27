# Habit check

Date: 2026-12-27

## Question

Do the habit rules and their costs hold up on games that were not used to write them? The
[design](specs/2026-12-26-recurring-mistakes-design.md) asks for this before the report page is built.

## Result

| Check | Limit | Result |
|---|---|---|
| Habit turns that are true to the log | all | **Pass.** 23 of 23 |
| Time per game | 5 minutes or less | **Pass.** 21 to 146 seconds, three games at once |
| Costly turns that make sense to the player | at least 7 of 10 | **Pass, on nine turns.** 7 of 9 |

Only nine turns had a cost above zero, so there was no tenth to judge. The check passes, but the costs have two
problems, described below, that it was not built to catch.

## What was tested

Three full Gen 9 OU games by the player behind the [engine trial](engine-trial.md): 28, 10 and 29 turns, two
losses and a win, all with the same team as before. Every turn was rebuilt.

The replays were downloaded one by one. A later run searched Showdown for a player's replays, found seven usable
games and made the report. A search with more than one page of results (over 50 replays) has still only been tested
with saved search results.

## The costliest turns

Costs are in percentage points of win chance. The last column is the player's own verdict. They are new to the
format, and were told what each move did before judging. "Not picked" means it seemed wrong or they were not sure.

| Game | Turn | Played | Compared with | Cost | Makes sense |
|---|---|---|---|---|---|
| 1 | 9 | Darkrai stayed in on Great Tusk | Switch to Landorus-Therian | 17.3 | Yes |
| 1 | 13 | Iron Valiant stayed in on Pecharunt | Switch to Kingambit | 15.4 | Yes |
| 1 | 17 | Iron Moth stayed in on Clefable | Switch to Kingambit | 7.1 | Yes |
| 1 | 15 | Switched Iron Moth into Clefable | Stealth Rock (Landorus-Therian) | 5.3 | Yes |
| 1 | 16 | Iron Moth stayed in on Clefable | Switch to Kingambit | 4.1 | Yes |
| 3 | 3 | Switched Darkrai into Hatterene | Earth Power (Landorus-Therian) | 3.1 | Not picked |
| 3 | 10 | Switched Ogerpon into Toxapex | Fiery Dance (Iron Moth) | 2.6 | Not picked |
| 1 | 18 | Iron Moth stayed in on Clefable | Switch to Kingambit | 2.6 | Yes |
| 2 | 9 | Ogerpon knocked out without using Tera | Tera Water + Ivy Cudgel | 1.9 | Yes |

Six of the nine come from one game, and four of those from the same four turns against Clefable. That makes this a
weaker test than nine separate turns would be.

## Problem 1: the biggest mistake was missed

On turn 28 of game 3, Darkrai used Psyshock on Kingambit, which is immune to it. Kingambit was the opponent's last
Pokémon. Focus Blast hits 70% of the time, was a sure knockout, and would have moved first.

| Compared with | Cost against the real reply | Cost against the expected reply |
|---|---|---|
| Switch to Ogerpon (picked by the tool) | -5.0 | 5.6 |
| Focus Blast | 72.3 | 0.0 |

The rule found the turn, but its fix was "the best other action". The engine picks that action by the reply it
expects, and the real reply was a different one. So the largest mistake in the three games was priced as a small
gain, and is not in the table above.

## Problem 2: no habit has a clear cost

All eight full games so far, from the trial and this check. The margin is two standard errors.

| Habit | Times | Games | Knocked out that turn | Average cost |
|---|---|---|---|---|
| Stayed in against something that beats your Pokémon | 35 | 7 | 17 | -1.0 ± 4.0 |
| Switched into a weakness | 8 | 4 | 1 | 1.2 ± 3.6 |
| Never set hazards | 4 | 4 | 0 | -1.4 ± 6.4 |
| Held Tera while a Pokémon was knocked out | 4 | 4 | 4 | 1.0 ± 2.4 |

None is clearly above zero, so a report ranked by cost would have an empty top three. More games would narrow the
margins, but the most common habit has 35 turns already and its average is below zero.

## Recommendation

- **Leave points out of the report.** Rank habits by how often they happen, and show how often the Pokémon was
  knocked out that turn. Those are facts from the log, and all 23 were right.
- **Keep the engine for picking examples.** The costliest turns made sense to the player 7 times out of 9, so it can
  choose which turns to link to, with the suggested move and no number.
- **Compare "Attacked into an immunity" with an attack that works**, not with any other action.

The alternative is to build the report as designed, with points shown only for habits whose cost is clear. The
check allows that, but today no habit would have one.

## Decision

Build the report without points, as recommended. The player chose this on 2026-12-27, and the
[design](specs/2026-12-26-recurring-mistakes-design.md) was revised to match.
