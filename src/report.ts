import { SAFE_ID } from './files.ts';
import type { PriceRun } from './price-all.ts';
import type { Example, HabitReport, HabitStats } from './summary.ts';
import type { HabitId, LuckCount } from './types.ts';

const HABITS: Record<HabitId, { title: string; explanation: string }> = {
  'stayed-in': {
    title: 'Stayed in against something that beats your Pokémon',
    explanation: 'The opposing Pokémon had a type or a move that hits yours hard, and a teammate was safe to bring in.',
  },
  'bad-switch-in': {
    title: 'Switched into a weakness',
    explanation: 'You brought in a Pokémon that the opposing one hits hard.',
  },
  'over-switched': {
    title: 'Switched two turns in a row',
    explanation: 'You chose to switch right after switching.',
  },
  'tera-held': {
    title: 'Held Tera while a Pokémon was knocked out',
    explanation: 'Tera would have at least halved the hit that knocked it out.',
  },
  'skipped-hazards': {
    title: 'Never set hazards',
    explanation: 'A Pokémon that knows a hazard move was out for two or more turns, and you set none all game.',
  },
  'skipped-removal': {
    title: 'Never removed hazards',
    explanation: 'A Pokémon that can clear hazards was out while they were on your side, and you cleared none all game.',
  },
  'bad-setup': {
    title: 'Set up in front of something that beats your Pokémon',
    explanation: 'You used a boosting move while the opposing Pokémon could hit yours hard.',
  },
  'hit-immunity': {
    title: 'Attacked into an immunity',
    explanation: 'Your attack did nothing to a Pokémon that was already out.',
  },
};

const LIMITS = [
  'A habit is a pattern in your games. Sometimes it was still the right play.',
  "Suggested moves are an engine's opinion. It partly guesses your opponent's sets, and it can be wrong.",
  'Suggestions are made knowing what your opponent did that turn, which you could not know.',
  'Only saved public replays are included, so this may not represent all of your games.',
];

const SHOWN_IN_FULL = 3;

// Drawn from Showdown itself: turns look like its battle log, and the bars like its HP bars.
const STYLE = `
:root {
  color-scheme: light dark;
  --field: #d5e0ea; --panel: #ffffff; --ink: #1b2433; --quiet: #4b586b; --edge: #a9b9c9; --turn: #e4ebf2;
  --you: #2456a8; --try: #17692e; --hit: #cf3b3b; --left: #45a857; --warn: #fff0b8; --warn-ink: #4f3c00;
}
@media (prefers-color-scheme: dark) {
  :root {
    --field: #1c2735; --panel: #131c27; --ink: #e6ecf4; --quiet: #a8b6c8; --edge: #3d4f65; --turn: #26364a;
    --you: #8db8f7; --try: #82d592; --hit: #d95050; --left: #3c8f4c; --warn: #4a3d10; --warn-ink: #ffe9a3;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0; background: var(--field); color: var(--ink); overflow-wrap: anywhere;
  font: 0.875rem/1.6 Verdana, Geneva, "DejaVu Sans", sans-serif;
}
header { background: #2d4a78; color: #ffffff; padding: 1.1rem max(1rem, (100% - 62rem) / 2); }
main, footer { width: min(62rem, 100% - 2rem); margin-inline: auto; }
h1, h2 { margin: 0; line-height: 1.35; }
h1 { font-size: 1.375rem; }
h2 { font-size: 1rem; }
p { margin: 0 0 0.5rem; }
.summary { margin-bottom: 0; }
.warning {
  margin-top: 0.75rem; padding: 0.35rem 0.6rem; border-radius: 3px; background: var(--warn); color: var(--warn-ink);
}
a { color: inherit; }
a:focus-visible { outline: 2px solid var(--you); outline-offset: 2px; }
.habits { list-style: none; margin: 1.25rem auto; padding: 0; counter-reset: habit; }
.habits > li {
  display: grid; grid-template-columns: 19rem minmax(0, 1fr); margin-bottom: 1rem;
  border: 1px solid var(--edge); border-radius: 4px; overflow: hidden; background: var(--panel); counter-increment: habit;
}
.facts { padding: 0.9rem 1rem; }
.habit { margin-bottom: 0.4rem; }
.habit::before { content: counter(habit) ". "; }
.why { color: var(--quiet); }
.bar {
  height: 0.75rem; margin: 0.9rem 0 0.5rem; border: 1px solid var(--ink); border-radius: 3px;
  overflow: hidden; background: var(--left);
}
.bar span { display: block; height: 100%; background: var(--hit); }
.turns { list-style: none; margin: 0; padding: 0 0 0.5rem; border-left: 1px solid var(--edge); }
.turns p { margin: 0; padding: 0.1rem 0.8rem; }
.turns .turn { margin: 0 0 0.25rem; padding-block: 0.25rem; background: var(--turn); }
.turns li + li { margin-top: 0.6rem; }
.you b { color: var(--you); }
.try b { color: var(--try); }
.none, .rest, .limits { padding: 0.9rem 1rem; border: 1px solid var(--edge); border-radius: 4px; background: var(--panel); }
.none { margin: 1.25rem 0 1rem; }
.rest p:last-child { margin-bottom: 0; }
.limits { margin-block: 1rem 2rem; }
.limits ul, .rest ul { margin: 0.4rem 0 0; padding-left: 1.2rem; }
@media (max-width: 44rem) {
  .habits > li { grid-template-columns: minmax(0, 1fr); }
  .turns { border-left: 0; }
}
`;

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** For any value that is not one of our own constants, in text or in an attribute. */
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ENTITIES[character]!);

const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const rate = (value: number | null) => value === null ? '–' : value.toFixed(1);

/** The turn's name, linked to that turn of the replay when the report may show it and the id is safe in a link. */
function turnName({ gameId, gameNumber, turn }: Example, publicMode: boolean): string {
  const name = `Game ${gameNumber}, turn ${turn}`;
  if (publicMode || !SAFE_ID.test(gameId)) return name;
  const address = `https://replay.pokemonshowdown.com/${gameId}?turn=${turn}`;
  return `<a href="${address}" target="_blank" rel="noopener noreferrer">${name}</a>`;
}

function exampleItem(example: Example, showNames: boolean, publicMode: boolean): string {
  const opponent = showNames && !publicMode
    ? ` <span class="opponent">(playing ${escapeHtml(example.opponent)})</span>` : '';
  const suggestion = example.suggestion === null ? '' : `\n<p class="try"><b>Try:</b> ${escapeHtml(example.suggestion)}</p>`;
  return `<li>
<p class="turn">${turnName(example, publicMode)}: ${escapeHtml(example.pokemon)} against ${escapeHtml(example.versus)}${opponent}</p>
<p class="you"><b>You:</b> ${escapeHtml(example.played)}</p>${suggestion}
</li>`;
}

function habitItem(habit: HabitStats, totalGames: number, showNames: boolean, publicMode: boolean): string {
  const { title, explanation } = HABITS[habit.id];
  const knockedOut = habit.knockedOut ? ` Knocked out that turn ${counted(habit.knockedOut, 'time')}.` : '';
  const mostly = habit.mostly
    ? `Mostly ${escapeHtml(habit.mostly.pokemon)} (${counted(habit.mostly.count, 'time')}). ` : '';
  // A rate is written with a decimal, such as "1.0 times", so it always takes the plural.
  const rates = `${rate(habit.perWin)} times per win, ${rate(habit.perLoss)} per loss.`;
  // The red part is the share of games with the habit. The line under it says the same in words.
  const share = Math.round(100 * habit.games / totalGames);
  return `<li>
<div class="facts">
<h2 class="habit">${title}</h2>
<p class="why">${explanation}</p>
<div class="bar" aria-hidden="true"><span style="width: ${share}%"></span></div>
<p>${counted(habit.count, 'time')} in ${habit.games} of ${counted(totalGames, 'game')}.${knockedOut}</p>
<p>${mostly}${rates}</p>
</div>
<ul class="turns">
${habit.examples.map(example => exampleItem(example, showNames, publicMode)).join('\n')}
</ul>
</li>`;
}

function luckLine({ against, inFavour }: HabitReport['luck']): string {
  const total = ({ crits, misses, lostTurns }: LuckCount) => crits + misses + lostTurns;
  const bad = total(against);
  const events = bad === 1 ? 'crit, miss or lost turn' : 'crits, misses and lost turns';
  return `Luck: ${bad} ${events} went against you, ${total(inFavour)} went your way.`;
}

function failedGames(failed: PriceRun['failed'], publicMode: boolean): string {
  if (!failed.length) return '';
  // A reason can hold a name, so a public report only counts them.
  if (publicMode) return `<p>${counted(failed.length, 'game')} could not be read.</p>`;
  return `<h2>Games that could not be read</h2>
<ul>
${failed.map(({ id, reason }) => `<li>${escapeHtml(id)}: ${escapeHtml(reason)}</li>`).join('\n')}
</ul>`;
}

/** The report as one HTML page that needs nothing else. A public one names no player and links to no replay. */
export function renderReport(report: HabitReport, { user, showNames, publicMode, teamUnknown, notices, failed }: {
  user: string; showNames: boolean; publicMode: boolean;
  teamUnknown: number;                               // games read without the player's team
  notices: string[]; failed: PriceRun['failed'];
}): string {
  const { habits, games, notRebuilt } = report;
  const heading = publicMode ? 'Habits to work on' : `Habits to work on, ${escapeHtml(user)}`;
  const summary = `Gen 9 OU, ${counted(games.total, 'game')}: ${
    [counted(games.wins, 'win'), counted(games.losses, 'loss', 'losses'),
      ...(games.ties ? [counted(games.ties, 'tie')] : [])].join(', ')}`;

  const full = habits.slice(0, SHOWN_IN_FULL);
  const others = habits.slice(SHOWN_IN_FULL).map(habit =>
    `${HABITS[habit.id].title} (${counted(habit.count, 'time')} in ${counted(habit.games, 'game')})`);

  const gaps = [...notices.map(escapeHtml)];
  if (teamUnknown > 0) {
    gaps.push(`${counted(teamUnknown, 'game was', 'games were')} read without your team, `
      + 'so some habits could not be checked there.');
  }
  if (notRebuilt > 0) {
    gaps.push(`${counted(notRebuilt, 'turn')} could not be set up in the engine, `
      + `so ${notRebuilt === 1 ? 'it has' : 'they have'} no suggested move.`);
  }

  const body = [
    `<header>
<h1>${heading}</h1>
<p class="summary">${summary}</p>${report.smallSample
    ? '\n<p class="warning">Based on under 15 games, so these patterns may not hold up.</p>' : ''}
</header>`,
    '<main>',
    full.length
      ? `<ol class="habits" role="list">
${full.map(habit => habitItem(habit, games.total, showNames, publicMode)).join('\n')}
</ol>`
      : '<p class="none">No habit showed up in three or more games.</p>',
    '<div class="rest">',
    others.length ? `<p>Also seen: ${others.join('; ')}</p>` : '',
    `<p>${luckLine(report.luck)}</p>`,
    ...gaps.map(gap => `<p>${gap}</p>`),
    failedGames(failed, publicMode),
    '</div>',
    '</main>',
    `<footer class="limits">
<h2>Before you act on this</h2>
<ul>
${LIMITS.map(limit => `<li>${limit}</li>`).join('\n')}
</ul>
</footer>`,
  ].filter(Boolean).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
}
