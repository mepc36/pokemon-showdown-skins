import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  EFFECTIVENESS_LINES,
  chatBlocks,
  chatLeavesOut,
  effectName,
  identOf,
  lineFact,
  paintNames,
  percentText,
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

// v1.64.0: the chat view's short lines.
test('a battle line names its Pokémon by side and name', () => {
  assert.deepEqual(identOf('p2a: Raichu'), {side: 'p2', name: 'Raichu'});
  assert.deepEqual(identOf('p1: Mr. Mime'), {side: 'p1', name: 'Mr. Mime'});
  assert.equal(identOf('Sandstorm'), null);
  assert.equal(identOf(undefined), null);
});

test('the cause of a health change is a short word', () => {
  assert.equal(effectName('item: Leftovers'), 'Leftovers');
  assert.equal(effectName('ability: Rough Skin'), 'Rough Skin');
  assert.equal(effectName('brn'), 'burn');
  assert.equal(effectName('psn'), 'poison');
  assert.equal(effectName('tox'), 'poison');
  assert.equal(effectName('Sandstorm'), 'Sandstorm');
  assert.equal(effectName(undefined), '');
});

test('the chat words a move, a health change, a miss, a critical hit, a faint and a Pokémon that cannot move', () => {
  assert.deepEqual(lineFact(['move', 'p2a: Raichu', 'Fake Out', 'p1a: Gengar'], {}), {
    kind: 'move',
    who: 'p2a: Raichu',
    move: 'Fake Out',
    called: false,
  });
  assert.equal(lineFact(['move', 'p1a: Snorlax', 'Rest', 'p1a: Snorlax'], {from: 'move: Sleep Talk'}).called, true);
  assert.equal(lineFact(['move', 'p1a: Haxorus', 'Outrage', 'p2a: Raichu'], {from: 'lockedmove'}).called, false);
  assert.deepEqual(lineFact(['-damage', 'p1a: Gengar', '66/100'], {}, -34.2), {
    kind: 'hp',
    who: 'p1a: Gengar',
    change: -34.2,
    from: '',
  });
  assert.deepEqual(lineFact(['-heal', 'p1a: Gengar', '72/100'], {from: 'item: Leftovers'}, 6), {
    kind: 'hp',
    who: 'p1a: Gengar',
    change: 6,
    from: 'Leftovers',
  });
  // A health change whose size is not known keeps Showdown's words.
  assert.equal(lineFact(['-damage', 'p1a: Gengar', '66/100'], {}, null), null);
  assert.deepEqual(lineFact(['-miss', 'p2a: Landorus', 'p1b: Archaludon'], {}), {kind: 'miss', who: 'p1b: Archaludon'});
  assert.equal(lineFact(['-miss', 'p2a: Landorus'], {}), null);
  assert.deepEqual(lineFact(['-crit', 'p1a: Gengar'], {}), {kind: 'crit', who: 'p1a: Gengar'});
  assert.deepEqual(lineFact(['faint', 'p2a: Raichu'], {}), {kind: 'faint', who: 'p2a: Raichu'});
  assert.deepEqual(lineFact(['cant', 'p1a: Gengar', 'flinch'], {}), {kind: 'cant', who: 'p1a: Gengar'});
  // Every other line keeps Showdown's words.
  assert.equal(lineFact(['switch', 'p2a: Raichu', 'Raichu, L50', '100/100'], {}), null);
  assert.equal(lineFact(['-weather', 'Sandstorm'], {}), null);
  assert.equal(lineFact(['-boost', 'p1a: Gengar', 'spa', '2'], {}), null);
});

test('a health change reads as a whole percent with its sign', () => {
  assert.equal(percentText(-34.2), '−34%');
  assert.equal(percentText(6.4), '+6%');
  assert.equal(percentText(-0.2), '−1%');
  assert.equal(percentText(0), '0%');
  assert.equal(percentText(-100), '−100%');
});

test("a turn's moves are numbered in order and each Pokémon a move changed stands under it", () => {
  const move = (who, name, called = false) => ({fact: {kind: 'move', who, move: name, called}, html: ''});
  const hp = (who, change, from = '') => ({fact: {kind: 'hp', who, change, from}, html: ''});
  const blocks = chatBlocks([
    {gap: true},
    move('p2a: Raichu', 'Fake Out'),
    hp('p1a: Gengar', -8),
    {gap: true},
    move('p2b: Landorus', 'Rock Slide'),
    {fact: {kind: 'crit', who: 'p1a: Gengar'}, html: ''},
    hp('p1a: Gengar', -34.2),
    {fact: {kind: 'miss', who: 'p1b: Archaludon'}, html: ''},
    {html: ''},
    {gap: true},
    {fact: {kind: 'cant', who: 'p1a: Gengar'}, html: 'Gengar flinched'},
    {gap: true},
    move('p1b: Archaludon', 'Draco Meteor'),
    hp('p2a: Raichu', -92),
    hp('p1b: Archaludon', -10, 'Life Orb'),
    {gap: true},
    {fact: {kind: 'faint', who: 'p2a: Raichu'}, html: ''},
    {gap: true},
    {html: 'Opponent sent out Whimsicott'},
    {html: '<div class="chat">hello</div>', whole: true},
    hp('p1a: Gengar', 6.1, 'Leftovers'),
  ]);
  assert.deepEqual(blocks, [
    {kind: 'gap'},
    {kind: 'move', order: 1, who: 'p2a: Raichu', move: 'Fake Out'},
    {kind: 'row', under: true, who: 'p1a: Gengar', change: -8, notes: []},
    {kind: 'gap'},
    {kind: 'move', order: 2, who: 'p2b: Landorus', move: 'Rock Slide'},
    {kind: 'row', under: true, who: 'p1a: Gengar', change: -34.2, notes: ['crit']},
    {kind: 'row', under: true, who: 'p1b: Archaludon', change: 0, notes: ['missed']},
    {kind: 'gap'},
    {kind: 'cant', order: 3, who: 'p1a: Gengar', html: 'Gengar flinched'},
    {kind: 'gap'},
    {kind: 'move', order: 4, who: 'p1b: Archaludon', move: 'Draco Meteor'},
    // The Pokémon that faints joins the row of the hit that took it down, and the empty line before it is gone.
    {kind: 'row', under: true, who: 'p2a: Raichu', change: -92, notes: ['fainted']},
    {kind: 'row', under: true, who: 'p1b: Archaludon', change: -10, notes: ['Life Orb']},
    {kind: 'gap'},
    {kind: 'text', under: false, html: 'Opponent sent out Whimsicott', whole: false},
    {kind: 'text', under: false, html: '<div class="chat">hello</div>', whole: true},
    {kind: 'row', under: false, who: 'p1a: Gengar', change: 6.1, notes: ['Leftovers']},
  ]);
});

test('a move with several hits adds them up, and a called move gets no number', () => {
  const blocks = chatBlocks([
    {fact: {kind: 'move', who: 'p1a: Snorlax', move: 'Sleep Talk', called: false}, html: ''},
    {fact: {kind: 'move', who: 'p1a: Snorlax', move: 'Double Hit', called: true}, html: ''},
    {fact: {kind: 'hp', who: 'p2a: Raichu', change: -20, from: ''}, html: ''},
    {fact: {kind: 'hp', who: 'p2a: Raichu', change: -22, from: ''}, html: ''},
    {html: 'Hit 2 times!'},
    {gap: true},
    {fact: {kind: 'faint', who: 'p1a: Snorlax'}, html: ''},
  ]);
  assert.deepEqual(blocks, [
    {kind: 'move', order: 1, who: 'p1a: Snorlax', move: 'Sleep Talk'},
    {kind: 'move', order: null, who: 'p1a: Snorlax', move: 'Double Hit'},
    {kind: 'row', under: true, who: 'p2a: Raichu', change: -42, notes: []},
    {kind: 'text', under: true, html: 'Hit 2 times!', whole: false},
    {kind: 'gap'},
    // A Pokémon that faints with no hit of its own in the group before gets a row to itself.
    {kind: 'row', under: false, who: 'p1a: Snorlax', change: null, notes: ['fainted']},
  ]);
});

test('Showdown\'s words lose "the opposing" and get each Pokémon\'s name painted for its side', () => {
  const write = mon => `<${mon.own ? 'mine' : 'theirs'}:${mon.name}>`;
  const raichu = {own: false, name: 'Raichu'},
    gengar = {own: true, name: 'Gengar'};
  assert.equal(paintNames('The opposing Raichu fainted!', [raichu], write), '<theirs:Raichu> fainted!');
  assert.equal(
    paintNames("It doesn't affect the opposing Raichu...", [gengar, raichu], write),
    "It doesn't affect <theirs:Raichu>...",
  );
  assert.equal(paintNames('Go! <strong>Gengar</strong>!', [gengar], write), 'Go! <strong><mine:Gengar></strong>!');
  assert.equal(
    paintNames('Opponent sent out <strong>Raichu</strong>!', [raichu], write),
    'Opponent sent out <strong><theirs:Raichu></strong>!',
  );
  // Both sides have a Raichu: the bare name is the reader's own.
  assert.equal(
    paintNames('Raichu hurt the opposing Raichu!', [{own: true, name: 'Raichu'}, raichu], write),
    '<mine:Raichu> hurt <theirs:Raichu>!',
  );
  // Nothing inside a tag is read, and a longer name that starts the same way is left alone.
  assert.equal(
    paintNames('<abbr title="Gengar">Gengarite</abbr> Gengar', [gengar], write),
    '<abbr title="Gengar">Gengarite</abbr> <mine:Gengar>',
  );
  // A name is matched as the page's HTML writes it.
  assert.equal(paintNames('Farfetch&amp;d moved', [{own: true, name: 'Farfetch&d'}], write), '<mine:Farfetch&d> moved');
  assert.equal(paintNames('Nothing happened', [], write), 'Nothing happened');
});

test('what comes in a later part of the turn than a move does not stand under that move', () => {
  const blocks = chatBlocks([
    {fact: {kind: 'move', who: 'p2a: Raichu', move: 'Focus Blast', called: false}, html: '', part: 3},
    {fact: {kind: 'miss', who: 'p1a: Gengar'}, html: '', part: 3},
    {fact: {kind: 'hp', who: 'p1a: Gengar', change: 6, from: 'Leftovers'}, html: '', part: 4},
    {html: 'The sandstorm is raging.', part: 4},
  ]);
  assert.deepEqual(blocks, [
    {kind: 'move', order: 1, who: 'p2a: Raichu', move: 'Focus Blast'},
    {kind: 'row', under: true, who: 'p1a: Gengar', change: 0, notes: ['missed']},
    {kind: 'row', under: false, who: 'p1a: Gengar', change: 6, notes: ['Leftovers']},
    {kind: 'text', under: false, html: 'The sandstorm is raging.', whole: false},
  ]);
});
