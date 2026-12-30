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
import {readReplays, replayTimeLabel} from '../replays.mjs';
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
const replayHeaders = () =>
  HEADERS.map(word => `<span class="replay-head" role="columnheader">${word}</span>`).join('');
// The result's word has its color (Martin, 2026-12-27: "Show "Won woird in green, lost word in red, and tie in
// gray"): the stylesheet reads data-result.
const replayResult = replay =>
  `<span class="team-used" data-result="${replay?.result || ''}">${replay ? RESULT_WORDS[replay.result] || '' : ''}</span>`;
const replayTime = replay => `<span class="team-used">${replay ? escape(replayTimeLabel(replay.time)) : ''}</span>`;

export const REPLAY_ROWS = 7;
let replaysPage = 0;

export function showReplays() {
  // Opened from the Select menu the view shows its first page; a page turn draws it again and keeps the page.
  const reopen = modal.open && modal.dataset.view === 'replays';
  if (!reopen) replaysPage = 0;
  const all = readReplays(localStorage),
    pages = Math.max(1, Math.ceil(all.length / REPLAY_ROWS));
  replaysPage = Math.min(replaysPage, pages - 1);
  const shown = all.slice(replaysPage * REPLAY_ROWS, (replaysPage + 1) * REPLAY_ROWS);
  const focusId = reopen ? document.activeElement?.id || '' : '';
  showModal(
    'Replays',
    all.length
      ? `<p id="replays-status" class="challenge-notice" role="status" data-quiet="true" data-before="${replaysPage > 0}" data-after="${replaysPage < pages - 1}">${pages > 1 ? `Page ${replaysPage + 1} of ${pages}` : ''}</p>
    <div id="replay-list" class="recent-users" aria-label="The replays of your last games, the newest first">${replayHeaders()}${Array.from(
      {length: REPLAY_ROWS},
      (_, at) =>
        (shown[at]
          ? btn(`replay-${at + 1}`, replayButton(shown[at]), `replay-${at + 1}`)
          : `<button class="recent-empty" disabled aria-hidden="true"></button>`) +
        replayWords(shown[at] ? replayFormat(shown[at]) : '') +
        pokemonIcons(shown[at]?.pokemon) +
        replayWords(shown[at] ? replayTeam(shown[at]) : '') +
        replayResult(shown[at]) +
        replayTime(shown[at]),
    ).join('')}</div>`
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
// `step` is 1 for the seven replays before and -1 for the seven after; a finger's sideways swipe calls this too. The
// first and the last page are ends.
export function turnReplaysPageBy(step) {
  const pages = Math.ceil(readReplays(localStorage).length / REPLAY_ROWS);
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
