// The finger on the iPad's screen (v1.61.0; Martin, 2026-12-07): what each tap, long press and swipe does in the app.
// touch.mjs reads the finger; this file turns what it reports into the same actions the controller sends.
// The controller's own code is not part of this: controller.mjs is as it was, and every action here goes through the
// one function that the controller's buttons go through (`act`, from main.js), so a finger can do nothing that a
// button cannot.
//
//   Controller                          Finger
//   D-pad, to a button                  a tap on a button of the battle view puts the cursor on it
//   A                                   a tap on the button that has the cursor presses it; in a view, one tap presses
//   B, to take a sent choice back       a tap on the pressed move or Pokémon that was sent, once the cursor is on it
//   B, to take a picked move back       in a VGC battle, a tap on the pressed "Using" cell among the targets
//   B, to close a view                  the × every view has
//   Y                                   a long press on a move, a Pokémon, or a team in the VGC team list
//   top bumpers                         a swipe left on the move row or the team row shows their side, a swipe right yours
//   Left and Right past their 4th move  a swipe left or right on their move row, when it has more than four moves
//   Up and Down in a view               a swipe up or down on a Pokémon's page, the chat or the VGC team list
//   X, Start, Select                    the 💬 mark and the Start and Select buttons over the field
//
// A swipe up shows what comes next, as a page moves under a finger: it is the d-pad's Down.
// The Start and Select buttons show, and 💬 stays up, from the first touch until the controller or a key is used
// again (`body.finger`, styles.css). They take the cursor from nothing and the cursor never lands on them.
import {$, modal} from './ui.js';
import {app} from './app-state.js';
import {startTouch} from './touch.mjs';
import {incomingChallenger} from './views/start-menu.js';
import {slideFoeMovesBy} from './views/move-row.js';
import {turnTeamsPageBy} from './views/vgc-teams.js';

let touches = null;
// The controller or a key was used (main.js): the finger's buttons go away again, and nothing of the last touch is
// kept, so that a press of A is never taken for the click that follows a tap.
export function controllerUsed() {
  document.body.classList.remove('finger');
  touches?.forget();
}
// A button of the battle view that the cursor can land on: a move, a Pokémon, Tera or Mega, a target, a replay button.
const battleButton = target => (modal.open ? null : target?.closest?.('#choices button[data-nav]') || null);
const inside = (element, point) => {
  const box = element?.getBoundingClientRect();
  return !!box && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
};

export function startFinger(act) {
  // The button the finger came down on, and whether the cursor was on it then. The browser itself moves the cursor
  // to a tapped button in some browsers and not in others, so this is read before it can.
  let landed = {id: '', hadCursor: false};
  touches = startTouch({
    start(target) {
      document.body.classList.add('finger');
      const button = battleButton(target);
      landed = {id: button?.id || '', hadCursor: !!button?.id && document.activeElement?.id === button.id};
    },
    tap(target, point) {
      // Among a VGC battle's targets, the pressed cell that names the Pokémon and its picked move takes the move back.
      if (!modal.open && inside($('target-user'), point)) {
        act('cancel');
        return false;
      }
      const button = battleButton(target);
      // A view's buttons, the Start and Select buttons, 💬 and the answers to a challenge are pressed by one tap.
      if (!button) return true;
      // An incoming challenge takes every button until it is answered, as it does for the controller.
      if (incomingChallenger() || button.disabled) return false;
      if (!landed.hadCursor || landed.id !== button.id) {
        button.focus({preventScroll: true});
        return false;
      }
      // The choice that was sent looks pressed. A tap on it takes it back, as B does.
      if (button.dataset.chosen === 'true' && button.closest('#choices[data-pending="true"]')) {
        $('undo').click();
        return false;
      }
      return true;
    },
    longPress(target) {
      const button =
        battleButton(target) ||
        (modal.open && modal.dataset.view === 'teams' ? target?.closest?.('button[id^="team-"][data-nav]') : null);
      if (!button || button.disabled || incomingChallenger()) return;
      button.focus({preventScroll: true});
      if (document.activeElement === button) act('info');
    },
    swipe(direction, target) {
      if (/^(INPUT|TEXTAREA)$/.test(target?.tagName || '')) return;
      const sideways = direction === 'left' || direction === 'right';
      if (modal.open) {
        if (sideways || !target?.closest?.('#modal')) return;
        if (modal.dataset.view === 'teams') turnTeamsPageBy(direction === 'up' ? 1 : -1);
        else if (modal.dataset.view === 'chat' || app.infoPage) act(direction === 'up' ? 'down' : 'up');
        return;
      }
      if (!sideways || !target?.closest?.('.command-panel')) return;
      if (target.closest('#choices .moves') && slideFoeMovesBy(direction === 'left' ? 1 : -1)) return;
      act(direction === 'left' ? 'foe' : 'home');
    },
  });
  // One tap on each opens its view. None of them takes the cursor: a press with the mouse or a finger that would move
  // the cursor to the button is stopped before it does.
  const opens = {'finger-select': 'tools', 'finger-start': 'battle', 'chat-unread': 'chat'};
  for (const [id, action] of Object.entries(opens)) {
    $(id).addEventListener('mousedown', event => event.preventDefault());
    $(id).addEventListener('click', () => {
      if (document.body.classList.contains('finger')) act(action);
    });
  }
}
