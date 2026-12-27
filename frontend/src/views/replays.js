// The Replays view of the Select menu (v1.92.0; Martin, 2026-12-27: "Should we save a certain amount of recent games'
// replays automatically?", and "yes" to a Replays view in the Select menu). It lists the replays of the last seven
// games (replays.mjs), the newest first, on one page ("we only want 1 page", "lets do 7 or 6"), in rows of the VGC
// team list's size and layout: one
// row for each replay, with a button in the first half that reads "YOUR NAME vs. THEIR NAME" and how the battle
// went, then the format with the game's number in a series, then the day and the time the battle ended ("game (1st
// 2nd 3rd), oiur name vs. their name, and time and date"). A opens the replay on Showdown's replay site in a new
// tab. Up and Down stop at the first and the last row. B goes back to the Select menu.
import {readReplays, replayTimeLabel, REPLAYS_LIMIT} from '../replays.mjs';
import {$, escape, btn, modal, showModal} from '../ui.js';

const RESULT_WORDS = {won: 'Won', lost: 'Lost', tied: 'Tie'};

const replayButton = replay =>
  `<span class="team-title">${escape(replay.own || 'You')} vs. ${escape(replay.foe || 'Opponent')}</span><small>${RESULT_WORDS[replay.result] || ''}</small>`;
const replayFormat = replay =>
  `<span class="team-used">${replay ? escape([replay.format, replay.game ? `Game ${replay.game}` : ''].filter(Boolean).join(', ')) : ''}</span>`;
const replayTime = replay => `<span class="team-used">${replay ? escape(replayTimeLabel(replay.time)) : ''}</span>`;

export function showReplays() {
  const shown = readReplays(localStorage);
  showModal(
    'Replays',
    shown.length
      ? `<div id="replay-list" class="recent-users" aria-label="The replays of your last games, the newest first">${Array.from(
          {length: REPLAYS_LIMIT},
          (_, at) =>
            (shown[at]
              ? btn(`replay-${at + 1}`, replayButton(shown[at]), `replay-${at + 1}`)
              : `<button class="recent-empty" disabled aria-hidden="true"></button>`) +
            replayFormat(shown[at]) +
            replayTime(shown[at]),
        ).join('')}</div>
    <p class="small">A opens a replay on Showdown's replay site. The app keeps the replays of your last ${REPLAYS_LIMIT} games.</p>`
      : '<p class="empty-info">No replay is saved yet.</p>',
    'replays',
  );
  shown.forEach((replay, at) => {
    $(`replay-${at + 1}`).onclick = () => window.open(replay.url, '_blank', 'noopener');
  });
  // The cursor stands on the newest replay. With no replay it stands on the view itself.
  ($('replay-1') || modal).focus({preventScroll: true});
}
// The d-pad in the view. Nothing wraps round, as in the team list: Up on the first row and Down on the last go
// nowhere, and Left and Right do nothing. It answers true when the press is dealt with here.
export function replaysEnd(direction) {
  const rows = [...document.querySelectorAll('#replay-list button[id^="replay-"]')],
    at = rows.indexOf(document.activeElement);
  return (
    direction === 'left' ||
    direction === 'right' ||
    (direction === 'up' && at <= 0) ||
    (direction === 'down' && at === rows.length - 1)
  );
}
