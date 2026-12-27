# showdown-coach

Finds the mistakes you keep making in Gen 9 OU on Pokémon Showdown.

It reads your saved replays and writes a one-page report. A review of one game can say that turn 14 was a
mistake. Looking across many games shows what you do again and again, which is the thing worth practising.

![The top of a report. Each habit has a count, a bar for the share of games it happened in, and example turns with a move to try.](docs/sample-report.png)

This is the top of a report on seven real games, with the names left out. To see all of it, download
[the sample page](docs/sample-report.html) and open it in a browser.

## What the report shows

- Your three most repeated habits, ranked by the number of games they appear in. For each: how often it
  happened, how often your Pokémon was knocked out that turn, how often it happens per win and per loss, and
  the Pokémon it mostly happens to, when one stands out.
- Up to three example turns for each, linked to the replay, with another move or switch to try when the engine
  finds a better one.
- Any other habits, in one line. A habit is listed only if it appears in three or more games.
- Luck, counted apart: critical hits, misses and turns lost, for and against you.
- A warning when there are fewer than 15 games, and a note of anything that could not be read.

The habits it looks for:

- Stayed in against something that beats your Pokémon
- Switched into a weakness
- Switched two turns in a row
- Held Tera while a Pokémon was knocked out
- Never set hazards
- Never removed hazards
- Set up in front of something that beats your Pokémon
- Attacked into an immunity

## How it works

1. It downloads your newest public Gen 9 OU replays of finished games that reached turn 5, with usage stats and
   published sets.
2. It checks every turn against its own rules, using only what is in the battle log and your team.
3. A battle engine rebuilds the turns the rules found, guessing the sets that are hidden, and compares what you
   did with the alternative. It picks the example turns and the suggestion. It never decides what is a habit.
4. It adds the games up and writes the page.

## Install and run

You need [Node.js](https://nodejs.org) 24.2 or newer.

On Windows, double-click `make-report.cmd` in the project folder and type your Showdown username. The first time,
it installs what it needs; when the report is ready, it opens in your browser. It reads your newest 30 games.

Anywhere else, or to use the options below, type these in the project folder:

```
npm install
npm run report -- --user <name>
```

Some PowerShell and npm versions drop the `--`. If your options are not picked up, run it directly:

```
node src/cli.ts --user <name>
```

The page is written to `report/index.html`. Open it in a browser.

| Option | What it does |
|---|---|
| `--user <name>` | Your Showdown username. Required. |
| `--games <number>` | How many of your newest games to read. 30 if left out. |
| `--show-names` | Shows your opponents' names beside the example turns. |
| `--public` | Writes `report/public.html`, with no player names and no replay links. |

Only battles saved as public replays can be read, so save your replays and leave them public.

A first run with many games can take 20 minutes or more. You can stop it: games already finished are kept and
are not worked out again.

## Add your teams

Make a folder called `teams` in the project folder. Export each team from Showdown's teambuilder and save it
there as a `.txt` file, one team per file. A game uses the team with the same six Pokémon. If two files have the
same six, the first by file name is used.

Without your team, only the moves shown in a game are known. The Tera habit cannot be checked for that game,
and the hazard habits can be missed.

## Privacy

- Opponents' names are hidden unless you pass `--show-names`. The turn links still lead to public replays that
  show them.
- `--public` also removes your own name and all the links. Use it before sharing a page or a screenshot.
- The page, your teams and the downloaded files stay on your computer, in `report/`, `teams/` and `data/`. Your
  username is sent to Showdown to search for your replays.

## Limits

- A habit is a pattern in your games, not always a mistake. Sometimes staying in or switching was right.
- A suggested move is an engine's opinion. It partly guesses your opponent's sets, it can be wrong, and it is
  made knowing what your opponent did that turn.
- It reads Gen 9 OU only.
- Only saved public replays are seen, which may not be all of your games.
- It takes time. In the [habit check](docs/habit-check.md), a game took 21 to 146 seconds, with three games
  being read at once.

## How it was checked

- [Engine trial](docs/engine-trial.md): the engine rebuilt the turns reliably, but its own verdicts on single
  moves did not meet the limit set for them. So the rules find the habits, and the engine only looks at those turns.
- [Habit check](docs/habit-check.md): on three new games by one player, all 23 habit turns matched the battle
  log. Over eight games, no habit had a reliable average cost in points of win chance, so the report shows no points.

## Credits

The turns are judged with the engine from [PS Dashboard](https://github.com/FullLifeGames/PSDashboard) by
FullLifeGames (MIT). This project adds the rules that find habits, the way their turns are compared, and the
report across many games. Some code is adapted from PS Dashboard. See
[third-party notices](THIRD_PARTY_NOTICES.md).

## Licence

[MIT](LICENSE). The parts adapted from PS Dashboard keep their own notice in
[third-party notices](THIRD_PARTY_NOTICES.md).

## Related tools

- [PS Dashboard](https://github.com/FullLifeGames/PSDashboard): single-game review with a win graph and blunder labels
- [Stockkarp](https://www.smogon.com/forums/threads/stockkarp-a-vgc-game-review-tool.3789821/): VGC game review
- [RotomReview](https://github.com/AdityaSinghEz/RotomReview): Gen 9 Random Battle review using poke-engine
- [showdown-game-review](https://github.com/Codexee/showdown-game-review): local Gen 9 Random Battle review

This is an unofficial fan project. It is not affiliated with Nintendo, The Pokémon Company, Smogon or Pokémon Showdown.
