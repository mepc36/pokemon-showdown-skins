// The error view, the Errors view of the Select menu, the ⚠️ warning mark over the field, and `safe`, which reports
// an error thrown by a button's action.
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal} from '../ui.js';

// Errors in the app's own code are kept since the page loaded (newest first) and each one opens the error view at
// once, over whatever view was open, so the exact message can be read or screenshotted. B dismisses it.
// The Errors view in the Select menu lists them all; Clear empties the list.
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
export function showErrors() {
  unseenWarnings = 0;
  updateWarningMark();
  showModal(
    'Errors',
    `${errors.length ? errors.map(entry => errorEntry(entry, false)).join('') : '<p class="empty-info">No errors since the page loaded.</p>'}
    <div class="modal-actions">${btn('clear-errors', 'Clear', 'modal-actions', !errors.length)}</div>`,
    'errors',
  );
  $('clear-errors').onclick = () => {
    errors.length = 0;
    showErrors();
  };
}
export const safe = fn => {
  try {
    fn();
  } catch (error) {
    reportError(error);
  }
};
