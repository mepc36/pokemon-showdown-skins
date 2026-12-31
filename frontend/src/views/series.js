// A best-of-three series on the screen (v1.73.0): the overlay over the field between two games, and the words of the
// name lines. session.mjs follows the series itself (state.series).
import {isSeriesGameRoom} from '../protocol.mjs';
import {app} from '../app-state.js';
import {ownUser} from '../battle-state.js';
import {$, escape, modal} from '../ui.js';
import {safe} from './errors.js';

const sameUser = (first, second) =>
  String(first || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '') ===
  String(second || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
// The series that is running, or null.
const running = () => (!app.fixture && app.state.series && !app.state.series.over ? app.state.series : null);
// The server has asked whether this player is ready for the next game, and the player has not answered yet. While
// that is so, the cursor starts on the Ready button, and A there presses it. Every button of the controller works
// as it does after any finished battle (v1.107.0): the top bumpers show his team row or theirs, the d-pad moves
// along the rows, and Y, ZL and ZR do their jobs. The Ready button is one more stop above the replay buttons
// (stepAtReady). The chat, the Start menu and the Select menu open as always.
export const readyAsked = () => !!app.state.authenticated && running()?.ready === false;

// The overlay over the field between two games (Martin, 2026-12-21: "yes" to the overlay where an incoming challenge
// shows Accept and Decline). Its first line says how the last game went and the series score. Under it stand the
// button "Ready for game N" and the seconds until the server starts that game whatever the answers. After A the
// button's place reads "Waiting for NAME…", in a line as tall as the button, so nothing moves.
// The element is made here, once, beside the search overlay, so the page's markup and its test copies need no change.
function overlay() {
  let node = $('series-overlay');
  if (node) return node;
  node = document.createElement('div');
  node.id = 'series-overlay';
  node.hidden = true;
  node.setAttribute('role', 'alertdialog');
  node.setAttribute('aria-labelledby', 'series-result');
  node.innerHTML =
    '<div id="series-result"></div><div class="series-next"><button id="series-ready" type="button"></button><span id="series-waiting" hidden></span><span id="series-clock" aria-label="Seconds until the next game starts"></span></div>';
  $('search-overlay').after(node);
  $('series-ready').onclick = () => pressReady();
  return node;
}
// "You won game 1. Series 1–0."
function resultWords(series) {
  const last = series.games.findLast(game => game.result !== 'playing'),
    score = `Series ${series.own}–${series.foe}.`;
  if (!last) return score;
  if (last.result === 'tied') return `Game ${last.number} was a tie. ${score}`;
  return `You ${sameUser(last.winner, ownUser()) ? 'won' : 'lost'} game ${last.number}. ${score}`;
}
// The seconds left as "0:31"; '' when the server has not said when the next game starts.
const clockWords = series => {
  if (!series.readyUntil) return '';
  const seconds = Math.max(0, Math.ceil((series.readyUntil - Date.now()) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
let returnTo = '';
let restore = '';
let asked = false;
// The button of the battle view the cursor stands on while the question waits; '' while it stands on the Ready
// button. The player puts the cursor there (duringPress), and a finger's tap can put it on a replay button.
let away = '';
// A button of the controller is being handled right now (duringPress). Whatever it does to the cursor stands.
let pressing = false;
const replayButtons = () => [...document.querySelectorAll('.replay-row button[data-nav]:not(:disabled)')];
const onReplayRow = () => {
  const active = document.activeElement;
  return active?.closest?.('.replay-row') ? active.id : '';
};
// While the question waits and no view is open, the cursor belongs where the player left it: on the button named by
// `away`, or else on the Ready button. A button that is gone, switched off or not shown gives the cursor back to the
// Ready button.
function settle() {
  const wanted = away ? $(away) : null;
  if (!wanted || wanted.disabled || !wanted.getClientRects().length) away = '';
  const target = away ? wanted : $('series-ready');
  if (document.activeElement !== target) target.focus({preventScroll: true});
}
// What the Ready button adds to the buttons of a finished battle while the question waits (v1.107.0; Martin,
// 2026-12-31: "i should be able to sdwitch bw their roster btns and my roster side when in bw games in bo3 format",
// and "yes" to every button working as it does after any finished battle, with the Ready button one stop above the
// replay buttons). It answers true when it has handled the button:
//   on the Ready button   A presses it; Down goes to the replay button right under it; Up, Left and Right do nothing
//   on a replay button    Up goes back to the Ready button
// Every other button is left to the battle view (act in main.js): the top bumpers show a team row, the d-pad moves
// along the replay buttons, the moves and the team row and round their ends, A presses a replay button, and Y, ZL
// and ZR do what they do after any finished battle. So Down from the replay buttons goes to the move row.
// Before: the d-pad reached only the replay buttons (v1.92.0), and the bumpers, B and Y did nothing; before v1.92.0
// the d-pad did nothing at all.
export function stepAtReady(action) {
  const active = document.activeElement,
    middle = element => element.getBoundingClientRect().left + element.offsetWidth / 2;
  if (active === $('series-ready')) {
    if (action === 'confirm') pressReady();
    else if (action === 'down') {
      const from = middle(active);
      replayButtons()
        .reduce(
          (best, button) => (!best || Math.abs(middle(button) - from) < Math.abs(middle(best) - from) ? button : best),
          null,
        )
        ?.focus({preventScroll: true});
    }
    return ['confirm', 'up', 'down', 'left', 'right'].includes(action);
  }
  if (action === 'up' && onReplayRow()) {
    $('series-ready').focus({preventScroll: true});
    return true;
  }
  return false;
}
// Runs what one button of the controller does (act in main.js). While the question waits and no view is open, the
// cursor stays wherever that button put it: no drawing of the view takes it back meanwhile, and its place is kept
// for the drawings that follow.
export function duringPress(run) {
  if (modal.open || !readyAsked()) {
    run();
    return;
  }
  pressing = true;
  try {
    run();
  } finally {
    pressing = false;
    const active = document.activeElement;
    if (active === $('series-ready')) away = '';
    else if (active?.id && active.matches('#choices button[data-nav]')) away = active.id;
    if (readyAsked() && !modal.open && $('series-overlay') && !$('series-overlay').hidden) settle();
  }
}
// `covered`: an incoming challenge is on the field, and it comes first.
export function drawSeries(covered = false) {
  const series = running(),
    shown = !!series && series.ready !== null && !covered,
    node = overlay();
  node.hidden = !shown;
  // While the overlay shows, both side panels and what stands in their columns are drawn over its dark cover
  // (v1.107.0; the rule for #arena-wrap[data-series] in styles.css has Martin's words).
  $('arena-wrap').dataset.series = String(shown);
  const nowAsked = shown && readyAsked();
  if (shown) {
    $('series-result').textContent = resultWords(series);
    $('series-ready').textContent = `Ready for game ${series.readyGame}`;
    $('series-ready').hidden = !nowAsked;
    $('series-waiting').textContent = `Waiting for ${app.arena?.foeName(ownUser()) || 'your opponent'}…`;
    $('series-waiting').hidden = nowAsked;
    $('series-clock').textContent = clockWords(series);
  }
  // Where the cursor was is remembered when the question appears, and it goes back there once the question is
  // answered or gone (restoreAfterReady, after the screen is drawn again).
  if (nowAsked && !asked) {
    returnTo = document.activeElement?.id || '';
    away = '';
  }
  // The cursor on a replay button stays there when the view is drawn again, also when a finger put it there.
  else if (nowAsked && !modal.open && !pressing && onReplayRow()) away = onReplayRow();
  if (nowAsked && !modal.open && !pressing && !away && document.activeElement !== $('series-ready'))
    $('series-ready').focus({preventScroll: true});
  if (!nowAsked && asked) restore = returnTo;
  asked = nowAsked;
}
export function restoreAfterReady() {
  // Drawing the controls can move the cursor. While the question waits, the cursor belongs on the Ready button, or
  // on the button the player took it to. A button that is being handled right now places the cursor itself.
  if (readyAsked() && !modal.open && $('series-overlay') && !$('series-overlay').hidden) {
    if (!pressing) settle();
    return;
  }
  if (!restore) return;
  const back = $(restore);
  restore = '';
  const active = document.activeElement;
  if (
    !modal.open &&
    back &&
    !back.disabled &&
    (!active || active === document.body || $('series-overlay')?.contains(active))
  )
    back.focus({preventScroll: true});
}
export function pressReady() {
  if (readyAsked()) safe(() => app.session.confirmReady());
}
// Once a second: the seconds left.
export function tickSeries() {
  const series = running();
  if (series && $('series-overlay') && !$('series-overlay').hidden) $('series-clock').textContent = clockWords(series);
}
// The name lines at the bottom of their side panel (v1.81.0; Martin, 2026-12-21: "get rid of the "vs." part in the
// bototm of opponent side panel. Also get rid of "Game 1" row. Just say Set: where it says Game Row. Also put colons
// after my user name and their username, so all in all Set: / mepc363636: 1 / toastifiedbread: 0").
//   a single battle     two lines: your name, their name. No line reads "vs." in any format.
//   a game of a series  three lines: "Set:", your name with a colon and the games you have won, and their name with a
//                       colon and the games they have won. The final score stays after the series.
// A long name is cut with dots, and its colon and number always show. The lines stand at the bottom of the panel, and
// the panel keeps the room of three lines, so nothing moves.
// Before: a single battle read your name, "vs.", their name; a game of a series read "Game 2", "NAME 1 vs.", "NAME 0"
// (v1.75.0).
export function nameLines(own, name) {
  const series = !app.fixture && isSeriesGameRoom(app.state.room) && app.state.series?.game ? app.state.series : null;
  if (!series) return `<span class="own-name">${escape(own)}</span><span class="their-name">${escape(name)}</span>`;
  const line = (kind, text, wins) =>
    `<span class="${kind} series-line"><span class="series-name">${escape(text)}</span><span class="series-colon">:</span><b class="series-wins">${wins}</b></span>`;
  return `<span class="series-set">Set:</span>${line('own-name', own, series.own)}${line('their-name', name, series.foe)}`;
}
