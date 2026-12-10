import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  EFFECTIVENESS_LINES,
  chatLeavesOut,
  chatPageCount,
  chatPageStart,
  endOfTurnStart,
  lineLevels,
  markNames,
} from '../src/chat-lines.mjs';

// Showdown's own lines, as its text tables have them (vendor/text): the shape of BattleText.en.
const effectiveness = {
  superEffective: "  It's super effective!",
  superEffectiveSpread: "  It's super effective on {POKEMON}!",
  resisted: "  It's not very effective...",
  resistedSpread: "  It's not very effective on {POKEMON}.",
  extremelyEffective: "  It's extremely effective!",
  extremelyEffectiveSpread: "  It's extremely effective on {POKEMON}!",
  mostlyIneffective: "  It's mostly ineffective...",
  mostlyIneffectiveSpread: "  It's mostly ineffective on {POKEMON}.",
};
const texts = {
  Default: {
    default: {
      ...effectiveness,
      crit: '  A critical hit!',
      immune: "  It doesn't affect {POKEMON}...",
      boost: "  {POKEMON}'s {STAT} rose!",
      boost2: "  {POKEMON}'s {STAT} rose sharply!",
      boost0: "  {POKEMON}'s {STAT} won't go any higher!",
      boostFromItem: "  The {ITEM} raised {POKEMON}'s {STAT}!",
      unboost: "  {POKEMON}'s {STAT} fell!",
      unboost2: "  {POKEMON}'s {STAT} harshly fell!",
      swapBoost: '  {POKEMON} switched stat changes with its target!',
      clearAllBoost: '  All stat changes were eliminated!',
    },
    unboost: {fail: "  {POKEMON}'s {STAT} {INFLECT:STAT:s=was:p=were} not lowered!"},
  },
  Moves: {bellydrum: {boost: '  {POKEMON} cut its own HP and maximized its Attack!'}},
  Abilities: {angerpoint: {boost: '  {POKEMON} maxed its Attack!'}, intimidate: {name: 'Intimidate'}},
  Items: {},
};
const leftOut = chatLeavesOut(texts);

test('the chat leaves out the lines that say how effective a hit was', () => {
  assert.equal(leftOut("It's super effective!"), true);
  assert.equal(leftOut("It's not very effective..."), true);
  assert.equal(leftOut("It's extremely effective!"), true);
  assert.equal(leftOut("It's mostly ineffective..."), true);
  assert.equal(leftOut("  It's super effective!\n"), true);
});

test('it leaves out their forms for a move that hits several Pokémon', () => {
  assert.equal(leftOut("It's super effective on the opposing Landorus!"), true);
  assert.equal(leftOut("It's not very effective on Mr. Mime."), true);
});

test('it leaves out the lines that say a stat went up or down', () => {
  for (const line of [
    "Grumpig's Sp. Atk rose sharply!",
    "The opposing Landorus's Attack fell!",
    "The opposing Landorus's Sp. Def harshly fell!",
    "Grumpig's Attack won't go any higher!",
    "The Weakness Policy raised Grumpig's Attack!",
    'Grumpig cut its own HP and maximized its Attack!',
    'The opposing Tauros maxed its Attack!',
  ])
    assert.equal(leftOut(line), true, line);
});

test('every other line stays', () => {
  for (const line of [
    'A critical hit!',
    "It doesn't affect the opposing Landorus...",
    'The opposing Landorus used Earth Power!',
    '(The opposing Landorus lost 20% of its health!)',
    "[The opposing Landorus's Intimidate]",
    "Grumpig's Attack was not lowered!",
    'Grumpig switched stat changes with its target!',
    'All stat changes were eliminated!',
    "It's super effective! And more.",
    "Someone said: It's super effective!",
    'Intimidate',
    '',
  ])
    assert.equal(leftOut(line), false, line);
});

test('with no text tables nothing is left out', () => {
  assert.equal(chatLeavesOut(undefined)("It's super effective!"), false);
  assert.equal(chatLeavesOut({})("Grumpig's Attack fell!"), false);
});

// A pinned Showdown file that renames one of these lines must fail here, not let the lines back into the chat unseen.
test("Showdown's text table still has every line by the names used here, worded as above", async () => {
  const table = await readFile(new URL('../vendor/text/default.ts', import.meta.url), 'utf8');
  for (const name of EFFECTIVENESS_LINES)
    assert.ok(
      table.includes(`${name}: ${JSON.stringify(effectiveness[name])},`),
      `${name} is not in vendor/text/default.ts as ${effectiveness[name]}`,
    );
  for (const name of ['boost', 'boost2', 'boost0', 'boostFromItem', 'unboost', 'unboost2'])
    assert.ok(
      table.includes(`${name}: ${JSON.stringify(texts.Default.default[name])},`),
      `${name} is not in vendor/text/default.ts as ${texts.Default.default[name]}`,
    );
});

// v1.65.0: the chat view shows Showdown's own lines; names are bold, a move's results are indented, long turns have pages.
test("a Pokémon's name is bold and marked with its side wherever a line holds a name the battle knows", () => {
  const own = ['Rillaboom', 'Iron Hands'],
    theirs = ['Inteleon', 'Iron'];
  const mine = name => `<strong data-side="own">${name}</strong>`,
    foe = name => `<strong data-side="theirs">${name}</strong>`;
  assert.equal(
    markNames('The opposing Inteleon used <strong>Snipe Shot</strong>!', own, theirs),
    `The opposing ${foe('Inteleon')} used <strong>Snipe Shot</strong>!`,
  );
  assert.equal(
    markNames('<small>(Rillaboom lost <abbr title="87/207">42.0%</abbr> of its health!)</small>', own, theirs),
    `<small>(${mine('Rillaboom')} lost <abbr title="87/207">42.0%</abbr> of its health!)</small>`,
  );
  // A name Showdown already wrote in bold gets its side inside that bold, and nothing inside a tag is read.
  assert.equal(markNames('Go! <strong>Rillaboom</strong>!', own, theirs), `Go! <strong>${mine('Rillaboom')}</strong>!`);
  assert.equal(
    markNames('Opponent sent out <strong>Inteleon</strong>!', own, theirs),
    `Opponent sent out <strong>${foe('Inteleon')}</strong>!`,
  );
  assert.equal(markNames('<abbr title="Rillaboom">hit</abbr>', own, theirs), '<abbr title="Rillaboom">hit</abbr>');
  // The longer of two names that start the same way wins, and a longer word that holds a name is left alone.
  assert.equal(
    markNames('Iron Hands hit the opposing Iron!', own, theirs),
    `${mine('Iron Hands')} hit the opposing ${foe('Iron')}!`,
  );
  assert.equal(markNames('Ironclad Rillabooms', own, theirs), 'Ironclad Rillabooms');
  // A name is matched as the page's HTML writes it, and a name is never read as a pattern.
  assert.equal(markNames('Farfetch&amp;d moved', ['Farfetch&d'], []), `${mine('Farfetch&amp;d')} moved`);
  assert.equal(markNames('Mr. Mime (x) moved', [], ['Mr. Mime (x)']), `${foe('Mr. Mime (x)')} moved`);
  // With no name known, or a line that names nobody, the line stays as Showdown wrote it.
  assert.equal(markNames('(The sandstorm is raging.)', own, theirs), '(The sandstorm is raging.)');
  assert.equal(markNames('Rillaboom fainted!', [], []), 'Rillaboom fainted!');
  assert.equal(markNames('Rillaboom fainted!', undefined, undefined), 'Rillaboom fainted!');
});

test('a name both sides have is theirs after "the opposing" and his own without it', () => {
  const both = ['Rillaboom'];
  assert.equal(
    markNames('Rillaboom used <strong>Wood Hammer</strong>!', both, both),
    '<strong data-side="own">Rillaboom</strong> used <strong>Wood Hammer</strong>!',
  );
  assert.equal(
    markNames('(The opposing Rillaboom lost 80% of its health!)', both, both),
    '(The opposing <strong data-side="theirs">Rillaboom</strong> lost 80% of its health!)',
  );
  assert.equal(
    markNames('Rillaboom hit the opposing Rillaboom!', both, both),
    '<strong data-side="own">Rillaboom</strong> hit the opposing <strong data-side="theirs">Rillaboom</strong>!',
  );
  // Where a Pokémon is sent in, Showdown writes the bare name in bold for both sides: it stays bold with no color.
  assert.equal(
    markNames('Opponent sent out <strong>Rillaboom</strong>!', both, both),
    'Opponent sent out <strong>Rillaboom</strong>!',
  );
  assert.equal(markNames('Go! <strong>Rillaboom</strong>!', both, both), 'Go! <strong>Rillaboom</strong>!');
});

test('what a move caused stands under the move, and every other line stands by itself', () => {
  assert.deepEqual(lineLevels(['gap', 'big', 'small', 'small', 'gap', 'big', 'small', 'gap', 'big', 'big', 'other']), [
    null,
    'top',
    'result',
    'result',
    null,
    'top',
    'result',
    null,
    'top',
    'top',
    null,
  ]);
  // The end-of-turn lines are small and start their own group: none of them is a result.
  assert.deepEqual(lineLevels(['big', 'small', 'gap', 'small', 'small']), ['top', 'result', null, 'top', 'top']);
  // Should the log stop marking lines small, or stop putting empty lines between groups, every line stands by itself.
  assert.deepEqual(lineLevels(['big', 'big', 'big']), ['top', 'top', 'top']);
  // A player's message is no battle line and gets no bullet.
  assert.deepEqual(lineLevels(['other', 'big', 'other', 'small']), [null, 'top', null, 'result']);
  assert.deepEqual(lineLevels([]), []);
});

test("a turn's pages are counted from the width of its columns", () => {
  // One column as wide as the view is one page; each further column adds the gap and a view's width.
  assert.equal(chatPageCount(966, 966, 40), 1);
  assert.equal(chatPageCount(1972, 966, 40), 2);
  assert.equal(chatPageCount(2978, 966, 40), 3);
  // A width that is off by a pixel of rounding still counts whole pages, and nothing counts as no page.
  assert.equal(chatPageCount(1971, 966, 40), 2);
  assert.equal(chatPageCount(0, 966, 40), 1);
  assert.equal(chatPageStart(0, 966, 40), 0);
  assert.equal(chatPageStart(1, 966, 40), 1006);
  assert.equal(chatPageStart(2, 966, 40), 2012);
});

test("what happens at the end of a turn stands under the chat's own End of turn line", () => {
  // Two moves, then the end-of-turn effects, then the Pokémon they made faint, then the Pokémon sent in.
  const turn = [
    'gap',
    'big',
    'small',
    'gap',
    'big',
    'small',
    'gap',
    'small',
    'small',
    'gap',
    'big',
    'big',
    'gap',
    'big',
    'other',
  ];
  assert.equal(endOfTurnStart(turn), 7);
  assert.deepEqual(lineLevels(turn, 7), [
    null,
    'top',
    'result',
    null,
    'top',
    'result',
    null,
    'result',
    'result',
    null,
    'result',
    'result',
    null,
    'result',
    null,
  ]);
  // A turn whose moves are followed by nothing has no end-of-turn part, and neither has a faint after a move.
  assert.equal(endOfTurnStart(['gap', 'big', 'small', 'gap', 'big', 'small']), -1);
  assert.equal(endOfTurnStart(['big', 'small', 'gap', 'big', 'gap', 'big', 'small']), -1);
  // A small line that opens the turn, before any move, is from the turn's start (Quick Claw), not its end.
  assert.equal(endOfTurnStart(['gap', 'small', 'gap', 'big', 'small']), -1);
  assert.equal(endOfTurnStart(['small', 'big', 'small', 'gap', 'small']), 4);
  // A small line inside a move's group never starts the end of the turn.
  assert.equal(endOfTurnStart(['big', 'small', 'small', 'other', 'small']), -1);
  assert.equal(endOfTurnStart([]), -1);
  // Without an end-of-turn part the levels are as before.
  assert.deepEqual(lineLevels(['big', 'small', 'gap', 'small'], -1), ['top', 'result', null, 'top']);
});
