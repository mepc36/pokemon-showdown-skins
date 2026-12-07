import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {EFFECTIVENESS_LINES, chatLeavesOut} from '../src/chat-lines.mjs';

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
