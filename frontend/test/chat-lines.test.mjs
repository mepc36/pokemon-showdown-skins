import test from 'node:test';
import assert from 'node:assert/strict';
import {boldNames, lineLevels, chatFontSize, CHAT_FONT} from '../src/chat-lines.mjs';

test("a Pokémon's name is bold wherever a line holds a name the battle knows, with no color for its side", () => {
  const names = ['Rillaboom', 'Iron Hands', 'Inteleon', 'Iron'];
  assert.equal(
    boldNames('The opposing Inteleon used <strong>Snipe Shot</strong>!', names),
    'The opposing <strong>Inteleon</strong> used <strong>Snipe Shot</strong>!',
  );
  assert.equal(
    boldNames('<small>(Rillaboom lost <abbr title="87/207">42.0%</abbr> of its health!)</small>', names),
    '<small>(<strong>Rillaboom</strong> lost <abbr title="87/207">42.0%</abbr> of its health!)</small>',
  );
  // v1.66.0 marked each name with its side for a color. v1.67.0 writes no side: a name is bold and nothing else.
  assert.ok(!/data-side/.test(boldNames('Rillaboom hit the opposing Inteleon!', names)));
  // A name Showdown already wrote in bold is left as it is, and nothing inside a tag is read.
  assert.equal(boldNames('Go! <strong>Rillaboom</strong>!', names), 'Go! <strong>Rillaboom</strong>!');
  assert.equal(boldNames('<abbr title="Rillaboom">hit</abbr>', names), '<abbr title="Rillaboom">hit</abbr>');
  // The longer of two names that start the same way wins, and a longer word that holds a name is left alone.
  assert.equal(
    boldNames('Iron Hands hit the opposing Iron!', names),
    '<strong>Iron Hands</strong> hit the opposing <strong>Iron</strong>!',
  );
  assert.equal(boldNames('Ironclad Rillabooms', names), 'Ironclad Rillabooms');
  // A name is matched as the page's HTML writes it, and a name is never read as a pattern.
  assert.equal(boldNames('Farfetch&amp;d moved', ['Farfetch&d']), '<strong>Farfetch&amp;d</strong> moved');
  assert.equal(boldNames('Mr. Mime (x) moved', ['Mr. Mime (x)']), '<strong>Mr. Mime (x)</strong> moved');
  // With no name known, or a line that names nobody, the line stays as Showdown wrote it.
  assert.equal(boldNames('(The sandstorm is raging.)', names), '(The sandstorm is raging.)');
  assert.equal(boldNames('Rillaboom fainted!', []), 'Rillaboom fainted!');
  assert.equal(boldNames('Rillaboom fainted!', undefined), 'Rillaboom fainted!');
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
  // The end-of-turn lines are small and no move stands before them: none of them is a result.
  assert.deepEqual(lineLevels(['small', 'small', 'gap', 'big', 'small']), ['top', 'top', null, 'top', 'result']);
  // Should the log stop marking lines small, or stop putting empty lines between groups, every line stands by itself.
  assert.deepEqual(lineLevels(['big', 'big', 'big']), ['top', 'top', 'top']);
  // A line that is no battle line gets no bullet.
  assert.deepEqual(lineLevels(['other', 'big', 'other', 'small']), [null, 'top', null, 'result']);
  assert.deepEqual(lineLevels([]), []);
});

test("the chat's letters shrink only as far as a spot's lines need", () => {
  // Lines that fit at 18px keep 18px.
  assert.equal(
    chatFontSize(() => true),
    18,
  );
  assert.equal(CHAT_FONT.largest, 18);
  // The fullest move measured on the iPad, 20 lines, fits at 14px: the answer is the largest size that fits.
  assert.equal(
    chatFontSize(size => size <= 14),
    14,
  );
  assert.equal(
    chatFontSize(size => size <= 9.4),
    9,
  );
  // Lines that fit at no size get the smallest size, and the sizes are tried from the largest down.
  assert.equal(
    chatFontSize(() => false),
    CHAT_FONT.smallest,
  );
  const tried = [];
  chatFontSize(size => tried.push(size) && size <= 17);
  assert.deepEqual(tried, [18, 17.5, 17]);
});
