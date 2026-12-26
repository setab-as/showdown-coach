# showdown-coach

Finds the mistakes you keep making on Pokémon Showdown.

Most replay review tools grade one game at a time. This one is meant to look across
many of your saved replays and show which habits cost you the most, with links to the
turns where they happened.

**Status:** planning. Nothing is built yet. See the [design](docs/specs/2026-12-26-recurring-mistakes-design.md).

## Idea

1. Enter a Showdown username.
2. Pull that player's saved public Gen 9 OU replays.
3. Find habits with this project's own rules, such as staying in against something that beats your Pokémon.
4. Estimate how much win chance each habit costs, using an existing battle engine.
5. Report the habits that repeat, with bad luck (crits, misses, lost turns) counted separately.

## Known limits

- Only battles saved as public replays can be read.
- Costs are estimates, because the opponent's sets are partly hidden.
- Reading many games takes a while. In the [engine trial](docs/engine-trial.md), grading every turn took 30 to 66 seconds per game.

## Credits

The cost estimates will use the engine from [PS Dashboard](https://github.com/FullLifeGames/PSDashboard)
by FullLifeGames (MIT). This project adds the rules that find habits, and the report across many games.

## Related tools

- [PS Dashboard](https://github.com/FullLifeGames/PSDashboard): single-game review with a win graph and blunder labels
- [Stockkarp](https://www.smogon.com/forums/threads/stockkarp-a-vgc-game-review-tool.3789821/): VGC game review
- [RotomReview](https://github.com/AdityaSinghEz/RotomReview): Gen 9 Random Battle review using poke-engine
- [showdown-game-review](https://github.com/Codexee/showdown-game-review): local Gen 9 Random Battle review
