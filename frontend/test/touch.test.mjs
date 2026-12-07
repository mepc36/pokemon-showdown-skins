import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gestureOf, TAP_SLOP, SWIPE_LENGTH} from '../src/touch.mjs';

// What a finger did between the point where it came down and the point where it left (v1.61.0).
const from = {x: 400, y: 300};
const moved = (across, down) => gestureOf(from, {x: from.x + across, y: from.y + down});

test('a finger that stays where it came down, or nearly, made a tap', () => {
  assert.deepEqual(moved(0, 0), {kind: 'tap'});
  assert.deepEqual(moved(TAP_SLOP, 0), {kind: 'tap'});
  assert.deepEqual(moved(-5, TAP_SLOP), {kind: 'tap'});
});

test('a finger that moved far enough along one line made a swipe that way', () => {
  assert.deepEqual(moved(-SWIPE_LENGTH, 0), {kind: 'swipe', direction: 'left'});
  assert.deepEqual(moved(SWIPE_LENGTH, 10), {kind: 'swipe', direction: 'right'});
  assert.deepEqual(moved(0, -SWIPE_LENGTH), {kind: 'swipe', direction: 'up'});
  assert.deepEqual(moved(-20, 90), {kind: 'swipe', direction: 'down'});
});

test('a short drag is neither a tap nor a swipe', () => {
  assert.deepEqual(moved(TAP_SLOP + 1, 0), {kind: 'none'});
  assert.deepEqual(moved(SWIPE_LENGTH - 1, 0), {kind: 'none'});
  assert.deepEqual(moved(0, -(SWIPE_LENGTH - 1)), {kind: 'none'});
});

test('a slanted drag is no swipe: it must go at least twice as far along its line as across it', () => {
  assert.deepEqual(moved(80, 80), {kind: 'none'});
  assert.deepEqual(moved(80, 41), {kind: 'none'});
  assert.deepEqual(moved(80, 40), {kind: 'swipe', direction: 'right'});
  assert.deepEqual(moved(-41, 80), {kind: 'none'});
});

// The controller must work as it did before the finger's gestures were added (Martin, 2026-12-07: "we dont want ANY of
// what were about to do to effect the controller stability"). Its file stays apart from the finger's two files.
test('controller.mjs imports nothing and knows nothing of the finger', async () => {
  const source = await readFile(new URL('../src/controller.mjs', import.meta.url), 'utf8');
  assert.equal(/^\s*import\b/m.test(source), false);
  assert.equal(/touch|finger|pointer/i.test(source), false);
});

// Only a finger makes a touch event. The click, the mousedown and the contextmenu are listened for only to stop what the
// browser makes by itself right after a touch.
test('touch.mjs reads touch events alone, and no pointer or key event', async () => {
  const source = await readFile(new URL('../src/touch.mjs', import.meta.url), 'utf8');
  const heard = [...source.matchAll(/addEventListener\(\s*'([a-z]+)'/g)].map(match => match[1]).sort();
  assert.deepEqual(heard, ['click', 'contextmenu', 'mousedown', 'touchcancel', 'touchend', 'touchmove', 'touchstart']);
});

// The iPad takes the cursor off a button at the mousedown it makes after a tap (v1.62.0). A touch the app has dealt
// with must be cancelled at its touchend, which is what keeps the browser from making that mousedown.
test('touch.mjs cancels the touchend of a touch it has dealt with', async () => {
  const source = await readFile(new URL('../src/touch.mjs', import.meta.url), 'utf8');
  const touchend = source.slice(source.indexOf("'touchend'"), source.indexOf("'touchcancel'"));
  assert.match(touchend, /if \(stopClick && event\.cancelable\) event\.preventDefault\(\);/);
  assert.match(touchend, /passive: false/);
});
