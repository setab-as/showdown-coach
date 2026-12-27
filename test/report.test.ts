import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { renderReport } from '../src/report.ts';
import type { Example, HabitReport, HabitStats } from '../src/summary.ts';
import type { HabitId } from '../src/types.ts';

const example = (extra: Partial<Example> = {}): Example => ({
  gameId: 'gen9ou-1', gameNumber: 12, opponent: 'PlayerTwo', turn: 8,
  pokemon: 'Iron Valiant', versus: 'Pecharunt',
  played: 'Shadow Ball', suggestion: 'switch to Kingambit', ...extra,
});

const habit = (id: HabitId, extra: Partial<HabitStats> = {}): HabitStats => ({
  id, count: 41, games: 22, knockedOut: 19, mostly: { pokemon: 'Iron Valiant', count: 14 },
  perWin: 1.1, perLoss: 1.6, examples: [example()], ...extra,
});

const noLuck = () => ({ crits: 0, misses: 0, lostTurns: 0 });

const report = (extra: Partial<HabitReport> = {}): HabitReport => ({
  habits: [habit('stayed-in')], games: { total: 30, wins: 14, losses: 16, ties: 0 },
  luck: { against: noLuck(), inFavour: noLuck() }, notRebuilt: 0, smallSample: false, ...extra,
});

type Options = Parameters<typeof renderReport>[1];
const render = (extra: Partial<HabitReport> = {}, options: Partial<Options> = {}) => renderReport(report(extra), {
  user: 'PlayerOne', showNames: false, publicMode: false, teamUnknown: 0, notices: [], failed: [], ...options,
});

/** What a reader sees: no styles, no tags, one space between words. */
const text = (html: string) => html.replace(/<(style|title)>[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, ' ')
  .replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim();

const four = [habit('stayed-in'), habit('skipped-hazards'), habit('tera-held'),
  habit('bad-switch-in', { count: 9, games: 7, examples: [example({ turn: 99 })] })];

describe('renderReport', () => {
  test('is a complete page with no scripts and no outside files', () => {
    const html = render();
    assert.match(html, /^<!DOCTYPE html>\n<html lang="en">/);
    for (const part of ['<meta charset="utf-8">', 'name="viewport"', '<title>', '<style>', '<h1>', 'prefers-color-scheme']) {
      assert.ok(html.includes(part), part);
    }
    assert.doesNotMatch(html, /<script|<link|<img|<iframe|src=|url\(|@import/);
  });

  test('starts with the games and their results', () => {
    assert.match(text(render()), /Gen 9 OU · 30 games · 14 wins, 16 losses/);
    assert.match(text(render({ games: { total: 3, wins: 1, losses: 1, ties: 1 } })),
      /Gen 9 OU · 3 games · 1 win, 1 loss, 1 tie/);
  });

  test('a habit is shown with its title, explanation, numbers and example', () => {
    assert.ok(text(render()).includes(
      'Stayed in against something that beats your Pokémon '
      + 'The opposing Pokémon had a type or a move that hits yours hard, and a teammate was safe to bring in. '
      + '41 times in 22 of 30 games. Knocked out that turn 19 times. '
      + 'Mostly Iron Valiant (14 times). 1.1 times per win, 1.6 per loss. '
      + 'Game 12, turn 8: Iron Valiant against Pecharunt You: Shadow Ball Try: switch to Kingambit'), text(render()));
  });

  test('every habit has its own title and explanation', () => {
    const expected: [HabitId, string, string][] = [
      ['stayed-in', 'Stayed in against something that beats your Pokémon',
        'The opposing Pokémon had a type or a move that hits yours hard, and a teammate was safe to bring in.'],
      ['bad-switch-in', 'Switched into a weakness', 'You brought in a Pokémon that the opposing one hits hard.'],
      ['over-switched', 'Switched two turns in a row', 'You chose to switch right after switching.'],
      ['tera-held', 'Held Tera while a Pokémon was knocked out',
        'Tera would have at least halved the hit that knocked it out.'],
      ['skipped-hazards', 'Never set hazards',
        'A Pokémon that knows a hazard move was out for two or more turns, and you set none all game.'],
      ['skipped-removal', 'Never removed hazards',
        'A Pokémon that can clear hazards was out while they were on your side, and you cleared none all game.'],
      ['bad-setup', 'Set up in front of something that beats your Pokémon',
        'You used a boosting move while the opposing Pokémon could hit yours hard.'],
      ['hit-immunity', 'Attacked into an immunity', 'Your attack did nothing to a Pokémon that was already out.'],
    ];
    for (const [id, title, explanation] of expected) {
      assert.ok(text(render({ habits: [habit(id)] })).includes(`${title} ${explanation}`), id);
    }
  });

  test('a habit that never ended in a knock-out or has no usual Pokémon says neither', () => {
    const page = text(render({ habits: [habit('stayed-in', { knockedOut: 0, mostly: null })] }));
    assert.doesNotMatch(page, /Knocked out that turn|Mostly/);
  });

  test('shows three habits in full and the rest in one line', () => {
    const html = render({ habits: four });
    assert.equal(html.match(/<h2 class="habit">/g)!.length, 3);
    assert.match(text(html), /Also seen: Switched into a weakness \(9 times in 7 games\)/);
    assert.equal(text(html).split('Switched into a weakness').length, 2);
    assert.doesNotMatch(html, /turn 99|You brought in/);
    assert.doesNotMatch(render(), /Also seen/);
    const five = render({ habits: [...four, habit('bad-setup', { count: 3, games: 3 })] });
    assert.match(text(five), /\(9 times in 7 games\); Set up in front of .* \(3 times in 3 games\)/);
  });

  test('the page shows no points', () => {
    const page = text(render({ habits: four, notRebuilt: 2, smallSample: true }, { teamUnknown: 2 }));
    assert.doesNotMatch(page, /\bpts\b|points|%/i);
  });

  test('turns link to that turn of the replay', () => {
    assert.match(render(), /<a href="https:\/\/replay\.pokemonshowdown\.com\/gen9ou-1\?turn=8" target="_blank" rel="noopener noreferrer">Game 12, turn 8<\/a>/);
  });

  test('an example names both Pokémon', () => {
    const who = 'Game 12, turn 8: Iron Valiant against Pecharunt';
    assert.ok(text(render()).includes(who), text(render()));
    // The link is on the game and turn alone.
    assert.match(render(), />Game 12, turn 8<\/a>: Iron Valiant against Pecharunt/);
    assert.ok(text(render({}, { showNames: true })).includes(`${who} (playing PlayerTwo)`));
  });

  test('an id that is not plain gets no link', () => {
    for (const gameId of ['gen9ou-1?x', '../gen9ou', 'Gen9OU-1', '"><b>', '']) {
      const html = render({ habits: [habit('stayed-in', { examples: [example({ gameId })] })] });
      assert.doesNotMatch(html, /<a /, gameId);
      assert.match(text(html), /Game 12, turn 8/);
    }
  });

  test('an example without a suggestion shows only what was played', () => {
    const examples = [example({ played: 'knocked out before moving', suggestion: null })];
    const page = text(render({ habits: [habit('stayed-in', { examples })] }));
    assert.match(page, /You: knocked out before moving/);
    assert.doesNotMatch(page, /Try:/);
  });

  test('one is written as one time', () => {
    const once = habit('stayed-in',
      { count: 1, games: 1, knockedOut: 1, mostly: { pokemon: 'Latios', count: 1 } });
    const page = text(render({
      habits: [once, once, once, once], games: { total: 1, wins: 1, losses: 0, ties: 0 },
      luck: { against: { crits: 1, misses: 0, lostTurns: 0 }, inFavour: noLuck() },
    }));
    assert.match(page, /1 time in 1 of 1 game\. Knocked out that turn 1 time\. Mostly Latios \(1 time\)/);
    assert.match(page, /\(1 time in 1 game\)/);
    assert.match(page, /1 game · 1 win, 0 losses/);
    assert.match(page, /Luck: 1 crit, miss or lost turn went against you, 0 went your way\./);
    assert.doesNotMatch(page, /(?<![.\d])\b1 (times|games|wins|losses|ties|crits)\b/);
  });

  test('luck adds up crits, misses and lost turns', () => {
    const luck = {
      against: { crits: 4, misses: 5, lostTurns: 2 }, inFavour: { crits: 3, misses: 1, lostTurns: 4 },
    };
    assert.match(text(render({ luck })), /Luck: 11 crits, misses and lost turns went against you, 8 went your way\./);
  });

  test('opponents are hidden by default', () => {
    const hidden = render();
    assert.doesNotMatch(hidden, /PlayerTwo/);
    assert.match(text(hidden), /Game 12/);
    assert.match(text(render({}, { showNames: true })), /\(playing PlayerTwo\)/);
  });

  test("the player's name is in the heading", () => {
    assert.match(render(), /<h1>[^<]*PlayerOne[^<]*<\/h1>/);
  });

  const failed = [{ id: 'gen9ou-77', reason: 'PlayerThree did not play this game' }];

  test('failed games are listed with their reason', () => {
    assert.match(text(render({}, { failed })), /gen9ou-77: PlayerThree did not play this game/);
    assert.doesNotMatch(render(), /could not be read/);
  });

  test('public mode hides names, links and ids', () => {
    const html = render({ habits: four }, { publicMode: true, showNames: true, failed });
    assert.doesNotMatch(html, /PlayerOne|PlayerTwo|PlayerThree|replay\.pokemonshowdown\.com|gen9ou-|<a /);
    assert.match(text(html), /Game 12, turn 8: Iron Valiant against Pecharunt/);
    assert.doesNotMatch(text(html), /playing/);
    assert.match(text(html), /1 game could not be read\./);
    assert.match(text(render({}, { publicMode: true, failed: [...failed, ...failed] })), /2 games could not be read\./);
  });

  test('names cannot break the page', () => {
    const bad = '<img src=x onerror="a(\'b\')">&';
    const safe = '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;';
    const examples = [example({ opponent: bad, pokemon: bad, versus: bad, played: bad, suggestion: bad })];
    const html = render(
      { habits: [habit('stayed-in', { examples, mostly: { pokemon: bad, count: 14 } })] },
      { user: bad, showNames: true, notices: [bad], failed: [{ id: bad, reason: bad }] });
    assert.ok(!html.includes('<img'));
    // Title, heading, both Pokémon, opponent, played, suggestion, usual Pokémon, notice, and a failed id and reason.
    assert.equal(html.split(safe).length - 1, 11);
  });

  test('notices and missing facts are reported', () => {
    const one = text(render({ notRebuilt: 1 }, { teamUnknown: 1, notices: ['Usage stats could not be updated.'] }));
    assert.match(one, /Usage stats could not be updated\./);
    assert.match(one, /1 game was read without your team, so some habits could not be checked there\./);
    assert.match(one, /1 turn could not be set up in the engine, so it has no suggested move\./);
    const two = text(render({ notRebuilt: 2 }, { teamUnknown: 2 }));
    assert.match(two, /2 games were read without your team, so some habits could not be checked there\./);
    assert.match(two, /2 turns could not be set up in the engine, so they have no suggested move\./);
    assert.doesNotMatch(text(render()), /without your team|set up in the engine/);
  });

  test('empty groups show a dash', () => {
    assert.match(text(render({ habits: [habit('stayed-in', { perLoss: null })] })), /1\.1 times per win, – per loss\./);
    assert.match(text(render({ habits: [habit('stayed-in', { perWin: null, perLoss: 2 })] })),
      /– times per win, 2\.0 per loss\./);
    const sparse = render(
      { habits: [habit('stayed-in', { mostly: null, perWin: null, perLoss: null, examples: [example({ suggestion: null })] })] });
    assert.doesNotMatch(sparse, /NaN|null|undefined/);
  });

  test('small samples get a warning', () => {
    const warning = 'Based on under 15 games, so these patterns may not hold up.';
    assert.ok(text(render({ smallSample: true })).includes(warning));
    assert.ok(!text(render()).includes(warning));
  });

  test('no habits is a real answer', () => {
    const page = text(render({ habits: [] }));
    assert.match(page, /No habit showed up in three or more games\./);
    assert.doesNotMatch(page, /Also seen/);
  });

  test('limits are always stated', () => {
    for (const habits of [[], four]) {
      const page = text(render({ habits }, { publicMode: true }));
      for (const limit of [
        'A habit is a pattern in your games. Sometimes it was still the right play.',
        "Suggested moves are an engine's opinion. It partly guesses your opponent's sets, and it can be wrong.",
        'Suggestions are made knowing what your opponent did that turn, which you could not know.',
        'Only saved public replays are included, so this may not represent all of your games.',
      ]) assert.ok(page.includes(limit), limit);
    }
  });
});
