# showdown-coach

Finds the mistakes you keep making on Pokémon Showdown.

Most replay review tools grade one game at a time. This one is meant to look across
many of your saved replays and show which habits cost you the most, with links to the
turns where they happened.

**Status:** planning. Nothing is built yet. See the [design](docs/superpowers/specs/2026-12-26-recurring-mistakes-design.md).

## Idea

1. Enter a Showdown username.
2. Pull that player's saved public Gen 9 OU replays.
3. Score each turn with an existing battle engine.
4. Report the habits that repeat and roughly how much win chance each one costs.
5. Count games lost to luck (crits, misses) separately from mistakes.

## Known limits

- Only battles saved as public replays can be read.
- Scores are estimates, because the opponent's sets are partly hidden.
- Scoring many games is slow, so it will need to run in the background.

## Credits

Turn grading will use the engine from [PS Dashboard](https://github.com/FullLifeGames/PSDashboard)
by FullLifeGames (MIT). This project adds the part that finds patterns across games.

## Related tools

- [PS Dashboard](https://github.com/FullLifeGames/PSDashboard): single-game review with a win graph and blunder labels
- [Stockkarp](https://www.smogon.com/forums/threads/stockkarp-a-vgc-game-review-tool.3789821/): VGC game review
- [RotomReview](https://github.com/AdityaSinghEz/RotomReview): Gen 9 Random Battle review using poke-engine
- [showdown-game-review](https://github.com/Codexee/showdown-game-review): local Gen 9 Random Battle review
