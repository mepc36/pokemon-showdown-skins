// The error view, the Errors view of the Select menu, the ⚠️ warning mark over the field, and `safe`, which reports
// an error thrown by a button's action.
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal} from '../ui.js';

// Errors in the app's own code are kept since the page loaded (newest first) and each one opens the error view at
// once, over whatever view was open, so the exact message can be read or screenshotted. B dismisses it.
// The Errors view in the Select menu lists them, four a page; Clear empties the list.
const errors = [];
export function reportError(error, where = '') {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  errors.unshift({at: new Date(), where, message, stack: error instanceof Error && error.stack ? error.stack : ''});
  if (errors.length > 50) errors.length = 50;
  showError(errors[0]);
}
const errorEntry = (entry, full) =>
  `<div class="error-entry"><small>${escape(entry.at.toLocaleTimeString())}${entry.where ? ` · ${escape(entry.where)}` : ''}</small><p>${escape(entry.message)}</p>${full && entry.stack ? `<pre class="error-stack">${escape(entry.stack)}</pre>` : ''}</div>`;
function showError(entry) {
  const returnTo = app.modalReturnFocus;
  if (modal.open) modal.close();
  showModal(
    'Error',
    `${errorEntry(entry, true)}<p class="small">B closes this. The Errors view in the Select menu keeps it.</p>`,
    'error',
  );
  // The cursor returns to where it was before any view opened, not to the view this one replaced.
  if (returnTo) app.modalReturnFocus = returnTo;
}
// Warnings (v1.53.0; Martin, 2026-12-03). A warning is one line in the Errors view. It opens nothing and stops nothing.
// So that it is seen, a small ⚠️ mark sits over the field with the number of warnings not looked at yet, like "⚠️2". It
// has the look of the 💬 unread-chat mark and stands at that mark's left, in the same row (v1.61.0; right above it
// before). Each has a place and a width of its own, so neither moves the other. Opening the Errors view takes the mark
// away. Each `cause` is written once per page load.
const warned = new Set();
let unseenWarnings = 0;
export function reportWarning(cause, message) {
  if (warned.has(cause)) return;
  warned.add(cause);
  errors.unshift({at: new Date(), where: 'warning', message, stack: ''});
  if (errors.length > 50) errors.length = 50;
  unseenWarnings++;
  // With the Errors view already open the new line joins it, and it counts as looked at.
  if (modal.open && modal.dataset.view === 'errors') showErrors();
  else updateWarningMark();
}
function updateWarningMark() {
  const mark = $('warning-mark');
  if (unseenWarnings) {
    mark.innerHTML = `⚠️<strong>${unseenWarnings}</strong>`;
    mark.setAttribute(
      'aria-label',
      `${unseenWarnings} ${unseenWarnings === 1 ? 'warning' : 'warnings'} in the Errors view`,
    );
  }
  mark.hidden = !unseenWarnings;
}
// The Errors view shows four lines a page, the newest first, and has one button, Clear, with the cursor on it (v1.87.0;
// Martin, 2026-12-27: "can we make them apgeable up and down using d pad arrows?", then "just have 1 button, clear. Put
// the cursor on it. Get rid of the X. Use up and down, not elft and right"). Down shows the four lines before, Up the
// four after; the first and the last page are ends. Left and Right do nothing, and B goes back to the Select menu. A
// finger turns the page with a swipe up or down (finger.js). Before, the view listed every line it kept in a body that
// only a finger could scroll: on the iPad the fifth line was cut off and Clear stood below the view's edge.
// Each of the four places has one fixed height and stays when it is empty, so the page line and Clear never move. A
// message too long for its place ends in dots; the error view that opens when an error happens shows it whole.
// The page line reads like "▲ Page 2 of 5 ▼", with an arrow at each side that has a page (the team list's line has ◀
// and ▶), and keeps its room on a list of one page.
// The view opens on the first page. Drawn again while it is open, for a new warning or after Clear, it keeps its page.
export const ERROR_SLOTS = 4;
let errorsPage = 0;
const errorPages = () => Math.max(1, Math.ceil(errors.length / ERROR_SLOTS));
function drawErrors(page) {
  unseenWarnings = 0;
  updateWarningMark();
  const pages = errorPages();
  errorsPage = Math.min(Math.max(page, 0), pages - 1);
  const shown = errors.slice(errorsPage * ERROR_SLOTS, (errorsPage + 1) * ERROR_SLOTS);
  showModal(
    'Errors',
    `<div id="errors-list" data-empty="${!errors.length}">${
      errors.length
        ? Array.from({length: ERROR_SLOTS}, (_, at) =>
            shown[at] ? errorEntry(shown[at], false) : '<div class="error-slot" aria-hidden="true"></div>',
          ).join('')
        : '<p class="empty-info">No errors since the page loaded.</p>'
    }</div>
    <p id="errors-page" class="challenge-notice" role="status" data-quiet="true" data-before="${errorsPage > 0}" data-after="${errorsPage < pages - 1}">${pages > 1 ? `Page ${errorsPage + 1} of ${pages}` : ''}</p>
    <div class="modal-actions">${btn('clear-errors', 'Clear', 'modal-actions', !errors.length)}</div>`,
    'errors',
  );
  $('clear-errors').onclick = () => {
    errors.length = 0;
    drawErrors(0);
  };
  // The cursor stands on Clear. With nothing to clear the button is off, and the cursor stands on the view itself.
  (errors.length ? $('clear-errors') : modal).focus({preventScroll: true});
}
export function showErrors() {
  drawErrors(modal.open && modal.dataset.view === 'errors' ? errorsPage : 0);
}
// `step` is 1 for the four lines before (the d-pad's Down) and -1 for the four after. It answers false at an end.
export function turnErrorsPage(step) {
  if (errorsPage + step < 0 || errorsPage + step >= errorPages()) return false;
  drawErrors(errorsPage + step);
  return true;
}
export const safe = fn => {
  try {
    fn();
  } catch (error) {
    reportError(error);
  }
};
