# Engine trial

Date: 2026-12-26

## Question

Is PS Dashboard's engine good enough to build the recurring mistakes report on? The
[design](specs/2026-12-26-recurring-mistakes-design.md) set three limits it has to meet.

## Result

| Check | Limit | Result |
|---|---|---|
| Turns rebuilt | at least 90% | **Pass.** 91 of 91 in the player's games, 106 of 106 in three public games |
| Time per game | 5 minutes or less | **Pass.** 30 to 66 seconds, using 8 worker threads |
| Mistakes that make sense | at least 7 of 10 | **Not met.** 5 of 8 are right and 3 are partly right |

The third check is also incomplete. Only eight mistakes were found, not ten, and the player has not yet
given their own verdict on each.

## What was tested

- Five full Gen 9 OU games by one player, 14 to 23 turns each, graded with the player's real team.
  A sixth game (game 3) ended after 3 turns and was left out.
- Three public games by other players, 27 to 51 turns each. Both teams had to be guessed there, so
  they count for speed and rebuilding only.
- Two of the public games were also run on PS Dashboard's own site. With the same settings, the test
  script flagged the same 15 turns with the same moves and win chances, and no others.

Versions: eval-engine 1.2.3, replay-core 1.2.3, @pkmn/sim 0.11.3, @pkmn/smogon 0.6.4,
@smogon/calc 0.12.0, Node.js 24.

## Flagged moves in the player's games

The engine flagged 15 moves. Eight of them also passed a second look: a loss of 5 points of win chance or
more when searched one turn deeper, averaged over 16 dice rolls. Each of the eight was checked against
the game log and a damage calculator. These are not a strong player's verdicts.

| Game | Turn | Played | Engine wanted | Lost | Second look | Verdict |
|---|---|---|---|---|---|---|
| 2 | 2 | Switch to Landorus-Therian | Tera + Energy Ball (Iron Moth) | 7.6 | 8.2 | Partly: good damage, but it spends Tera on turn 2 |
| 2 | 6 | Shadow Ball (Iron Valiant) | Tera + Shadow Ball | 8.1 | 15.2 | Right: Sludge Bomb was a sure knockout without Tera |
| 4 | 6 | Focus Blast (Darkrai) | Tera + Dark Pulse | 5.9 | 5.2 | Right: same damage, but Dark Pulse always hits |
| 4 | 7 | Switch to Kingambit | Tera + Dark Pulse (Darkrai) | 6.8 | 6.8 | Partly: the danger had not been shown yet |
| 5 | 4 | Play Rough (Ogerpon) | Tera + Play Rough | 8.4 | 9.4 | Right: Tera halves the damage from Air Slash |
| 5 | 8 | Switch to Iron Valiant | Tera + Nasty Plot (Darkrai) | 6.3 | 6.8 | Right: Moonblast always knocks Iron Valiant out |
| 5 | 9 | Shadow Ball (Iron Valiant) | Tera + Calm Mind | 6.7 | 14.7 | Right: Tera survives Moonblast |
| 6 | 14 | Sucker Punch (Kingambit) | Swords Dance | 26.6 | 5.9 ± 6.4 | Partly: slightly better, but not the blunder it was called. With 256 rolls the loss is 6.9 ± 1.5 |

## What the trial taught us

- **Build teams the way PS Dashboard does.** With unknown sets filled from usage stats alone, 8 of 11
  flags in the public games were false. They disappeared once the published Smogon sets were added.
- **Never show a grade without a second look.** One "blunder" of 20.7 points came out about 20 points
  the other way one turn deeper.
- **Consider Tera on every turn, but don't trust the engine on when to use it.** By default the search
  ignores Tera in games where nobody used it. With it on, 14 of the 15 flags name a Tera move, because
  the engine sees no cost in using Tera early. Tera itself was worth 5 points or more in only 4 of them.
- **The engine guesses replies poorly.** In 6 of the 13 flags where the opponent's move is known, it gave
  that move no chance at all.
- **Losses shrink when a player is already behind.** A switch into a 4x weakness cost only 3.4 points,
  because the game was at 19%. Habit rules cannot rely on points alone.
- **Judge unused Tera even when the player is knocked out before moving.** Those turns get no grade, but
  the log still shows that Tera was not used. One of them cost about 34 points.
- **Read luck from the log.** The engine's own luck number moved the right way on only 1 of 3 turns
  with a crit or miss.

## The clearest habit

In four of the five games, Iron Valiant used Shadow Ball and was knocked out the same turn by a move it
is weak to. The engine flagged two of the four. The pattern came from reading the logs, so the tool needs
its own habit rules, with the engine estimating the cost.

## Proposed rules for showing a mistake

1. The loss is 5 points or more against both the opponent's real reply and the replies the engine expects.
2. The loss is at least twice its margin of error. If it is not, roll more dice before dropping it.
3. Tera is named only when Tera itself adds 5 points or more, and is reported separately from the move.

On these five games, rules 1 and 2 keep five of the eight mistakes: three right and two partly right. They
also drop one that looks right (game 2, turn 6). The rules were written after seeing these results, so they
need testing on games not used here.

## Recommendation

Continue with this engine, but change its job. Our own rules find the habits in the game log, and the
engine only estimates what each one cost. Single grades are too noisy to show as facts. Test the rules
above on at least three new games before building the report page.

The alternative is poke-engine. It would need its own replay reader and grading, and it would face the same
problem of guessing hidden sets.

## Decision

Go ahead with this engine in the smaller job described above. The third limit was not met as written, and
the player chose to continue on 2026-12-26.

The [design](specs/2026-12-26-recurring-mistakes-design.md) was revised to match. It shows no single mistakes
picked by the engine, so the rules above are not used as they stand. It keeps their two ideas, checking against
both kinds of reply and against the margin of error, and applies them to the average cost of a habit.
