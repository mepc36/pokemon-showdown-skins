// A best-of-three series on the screen (v1.73.0): the overlay over the field between two games, and the words of the
// name lines. session.mjs follows the series itself (state.series).
import {isSeriesGameRoom} from '../protocol.mjs';
import {app} from '../app-state.js';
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
// that is so, the cursor sits on the Ready button, the d-pad moves nothing, and A presses the button (act in main.js).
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
  return `You ${sameUser(last.winner, app.config?.username) ? 'won' : 'lost'} game ${last.number}. ${score}`;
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
    $('series-waiting').textContent =
      `Waiting for ${app.arena?.foeName(app.config?.username || '') || 'your opponent'}…`;
    $('series-waiting').hidden = nowAsked;
    $('series-clock').textContent = clockWords(series);
  }
  // Where the cursor was is remembered when the question appears, and it goes back there once the question is
  // answered or gone (restoreAfterReady, after the screen is drawn again).
  if (nowAsked && !asked) returnTo = document.activeElement?.id || '';
  if (nowAsked && !modal.open && document.activeElement !== $('series-ready'))
    $('series-ready').focus({preventScroll: true});
  if (!nowAsked && asked) restore = returnTo;
  asked = nowAsked;
}
export function restoreAfterReady() {
  // Drawing the controls can move the cursor. While the question waits, the cursor belongs on the Ready button.
  if (readyAsked() && !modal.open && $('series-overlay') && !$('series-overlay').hidden) {
    $('series-ready').focus({preventScroll: true});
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
// The three name lines at the bottom of their side panel. A single battle reads your name, "vs.", their name.
// In a game of a series the lines read the game's number, your name with "vs." at its end, and their name; each name
// is followed by the games that player has won (v1.75.0; Martin, 2026-12-21: "dont put 'Game 1 game 2' etc between
// the names, put it above them. 3 lines. Game number, my name vs., their name. include vs. at end of my name").
// Until then the game's number stood between the two names, where "vs." stands in a single battle.
// The lines keep their number and their place, so nothing moves. The final score stays after the series.
export function nameLines(own, name) {
  const series = !app.fixture && isSeriesGameRoom(app.state.room) && app.state.series?.game ? app.state.series : null;
  if (!series)
    return `<span class="own-name">${escape(own)}</span><span>vs.</span><span class="their-name">${escape(name)}</span>`;
  const line = (kind, text, wins, after = '') =>
    `<span class="${kind} series-line"><span class="series-name">${escape(text)}</span><b class="series-wins">${wins}</b>${after}</span>`;
  return `<span class="series-game">Game ${series.game}</span>${line('own-name', own, series.own, '<span class="series-vs">vs.</span>')}${line('their-name', name, series.foe)}`;
}
