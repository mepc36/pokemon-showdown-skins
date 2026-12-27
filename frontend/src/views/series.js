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
// that is so, the cursor sits on the Ready button, and A presses the button (act in main.js). The d-pad takes the
// cursor to the replay buttons of the game that just ended and back (moveFromReady), and nowhere else.
// The chat, the Start menu and the Select menu still open.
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
// The replay button the cursor stands on while the question waits; '' while it stands on the Ready button.
let away = '';
const replayButtons = () => [...document.querySelectorAll('.replay-row button[data-nav]:not(:disabled)')];
const onReplayRow = () => {
  const active = document.activeElement;
  return active?.closest?.('.replay-row') ? active.id : '';
};
// The d-pad while the question waits (v1.92.0; Martin, 2026-12-27: "Allow us to navigate to the replay buttons when
// in between games of a bo3 fortmat right now we cant we stay stuck on. start next game butotn"). Down from the Ready
// button goes to the replay button right under it; Left and Right move along the replay buttons, round the ends as
// on every row of the battle view; Up goes back to the Ready button. Down from the replay buttons goes nowhere:
// the move row and the team rows stay out of reach until the question is answered. Before, the d-pad did nothing.
export function moveFromReady(direction) {
  const row = replayButtons(),
    at = row.indexOf(document.activeElement),
    middle = element => element.getBoundingClientRect().left + element.offsetWidth / 2;
  let target = null;
  if (at < 0) {
    const from = middle($('series-ready'));
    if (direction === 'down')
      target = row.reduce(
        (best, button) => (!best || Math.abs(middle(button) - from) < Math.abs(middle(best) - from) ? button : best),
        null,
      );
  } else if (direction === 'up') target = $('series-ready');
  else if (direction === 'left' || direction === 'right')
    target = row[(at + (direction === 'left' ? -1 : 1) + row.length) % row.length];
  if (!target) return;
  target.focus({preventScroll: true});
  away = onReplayRow();
}
// A while the question waits: it presses the replay button under the cursor, or else the Ready button.
export function confirmAtReady() {
  if (onReplayRow()) document.activeElement.click();
  else pressReady();
}
// `covered`: an incoming challenge is on the field, and it comes first.
export function drawSeries(covered = false) {
  const series = running(),
    shown = !!series && series.ready !== null && !covered,
    node = overlay();
  node.hidden = !shown;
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
  else if (nowAsked && !modal.open) away = onReplayRow();
  if (nowAsked && !modal.open && !away && document.activeElement !== $('series-ready'))
    $('series-ready').focus({preventScroll: true});
  if (!nowAsked && asked) restore = returnTo;
  asked = nowAsked;
}
export function restoreAfterReady() {
  // Drawing the controls can move the cursor. While the question waits, the cursor belongs on the Ready button, or
  // on the replay button it was taken to.
  if (readyAsked() && !modal.open && $('series-overlay') && !$('series-overlay').hidden) {
    const replayButton = away ? $(away) : null;
    if (!replayButton || replayButton.disabled) away = '';
    (away ? replayButton : $('series-ready')).focus({preventScroll: true});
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
