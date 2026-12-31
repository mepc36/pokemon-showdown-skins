// The Replays view of the Select menu (v1.92.0; Martin, 2026-12-27: "Should we save a certain amount of recent games'
// replays automatically?", and "yes" to a Replays view in the Select menu). It lists the saved replays (replays.mjs),
// the newest first, seven a page, in rows of the VGC team list's size. Since v1.94.0 the app keeps the
// last 50, so the view has pages, turned with Left and Right as the team list's are (Martin: "yes do that"); a line
// over the list says which page is on, like "◀ Page 2 of 8 ▶". Up and Down walk the page's rows.
// Since v1.103.0 a row of headers stands over the list (Martin, 2026-12-30: "add column headers at top, like
// Opponent, Mons, Team Name, Result, Time, etc."), and each replay's row has six columns:
//   Opponent    the button, with their user name alone ("we dont need MY_USER_NAME vs. THEIR_USER_NAME, just write
//               their user name")
//   Format      the format with the game's number in a series, as plain words ("Put the format in its own column,
//               not as a label on the game button"); with no "VGC" before the regulation, as in the team list
//   Mons        the icons of your own Pokémon in that battle: your six in a random battle, the four you brought in a
//               VGC battle (v1.93.0); a replay saved before v1.93.0 has none
//   Team Name   the name of the team you sent for a VGC battle, and "N/A" in a random battle ("For team name imn
//               random battles jsut write N/A"); a VGC replay saved before v1.103.0 has no name, and its cell is empty
//   Result      Won in green, Lost in red or Tie in gray
//   Time        the day and the time the battle ended, like "Dec 30, 11:26 AM", last
// The button, the icons and the time stand in the team list's order (the design guideline about columns two lists
// share); the columns the team list does not have stand between them.
// A plays the replay in the app when its battle is kept (v1.104.0), and otherwise opens it on Showdown's replay site
// in a new tab. Up and Down stop at the page's first and last row.
// B goes back to the Select menu. Until v1.103.0 the button read "YOUR NAME vs. THEIR NAME" with the format in small
// letters, and the list had no headers and no team's name.
// Favorites and deleting (v1.105.0; Martin, 2026-12-30: "replay mgmt -- deletions? favoriting? sorting?. i bring
// these up so that its easy to recall replays. maybe favorites would also avoid beign deleted. We would need a
// "favorites only" sorting button then. We also might want ability to delete replays. However we need to keep UI clean
// and flat (not a ton of submenus, maybe only a confirmation one), so lets mock these up firsst", then "Ye si like
// replay mockups" and "build item 2"):
//   the star     a narrow column right after the opponent's button: ★ on a favorite, ☆ otherwise. Y on a row switches
//                it. A favorite is never dropped from the list (replays.mjs).
//   the tabs     "All" and "★ Favorites" at the right end of the page line. The top bumpers switch between them, the
//                left one to All and the right one to Favorites, as they switch sides on the battle view. The
//                Favorites tab lists only the starred replays, the newest first, in the same rows and pages.
//   deleting     X on a row opens the one view under this one, "Delete this replay?", with the replay's words and two
//                buttons: "Keep replay", which has the cursor, and a red "Delete replay". B there, and Keep, go back
//                to the list with the cursor on that replay. Delete takes the replay off the list and drops its kept
//                battle; its page on Showdown stays. The cursor then stands on the replay that took its place.
//   the keys     a line under the list says what A, Y, X and the bumpers do here.
// The controller and the keyboard only: he shelved new features for the iPad's finger on 2026-12-31, so no tab and no
// star can be tapped.
import {readReplays, replayTimeLabel, setReplayFavorite, forgetReplay} from '../replays.mjs';
import {dropReplayLog} from '../replay-logs.js';
import {RANDOM} from '../formats.mjs';
import {$, escape, btn, modal, showModal} from '../ui.js';
import {pokemonIcons} from './vgc-teams.js';
import {canWatch, watchReplay} from '../saved-battle.js';

const RESULT_WORDS = {won: 'Won', lost: 'Lost', tied: 'Tie'};

// The format reads as the team list's buttons read it, with no "VGC" before the regulation.
const replayFormat = replay =>
  [replay.format.replace(/^VGC /, ''), replay.game ? `Game ${replay.game}` : ''].filter(Boolean).join(', ');
const replayButton = replay => `<span class="team-title">${escape(replay.foe || 'Opponent')}</span>`;
// A column of plain words. An empty place of the page keeps its cells, with nothing in them.
const replayWords = text => `<span class="team-used">${escape(text || '')}</span>`;
// A random battle has no team of your own.
const replayTeam = replay => (replay.format === RANDOM.label ? 'N/A' : replay.team);
const HEADERS = ['Opponent', 'Format', 'Mons', 'Team Name', 'Result', 'Time'];
// The star's column stands right after the opponent's and has no header word.
const replayHeaders = () =>
  HEADERS.map(
    (word, at) =>
      `<span class="replay-head" role="columnheader">${word}</span>${at ? '' : '<span class="replay-star-head" aria-hidden="true"></span>'}`,
  ).join('');
// A replay's star: ★ on a favorite, ☆ otherwise. An empty place of the page keeps the cell, with nothing in it.
const replayStar = replay =>
  `<span class="replay-star" data-on="${!!replay?.favorite}"${replay ? ` aria-label="${replay.favorite ? 'Favorite' : 'Not a favorite'}"` : ' aria-hidden="true"'}>${replay ? (replay.favorite ? '★' : '☆') : ''}</span>`;
const replayTabs = tab =>
  `<span class="replay-tabs" aria-label="Which replays are listed"><span class="replay-tab" data-tab="all" data-on="${tab === 'all'}">All</span><span class="replay-tab" data-tab="favorites" data-on="${tab === 'favorites'}">★ Favorites</span></span>`;
const REPLAY_KEYS =
  '<p class="replay-keys" aria-label="A watches a replay, Y marks it a favorite, X deletes it, and the top bumpers switch between all replays and the favorites"><span><b>A</b>Watch</span><span><b>Y</b>★ Favorite</span><span><b>X</b>Delete</span><span><b>L</b><b>R</b>All / Favorites</span></p>';
// The result's word has its color (Martin, 2026-12-27: "Show "Won woird in green, lost word in red, and tie in
// gray"): the stylesheet reads data-result.
const replayResult = replay =>
  `<span class="team-used" data-result="${replay?.result || ''}">${replay ? RESULT_WORDS[replay.result] || '' : ''}</span>`;
const replayTime = replay => `<span class="team-used">${replay ? escape(replayTimeLabel(replay.time)) : ''}</span>`;

export const REPLAY_ROWS = 7;
let replaysPage = 0;
// 'all' or 'favorites': which replays the view lists.
let replaysTab = 'all';
// The replays of the page on screen, in their rows' order.
let shownReplays = [];
// The replay the delete view asks about, and the row it stood in.
let asked = null;
const listed = () => readReplays(localStorage).filter(replay => replaysTab === 'all' || replay.favorite);

// `back`: the view is drawn again from the delete view, and keeps its tab and its page. `row`: the row the cursor
// takes then; a row with no replay hands the cursor to the page's last replay.
export function showReplays({back = false, row = 0} = {}) {
  // Opened from the Select menu the view shows all replays and its first page; a page turn, a star and a tab draw
  // it again and keep the page.
  const reopen = (modal.open && modal.dataset.view === 'replays') || back;
  if (!reopen) {
    replaysPage = 0;
    replaysTab = 'all';
  }
  const all = readReplays(localStorage),
    list = listed(),
    pages = Math.max(1, Math.ceil(list.length / REPLAY_ROWS));
  replaysPage = Math.min(replaysPage, pages - 1);
  const shown = list.slice(replaysPage * REPLAY_ROWS, (replaysPage + 1) * REPLAY_ROWS);
  shownReplays = shown;
  const focusId = row ? `replay-${row}` : reopen ? document.activeElement?.id || '' : '';
  // The page line says which page is on, or that the Favorites tab is empty.
  const status = pages > 1 ? `Page ${replaysPage + 1} of ${pages}` : list.length ? '' : 'No favorite yet';
  showModal(
    'Replays',
    all.length
      ? `<div class="replays-top"><p id="replays-status" class="challenge-notice" role="status" data-quiet="true" data-before="${replaysPage > 0}" data-after="${replaysPage < pages - 1}">${status}</p>${replayTabs(replaysTab)}</div>
    <div id="replay-list" class="recent-users" aria-label="${replaysTab === 'all' ? 'The replays of your last games, the newest first' : 'Your favorite replays, the newest first'}">${replayHeaders()}${Array.from(
      {length: REPLAY_ROWS},
      (_, at) =>
        (shown[at]
          ? btn(`replay-${at + 1}`, replayButton(shown[at]), `replay-${at + 1}`)
          : `<button class="recent-empty" disabled aria-hidden="true"></button>`) +
        replayStar(shown[at]) +
        replayWords(shown[at] ? replayFormat(shown[at]) : '') +
        pokemonIcons(shown[at]?.pokemon) +
        replayWords(shown[at] ? replayTeam(shown[at]) : '') +
        replayResult(shown[at]) +
        replayTime(shown[at]),
    ).join('')}</div>${REPLAY_KEYS}`
      : '<p class="empty-info">No replay is saved yet.</p>',
    'replays',
  );
  // A plays the replay in the app when its battle is kept in this browser and no battle, search, challenge or series
  // of your own is under way (v1.104.0, saved-battle.js). Otherwise A opens it on Showdown's replay site in a new
  // tab, as A always did: a replay saved before v1.104.0 has no battle kept. Which of the two it is, is decided in
  // the press itself, because a browser opens a new tab only then.
  shown.forEach((replay, at) => {
    $(`replay-${at + 1}`).onclick = () => {
      if (canWatch(replay)) void watchReplay(replay);
      else window.open(replay.url, '_blank', 'noopener');
    };
  });
  // The cursor stands on the newest replay. After a page turn it keeps its row, or takes the page's last row when
  // the page is shorter. With no replay it stands on the view itself.
  const rows = [...document.querySelectorAll('#replay-list button[id^="replay-"]')];
  ($(focusId) || (focusId ? rows.at(-1) : rows[0]) || modal).focus({preventScroll: true});
}
// The replay under the cursor, with its row's number, or null when the cursor is on no replay.
function replayUnderCursor() {
  const row = Number(document.activeElement?.id?.match(/^replay-(\d+)$/)?.[1] || 0);
  return shownReplays[row - 1] ? {replay: shownReplays[row - 1], row} : null;
}
// Y: the replay under the cursor becomes a favorite, or stops being one. The cursor stays on its row; on the
// Favorites tab the replay leaves the list, and the cursor takes the replay that moved into its row.
export function toggleReplayFavorite() {
  const under = replayUnderCursor();
  if (!under) return;
  setReplayFavorite(localStorage, under.replay.url, !under.replay.favorite);
  showReplays({back: true, row: under.row});
}
// The top bumpers: the left one lists all replays, the right one the favorites. The tab that is on already stays.
export function switchReplaysTab(tab) {
  if (tab === replaysTab || !readReplays(localStorage).length) return;
  replaysTab = tab;
  replaysPage = 0;
  showReplays({back: true, row: 1});
}
// X: the view that asks before a replay is deleted. "Keep replay" has the cursor.
export function askDeleteReplay() {
  const under = replayUnderCursor();
  if (!under) return;
  asked = under;
  const {replay} = under;
  const words = [
    replayFormat(replay),
    replayTeam(replay),
    RESULT_WORDS[replay.result] || '',
    replayTimeLabel(replay.time),
  ]
    .filter(word => word && word !== 'N/A')
    .map(escape)
    .join(' · ');
  showModal(
    'Delete this replay?',
    `<p class="replay-asked"><strong>${escape(replay.foe || 'Opponent')}</strong>${replay.favorite ? ' <span class="replay-star" data-on="true" aria-label="Favorite">★</span>' : ''}</p>
    <p class="replay-asked-words">${words}</p>
    <p class="replay-asked-note">It is taken off this list and can no longer be watched in the app. Its page on Showdown stays.</p>
    <div class="replay-asked-buttons">${btn('keep-replay', 'Keep replay', 'replay-asked')}${btn('delete-replay', 'Delete replay', 'replay-asked', false, 'class="forfeit-battle"')}</div>`,
    'replaydelete',
  );
  $('keep-replay').onclick = () => backToReplays();
  $('delete-replay').onclick = () => {
    forgetReplay(localStorage, replay.url);
    void dropReplayLog(replay.url);
    backToReplays();
  };
  $('keep-replay').focus({preventScroll: true});
}
// From the delete view back to the list, on the same tab and page, with the cursor on the row the replay stood in.
export function backToReplays() {
  const row = asked?.row || 1;
  asked = null;
  showReplays({back: true, row});
}
// `step` is 1 for the seven replays before and -1 for the seven after; a finger's sideways swipe calls this too. The
// first and the last page are ends.
export function turnReplaysPageBy(step) {
  const pages = Math.ceil(listed().length / REPLAY_ROWS);
  if (replaysPage + step < 0 || replaysPage + step >= pages) return;
  replaysPage += step;
  showReplays();
}
// The d-pad in the view. Left and Right turn the page. Nothing wraps round, as in the team list: Up on the page's
// first row and Down on its last go nowhere. It answers true when the press is dealt with here.
export function turnReplaysPage(direction) {
  const rows = [...document.querySelectorAll('#replay-list button[id^="replay-"]')],
    at = rows.indexOf(document.activeElement);
  if (direction === 'left' || direction === 'right') {
    turnReplaysPageBy(direction === 'right' ? 1 : -1);
    return true;
  }
  return (direction === 'up' && at <= 0) || (direction === 'down' && at === rows.length - 1);
}
