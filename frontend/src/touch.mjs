// Reads a finger on the screen and says what it did: a tap, a long press or a swipe (v1.61.0; Martin, 2026-12-07).
// This file knows nothing of the app. finger.js turns what it reports into the app's actions.
// It listens for the browser's touch events. Only a finger on a touch screen makes one: a controller, a key, a mouse
// and a trackpad never do. So nothing here runs while the app is played with the controller, and the app never has to
// guess which device it runs on. The click, mousedown and contextmenu listeners below only ever stop what the browser
// itself makes right after a touch.
//
// What the browser does after a tap, and why this file stops it (v1.62.0). After the finger leaves, a browser makes a
// mousedown, a mouseup and a click by itself. On the iPad that mousedown takes the cursor off whichever button has it,
// since a tap never gives a button the cursor there. v1.61.0 put the cursor on the tapped button and then let the
// browser go on, so on the iPad the cursor was gone again at once, the next tap was a first tap again, and no move
// could be chosen. Playwright's WebKit does not behave like the iPad in this, so CI passed. Now a touch that the app
// has dealt with is cancelled at its touchend, which tells the browser to make no mousedown and no click for it. Should
// a browser make them all the same, the mousedown and the click are stopped here as well.

// A finger that stays down this long without moving has made a long press. The iPad's own long press takes about half
// a second, and this one is a little shorter so that it comes first.
export const LONG_PRESS_MS = 450;
// A finger may move this many pixels and still have made a tap or a long press.
export const TAP_SLOP = 12;
// A finger that moved at least this many pixels, mostly along one line, has made a swipe.
export const SWIPE_LENGTH = 48;
// The browser makes its click right after a tap. A click later than this after the finger left is not that click.
const CLICK_WINDOW_MS = 700;

// What a finger did between the point where it came down and the point where it left, each {x, y} in pixels:
//   {kind: 'tap'}                         it stayed within TAP_SLOP
//   {kind: 'swipe', direction}            it moved SWIPE_LENGTH or more, and at least twice as far along that line as across it;
//                                         the direction is the way the finger moved: 'left', 'right', 'up' or 'down'
//   {kind: 'none'}                        anything else, such as a short or a slanted drag
export function gestureOf(from, to) {
  const across = to.x - from.x,
    down = to.y - from.y;
  const wide = Math.abs(across),
    tall = Math.abs(down);
  if (Math.max(wide, tall) <= TAP_SLOP) return {kind: 'tap'};
  if (wide >= SWIPE_LENGTH && wide >= 2 * tall) return {kind: 'swipe', direction: across < 0 ? 'left' : 'right'};
  if (tall >= SWIPE_LENGTH && tall >= 2 * wide) return {kind: 'swipe', direction: down < 0 ? 'up' : 'down'};
  return {kind: 'none'};
}

// Starts listening. Each handler gets the element the finger came down on.
//   start(target)             a finger came down
//   longPress(target)         it stayed down for LONG_PRESS_MS without moving
//   swipe(direction, target)  it left after a swipe
//   tap(target, point)        it left after a tap; `point` is where it came down. Answer true to let the browser press
//                             what was tapped, as it does by itself. Answer false when the tap has been dealt with:
//                             the browser then does nothing more for it, and moves no cursor.
// After a long press, a swipe or any other drag, the browser does nothing more either.
// Returns `forget`, which drops what is known of the last touch: the controller calls it, so a press of A is never
// taken for the click that follows a tap.
export function startTouch({start, longPress, swipe, tap}) {
  let touch = null; // the finger that is down now: {target, from, to, timer, held}
  let stopClick = false; // the click the browser makes after the touch that just ended is stopped
  let endedAt = 0;
  const pointOf = event => {
    const first = event.changedTouches?.[0];
    return first ? {x: first.clientX, y: first.clientY} : null;
  };
  const drop = () => {
    if (touch) clearTimeout(touch.timer);
    touch = null;
  };
  // Whether the browser's own mousedown or click belongs to the touch that just ended and was dealt with here.
  const afterDealtTouch = () => stopClick && performance.now() - endedAt <= CLICK_WINDOW_MS;
  document.addEventListener(
    'touchstart',
    event => {
      const from = pointOf(event);
      // An event with no finger in it is not a touch.
      if (!from) return;
      drop();
      // A second finger ends the gesture of the first one, and neither presses anything.
      if (event.touches?.length > 1) {
        stopClick = true;
        return;
      }
      stopClick = false;
      const down = {target: event.target, from, to: from, held: false, timer: 0};
      down.timer = setTimeout(() => {
        if (touch !== down) return;
        down.held = true;
        stopClick = true;
        longPress(down.target);
      }, LONG_PRESS_MS);
      touch = down;
      start(down.target);
    },
    {capture: true, passive: true},
  );
  document.addEventListener(
    'touchmove',
    event => {
      const to = pointOf(event);
      if (!touch || !to) return;
      touch.to = to;
      if (gestureOf(touch.from, to).kind === 'tap') return;
      // The finger is moving: this is no long press any more. The page itself must not follow the finger, so the
      // browser's own answer to the move is switched off. A text box keeps its own, which moves its text cursor.
      clearTimeout(touch.timer);
      if (event.cancelable && !/^(INPUT|TEXTAREA)$/.test(touch.target?.tagName || '')) event.preventDefault();
    },
    {capture: true, passive: false},
  );
  document.addEventListener(
    'touchend',
    event => {
      if (!touch) return;
      const done = touch;
      drop();
      endedAt = performance.now();
      const gesture = gestureOf(done.from, pointOf(event) || done.to);
      // A long press has already done its work.
      if (done.held) stopClick = true;
      else if (gesture.kind === 'swipe') {
        stopClick = true;
        swipe(gesture.direction, done.target);
      } else if (gesture.kind === 'tap') stopClick = !tap(done.target, done.from);
      else stopClick = true;
      // The touch was dealt with here: the browser makes no mousedown and no click for it.
      if (stopClick && event.cancelable) event.preventDefault();
    },
    {capture: true, passive: false},
  );
  document.addEventListener(
    'touchcancel',
    () => {
      drop();
      stopClick = true;
      endedAt = performance.now();
    },
    {capture: true, passive: true},
  );
  // A browser that makes its mousedown and click all the same. The mousedown is cancelled, which keeps it from moving
  // the cursor, and the click is stopped before any button's own handler runs.
  document.addEventListener(
    'mousedown',
    event => {
      if (afterDealtTouch()) event.preventDefault();
    },
    true,
  );
  document.addEventListener(
    'click',
    event => {
      if (!stopClick) return;
      const dealt = afterDealtTouch();
      stopClick = false;
      if (!dealt) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
  // A long press must not open the browser's own menu.
  document.addEventListener(
    'contextmenu',
    event => {
      if (touch || afterDealtTouch()) event.preventDefault();
    },
    true,
  );
  return {
    forget() {
      drop();
      stopClick = false;
    },
  };
}
