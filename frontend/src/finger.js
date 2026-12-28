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
//   B, to close a view                  the × of the view, which shows only while the finger's buttons show (v1.87.0)
//   B, to cancel a search               a tap on the words "Finding an opponent…" over the field; the Start menu
//                                       then opens, as it does for B
//   B, to cancel a sent challenge       a tap on the words "Waiting for NAME" over the field; the Start menu then
//                                       opens, as it does for B (v1.83.0)
//   Y                                   a long press on a move, a Pokémon, or a team in the VGC team list
//   top bumpers                         a swipe left or right anywhere in the battle view shows the other team's row
//   Left and Right past their 4th move  a swipe on their move row, while it has moves hidden on the side the swipe uncovers
//   Up and Down in a view               a swipe up or down on a Pokémon's page, the chat or the Errors view
//   Left and Right in the chat          a swipe left or right picks the next spot of the turn's row; a tap on a
//                                       spot picks it
//   Left and Right in the team list     a swipe left or right turns the VGC team list's page
//   Left and Right in the damage calc   a swipe left or right picks the next set button; a tap on one picks it
//   Start, Select, X                    the Select, Start and Chat buttons, in one row at the bottom of his own side
//                                       panel; a tap on the 💬 mark of an unread message opens the chat too
//
// A swipe up shows what comes next, as a page moves under a finger: it is the d-pad's Down.
//
// The battle view's buttons are pressed here, with the button's own click, and not by the browser (v1.62.0): the
// browser is told to do nothing more for a tap on one of them (touch.mjs says why). So the cursor stays on the button
// that was tapped, on the iPad too.
//
// Start, Select and Chat, and a view's × (v1.87.0), show while `body.finger` is set (styles.css). It is set when the page loads on a device whose
// browser reports a touch screen, and by every touch. It is taken off when the controller or a key is used (v1.62.0;
// Martin, 2026-12-07: "the select and start buttons only come up after i press the screen", then yes to "show as soon
// as the page loads on the iPad, and go away at the first controller press"). The cursor never lands on the three.
import {$, modal} from './ui.js';
import {app} from './app-state.js';
import {startTouch} from './touch.mjs';
import {incomingChallenger} from './views/start-menu.js';
import {slideFoeMovesBy} from './views/move-row.js';
import {turnTeamsPageBy} from './views/vgc-teams.js';
import {turnReplaysPageBy} from './views/replays.js';
import {stepChatSpot} from './views/chat.js';
import {stepCalcSet} from './views/calc.js';

let touches = null;
// The controller or a key was used (main.js): the finger's buttons go away again, and nothing of the last touch is
// kept, so that a press of A is never taken for the click that follows a tap.
export function controllerUsed() {
  document.body.classList.remove('finger');
  touches?.forget();
}
// A button of the battle view that the cursor can land on: a move, a Pokémon, Tera or Mega, a target, a replay button.
// A move that hits several Pokémon has a button for each of them and the cursor stands on the first (doubles-view.js);
// a touch on any of the others counts for that first one.
const battleButton = target => {
  if (modal.open) return null;
  const linked = target?.closest?.('#targets .target-linked');
  return (
    (linked
      ? linked.parentElement.querySelector('.target-cell[data-nav]')
      : target?.closest?.('#choices button[data-nav]')) || null
  );
};
const inside = (element, point) => {
  const box = element?.getBoundingClientRect();
  return !!box && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
};

export function startFinger(act) {
  // A device with a touch screen shows the finger's buttons from the start. This is what the browser reports about
  // the device's own hardware, not a guess from its name.
  if (window.matchMedia?.('(any-pointer: coarse)').matches) document.body.classList.add('finger');
  // The button the finger came down on, and whether the cursor was on it then.
  let landed = {id: '', hadCursor: false};
  // The button the finger is on, as it stands on the page now (v1.62.1). The battle view is drawn again at every step
  // of the field's animation, and a VGC battle's move row and target cells are written anew each time. So the button
  // that was touched can have been replaced by the time the finger leaves, and what was touched is then no longer on
  // the page. The button of the same name that took its place is the one the finger is on.
  const touched = target => battleButton(target) || (landed.id ? battleButton($(landed.id)) : null);
  touches = startTouch({
    start(target) {
      document.body.classList.add('finger');
      const button = battleButton(target);
      landed = {id: button?.id || '', hadCursor: !!button?.id && document.activeElement?.id === button.id};
    },
    tap(target, point) {
      // While the app is finding an opponent, a tap on the words "Finding an opponent…" cancels the search and opens
      // the Start menu, as B does (v1.75.0; Martin, 2026-12-21, yes to it). A tap anywhere else on the darkened field
      // does nothing.
      if (!modal.open && app.state.searching && inside($('search-overlay').firstElementChild, point)) {
        act('cancel');
        return false;
      }
      // While a challenge this account sent waits for its answer, a tap on the words "Waiting for NAME" cancels it
      // and opens the Start menu, as B does (v1.83.0). A tap anywhere else on the field does nothing more than before.
      if (
        !modal.open &&
        app.state.challengeTo &&
        $('challenge-overlay').dataset.waiting === 'true' &&
        !$('challenge-overlay').hidden &&
        inside($('challenge-status'), point)
      ) {
        act('cancel');
        return false;
      }
      // Among a VGC battle's targets, the pressed cell that names the Pokémon and its picked move takes the move back.
      if (!modal.open && inside($('target-user'), point)) {
        act('cancel');
        return false;
      }
      const button = touched(target);
      // A view's buttons, the Start, Select and Chat buttons and the answers to a challenge are pressed by one tap,
      // which the browser makes into a click as it always did.
      if (!button) return true;
      // An incoming challenge takes every button until it is answered, as it does for the controller.
      if (incomingChallenger() || button.disabled) return false;
      if (!landed.hadCursor || landed.id !== button.id) button.focus({preventScroll: true});
      // The choice that was sent looks pressed. A tap on it takes it back, as B does.
      else if (button.dataset.chosen === 'true' && button.closest('#choices[data-pending="true"]')) $('undo').click();
      else button.click();
      return false;
    },
    longPress(target) {
      const button =
        touched(target) ||
        (modal.open && modal.dataset.view === 'teams' ? target?.closest?.('button[id^="team-"][data-nav]') : null);
      if (!button || button.disabled || incomingChallenger()) return;
      button.focus({preventScroll: true});
      if (document.activeElement === button) act('info');
    },
    swipe(direction, target) {
      if (/^(INPUT|TEXTAREA)$/.test(target?.tagName || '')) return;
      const sideways = direction === 'left' || direction === 'right';
      if (modal.open) {
        if (!target?.closest?.('#modal')) return;
        // The chat's spots and the team list's pages follow the finger: a swipe to the left picks the next spot at
        // the right, and shows the team list's next page.
        if (sideways) {
          if (modal.dataset.view === 'chat') stepChatSpot(direction === 'left' ? 1 : -1);
          else if (modal.dataset.view === 'teams') turnTeamsPageBy(direction === 'left' ? 1 : -1);
          else if (modal.dataset.view === 'replays') turnReplaysPageBy(direction === 'left' ? 1 : -1);
          else if (modal.dataset.view === 'calc') stepCalcSet(direction === 'left' ? 1 : -1);
          return;
        }
        if (['chat', 'errors'].includes(modal.dataset.view) || app.infoPage) act(direction === 'up' ? 'down' : 'up');
        return;
      }
      if (!sideways) return;
      // On their move row a swipe first uncovers the moves hidden on that side. With none there, it is a swipe like
      // any other.
      if (target?.closest?.('#choices .moves') && slideFoeMovesBy(direction === 'left' ? 1 : -1)) return;
      // Anywhere in the battle view a sideways swipe shows the other team's row, whichever way it goes (Martin,
      // 2026-12-07: "whenever i swipe anywhere i should go to opponents roster buttons, not just when i swipe on
      // roster btn row").
      const shown = document.querySelector('#choices .team-row:not([hidden])')?.dataset.side;
      act(shown === 'opponent' ? 'home' : 'foe');
    },
  });
  // One tap on each opens its view. None of them takes the cursor: a press with the mouse or a finger that would move
  // the cursor to the button is stopped before it does.
  const opens = {'finger-select': 'tools', 'finger-start': 'battle', 'finger-chat': 'chat', 'chat-unread': 'chat'};
  for (const [id, action] of Object.entries(opens)) {
    $(id).addEventListener('mousedown', event => event.preventDefault());
    $(id).addEventListener('click', () => {
      if (document.body.classList.contains('finger')) act(action);
    });
  }
}
