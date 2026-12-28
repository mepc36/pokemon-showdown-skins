// The Replays view of the Select menu (v1.92.0; Martin, 2026-12-27: "Should we save a certain amount of recent games'
// replays automatically?", and "yes" to a Replays view in the Select menu). It lists the saved replays (replays.mjs),
// the newest first, seven a page, in rows of the VGC team list's size and layout. Since v1.94.0 the app keeps the
// last 50, so the view has pages, turned with Left and Right as the team list's are (Martin: "yes do that"); a line
// over the list says which page is on, like "◀ Page 2 of 8 ▶". Up and Down walk the page's rows. One
// row for each replay. Its columns stand in the team list's order, so what the two lists share is in the same
// place (v1.93.0; Martin, 2026-12-27: "Order the columns as similarly as possible to the teams selection one"):
//   the button    "YOUR NAME vs. THEIR NAME", then in small letters the format with the game's number in a series
//                 ("game (1st 2nd 3rd), oiur name vs. their name"), where a team's button has its regulation
//   the icons     your own Pokémon in that battle, where a team's row has its six
//   the result    Won in green, Lost in red or Tie in gray, in a column of its own ("break out the win/loss/tie into its own columns"); the
//                 team list has no such column
//   the time      the day and the time the battle ended, last, where a team's row has the day it was last used
// A opens the replay on Showdown's replay site in a new tab. Up and Down stop at the page's first and last row.
// B goes back to the Select menu. In v1.92.0 the result stood in the button and the format in a column of its own.
// The icons (v1.93.0; Martin, 2026-12-27: "CAn we also add a column that lists the icon sprites of the pokemon we
// used? As similar as possible to what we do for team selection"): the team list's own cell of icons, right after
// the button as there. A random battle's row has your six and a VGC battle's row the four you brought. A replay
// saved before v1.93.0 has no names, and its cell is empty.
import {readReplays, replayTimeLabel} from '../replays.mjs';
import {$, escape, btn, modal, showModal} from '../ui.js';
import {pokemonIcons} from './vgc-teams.js';

const RESULT_WORDS = {won: 'Won', lost: 'Lost', tied: 'Tie'};

// The format reads as the team list's buttons read it, with no "VGC" before the regulation.
const replayFormat = replay =>
  [replay.format.replace(/^VGC /, ''), replay.game ? `Game ${replay.game}` : ''].filter(Boolean).join(', ');
const replayButton = replay =>
  `<span class="team-title">${escape(replay.own || 'You')} vs. ${escape(replay.foe || 'Opponent')}</span><small>${escape(replayFormat(replay))}</small>`;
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
    <div id="replay-list" class="recent-users" aria-label="The replays of your last games, the newest first">${Array.from(
      {length: REPLAY_ROWS},
      (_, at) =>
        (shown[at]
          ? btn(`replay-${at + 1}`, replayButton(shown[at]), `replay-${at + 1}`)
          : `<button class="recent-empty" disabled aria-hidden="true"></button>`) +
        pokemonIcons(shown[at]?.pokemon) +
        replayResult(shown[at]) +
        replayTime(shown[at]),
    ).join('')}</div>`
      : '<p class="empty-info">No replay is saved yet.</p>',
    'replays',
  );
  shown.forEach((replay, at) => {
    $(`replay-${at + 1}`).onclick = () => window.open(replay.url, '_blank', 'noopener');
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
