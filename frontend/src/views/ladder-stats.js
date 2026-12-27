// The Ladder stats view of the Select menu.
import {RANDOM} from '../formats.mjs';
import {PlayerRating} from '../rating.mjs';
import {readRecord, recordElo, resetRecord, sinceLabel} from '../record.mjs';
import {facts} from '../info-components.mjs';
import {app} from '../app-state.js';
import {ownUser} from '../battle-state.js';
import {$, escape, btn, modal, showModal} from '../ui.js';
import {formatLabel, formatKeys, serverFormat, showFormats} from './start-menu.js';

// Ladder stats: the ladder's own numbers from Showdown's public data (GXE, Elo, all-time wins and losses), and what
// this browser keeps (the peak Elo it has seen, and the wins and losses since the last reset). Reset clears those
// wins and losses and the last 10 results; it keeps the peak. Opening the view looks the rating up, so the peak is
// known before the first rated battle. There is no Refresh button: closing and opening the view looks it up again.
// Under the numbers comes the row of the last 10 results, oldest on the left, newest on the right, and under that the
// Format button, the last thing in the view (Martin, 2026-11-30). The view opens with the cursor on the Format button.
// The Reset button is the last cell of the row that holds the all-time and since-reset wins and losses.
// The Format button opens the list of formats; B there comes back here with the picked format's stats. Each
// format has its own rating, peak, wins, losses and last 10, and Reset clears only the shown format's.
// A rating belongs to one account and one format (v1.88.0: the account is whoever signed in).
const ratings = new Map();
function ratingFor(key) {
  const format = serverFormat(key)?.id || RANDOM.id,
    user = ownUser(),
    name = `${user.toLowerCase().replace(/[^a-z0-9]/g, '')}|${format}`;
  if (!ratings.has(name)) ratings.set(name, new PlayerRating(user, {format}));
  return ratings.get(name);
}
export function showStats(load = true) {
  const key = formatKeys().includes(app.statsFormat) ? app.statsFormat : RANDOM.key;
  const shown = ratingFor(key),
    format = serverFormat(key)?.id,
    name = serverFormat(key) ? formatLabel(key) : RANDOM.ladderName;
  if (load)
    void shown.load().then(() => {
      if (shown.status === 'ready') recordElo(localStorage, Math.round(shown.value.elo), format);
      if (modal.open && modal.dataset.view === 'stats') showStats(false);
    });
  const value = shown.status === 'ready' ? shown.value : null,
    record = readRecord(localStorage, format);
  const status =
    shown.status === 'loading'
      ? 'Loading your public ladder rating…'
      : shown.status === 'error'
        ? 'Could not load your rating. Open Ladder stats again to retry.'
        : shown.status === 'unrated'
          ? `No ${name} rating was returned for this account.`
          : '';
  // A redraw of the open view (the rating arrived, Reset was pressed) keeps the cursor where it is.
  const keep = modal.open && modal.dataset.view === 'stats' ? document.activeElement?.id : '';
  showModal(
    'Ladder stats',
    `<p class="info-kicker">${escape(ownUser() || 'Not signed in')} · ${escape(name)}${status ? ` · ${escape(status)}` : ''}</p>
    ${facts([
      ['GXE', value ? (value.gxe === null ? 'Unknown' : `${value.gxe}%`) : '—'],
      ['Elo', value ? Math.round(value.elo) : '—'],
      ['Peak Elo', record.peak ?? '—'],
    ])}
    <div class="stats-columns"><div><h3>All time</h3>${facts([
      ['Wins', value ? (value.wins ?? 'Unknown') : '—'],
      ['Losses', value ? (value.losses ?? 'Unknown') : '—'],
    ])}</div>
      <div><h3 id="record-since">${escape(sinceLabel(record.since))}</h3>${facts([
        ['Wins', record.wins],
        ['Losses', record.losses],
      ])}</div>
      <div class="stats-reset"><h3 aria-hidden="true">&nbsp;</h3>${btn('reset-record', 'Reset session', 'rating-actions')}</div></div>
    ${shown.checkedAt ? `<p class="small">Last successful check: ${escape(new Date(shown.checkedAt).toLocaleString())}.</p>` : ''}
    <p id="recent-results" class="recent-results" aria-label="Last 10 games, newest on the right">${record.recent.map(result => `<span data-result="${result}">${result}</span>`).join('')}</p>
    <div class="format-grid">${btn('stats-format', `Format: ${escape(formatLabel(key))}`, 'stats-format')}</div>`,
    'stats',
  );
  // The view opens with the cursor on the Format button, so a stray A never resets.
  ($(keep) || $('stats-format')).focus({preventScroll: true});
  $('reset-record').onclick = () => {
    resetRecord(localStorage, Date.now(), format);
    showStats(false);
  };
  $('stats-format').onclick = () => showFormats('stats');
}
