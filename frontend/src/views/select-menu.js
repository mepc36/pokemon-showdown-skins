// The Select menu and the views it opens that are not big enough for a file of their own: Options, Controls, the
// type chart, Setup and the Controller check.
import {writeOption} from '../options.mjs';
import {typeChart} from '../move-groups.mjs';
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal, closeModal} from '../ui.js';
import {showErrors} from './errors.js';
import {playFormat} from './start-menu.js';
import {showStats} from './ladder-stats.js';
import {showReplays} from './replays.js';
import {redraw} from './battle-screen.js';

// Menu: Select (or H) opens the secondary controls in a modal. There is no header row.
// `back` is the view B just left (v1.83.0; Martin, 2026-12-26: "Pressing b to return to select menu from one of its
// submenus puts cursor back on first button (ladder stats), not on the submenu button we were just looking at"): the
// cursor goes to the button that opened that view. Each of those buttons has its view's name as its id.
export function showMenu(back = '') {
  const reopen = modal.open && modal.dataset.view === 'menu';
  // Three buttons on each row, so the d-pad moves between rows instead of jumping to the close button. Replays is
  // the third button of the third row since v1.92.0; before, Type chart and Options stood there as a pair in the
  // middle.
  // Chat is not here: X on the controller and C on the keyboard open it.
  showModal(
    'Menu',
    `<div class="menu-grid">${btn('stats', 'Ladder stats', 'menu-1')}${btn('controls', 'Controls', 'menu-1')}${btn('errors', 'Errors', 'menu-1')}
    ${btn('setup', 'Setup', 'menu-2')}${btn('diagnostics', 'Controller check', 'menu-2')}${btn('github', 'GitHub', 'menu-2')}
    ${btn('typechart', 'Type chart', 'menu-3')}${btn('options', 'Options', 'menu-3')}${btn('replays', 'Replays', 'menu-3')}</div>`,
    'menu',
  );
  // Ladder stats opens on the format the Start menu is set to.
  $('stats').onclick = () => {
    app.statsFormat = playFormat();
    showStats();
  };
  $('controls').onclick = showControls;
  $('errors').onclick = showErrors;
  $('typechart').onclick = showTypeChart;
  $('options').onclick = () => showOptions();
  $('replays').onclick = showReplays;
  $('setup').onclick = setup;
  $('diagnostics').onclick = diagnostics;
  // GitHub opens the repository in a new tab. The source archive the build still makes is no longer linked from here.
  $('github').onclick = () => window.open('https://github.com/mepc36/pokemon-showdown-skins', '_blank', 'noopener');
  if (!reopen) ((back && $(back)) || $('stats')).focus({preventScroll: true});
}
// Options: one row per choice. Each row is a button that A switches on or off; a check mark shows which it is, and the
// button's words never change, so nothing in the view moves. A choice is saved at once and read again on the next visit.
const OPTIONS = [
  ['hideFoeChat', 'Hide chat messages from the other player'],
  ['damageCalc', 'Open the damage calc with ZL'],
];
function showOptions(focusId = '') {
  showModal(
    'Options',
    `<div class="options-list">${OPTIONS.map(([name, label]) =>
      btn(
        `option-${name}`,
        `<span class="option-check" aria-hidden="true">${app.options[name] ? '✓' : ''}</span><span>${escape(label)}</span>`,
        `option-${name}`,
        false,
        `role="switch" aria-checked="${!!app.options[name]}"`,
      ),
    ).join('')}</div>`,
    'options',
  );
  for (const [name] of OPTIONS)
    $(`option-${name}`).onclick = () => {
      app.options = writeOption(localStorage, name, !app.options[name]);
      showOptions(`option-${name}`);
      redraw();
    };
  $(focusId || `option-${OPTIONS[0][0]}`).focus({preventScroll: true});
}
// Controls: what each controller button and keyboard key does, one row per action. Keep it in step with BUTTONS and
// the keys in controller.mjs, and with `act` in main.js, which says what each action does.
// v1.96.0 (Martin, 2026-12-28: "audit the controller page in the select menu the one that explains what each btn does
// and mk sure its up tod ate. fix any that arent"). Seven rows were out of date:
//   B                 also cancels a search and a sent challenge (v1.75.0, v1.83.0), and takes a choice back from the
//                     Pokémon button that was pressed too (v1.95.0).
//   A challenge       has no row any more. Its row said A or B accepts or declines it, and B does not: the cursor
//                     stands on Accept or Decline and then on Yes or No, and A presses the one under it, which the
//                     row for A already says. Thirteen rows do not fit a screen 540px tall, so the view has twelve.
//   Top left bumper   lands on the sent move when one is sent (v1.95.0), not always on the first move.
//   Top right bumper  lands on the Pokémon their cursor was left on (v1.83.0), not always on their active Pokémon.
//   Y                 also opens and closes a team's Pokémon in the VGC team list.
//   Select, Start     also close their own menu.
const CONTROLS = [
  ['Move the cursor, page inside a view', 'D-pad or left stick', 'Arrow keys'],
  ['Press the button under the cursor', 'A', 'Enter'],
  ['Close a view, or cancel a search or a sent challenge', 'B', 'Escape'],
  ['Undo your choice, from your own moves or the Pokémon you sent in', 'B', 'Escape'],
  ['Go to your side, to your sent move or your first move', 'Top left bumper', '1'],
  ['Go to their side, to the Pokémon their cursor is on', 'Top right bumper', '2'],
  ['Open or close the page of a move, a Pokémon or a team', 'Y', 'I'],
  ['Open or close the chat', 'X', 'C'],
  ['Open or close the damage calc of the move under the cursor', 'ZL', 'D'],
  ["Reset both sides' cursors to the active Pokémon", 'ZR', 'R'],
  ['Open or close the Select menu', 'Select', 'Tab'],
  ['Open or close the Start menu', 'Start', 'Space'],
];
function showControls() {
  showModal(
    'Controls',
    `<table class="controls-table"><thead><tr><th></th><th>Controller</th><th>Keyboard</th></tr></thead>
    <tbody>${CONTROLS.map(([does, button, key]) => `<tr><th>${escape(does)}</th><td>${escape(button)}</td><td>${escape(key)}</td></tr>`).join('')}</tbody></table>`,
    'controls',
  );
}
// Type chart: every attacking type (rows, ⚔️) against every defending type (columns, 🛡️), drawn from the same type data
// the move groups use. 2 is green, ½ is red, 0 is dark, and a plain 1 is left empty.
function showTypeChart() {
  const {types, rows} = typeChart();
  const mark = factor => (factor === 2 ? '2' : factor === 0.5 ? '½' : factor === 0 ? '0' : '');
  showModal(
    'Type chart',
    `<table class="type-chart"><thead><tr><th class="chart-corner" scope="col"><span>⚔️ ↓</span><span>🛡️ →</span></th>${types.map(type => `<th scope="col" data-type="${type}"><span>${type}</span></th>`).join('')}</tr></thead>
    <tbody>${rows
      .map(
        row =>
          `<tr><th scope="row" data-type="${row.attacker}">${row.attacker}</th>${row.factors
            .map(
              (factor, at) =>
                `<td data-factor="${factor}" aria-label="${row.attacker} against ${types[at]}: ${factor}x">${mark(factor)}</td>`,
            )
            .join('')}</tr>`,
      )
      .join('')}</tbody></table>`,
    'typechart',
  );
}
export function setup() {
  showModal(
    'Connect your account',
    `<p>Sign in through Showdown. Your password stays there.</p>
    <p class="setup-origin">This origin: <code>${escape(location.origin)}</code></p>
    <label for="client-id">Public application ID</label><input id="client-id" type="text" autocomplete="off" value="${escape(app.auth.clientId)}" placeholder="Assigned by Pokémon Showdown">
    <p class="small">${app.auth.user() ? `Signed-in account: <strong>${escape(app.auth.user())}</strong>.` : 'No account is signed in.'} Authorization is saved in this browser. No password is stored.</p>
    <div class="modal-actions">${btn('save-setup', 'Save setup', 'modal-actions')}${btn('sign-out', 'Clear saved sign-in', 'modal-actions')}</div>`,
    'setup',
  );
  $('save-setup').onclick = () => {
    const value = $('client-id').value.trim();
    if (value !== app.auth.clientId) {
      app.auth.forget();
      app.session.stop();
      app.session.forgetUser();
    }
    app.auth.clientId = value;
    localStorage.setItem('ps-mve-client-id', value);
    closeModal();
    redraw();
  };
  $('sign-out').onclick = () => {
    app.session.stop();
    app.auth.forget();
    app.session.forgetUser();
    closeModal();
    app.localNotice = 'Saved authorization cleared from this browser.';
    redraw();
  };
}
function diagnostics() {
  showModal(
    'Controller check',
    `<p>Press a button to check its mapping.</p>
    <pre id="input-log"></pre><label for="ignored-buttons">Ignore button numbers (comma separated)</label><input id="ignored-buttons" type="text" inputmode="numeric" value="${[...app.ignoreButtons].join(', ')}" placeholder="For example: 4, 5, 6, 7">
    <p class="small">Ignored buttons do nothing here. iPadOS shortcuts may still run.</p>${btn('save-ignored', 'Save ignored buttons', 'modal-actions')}`,
    'diagnostics',
  );
  // The cursor starts on no button, so A and B can be pressed to read their numbers. B does not close this screen;
  // it closes with A on Save: the first A puts the cursor there. A finger closes it with the ×, which the controller
  // does not have (v1.87.0).
  $('input-log').tabIndex = -1;
  $('input-log').focus({preventScroll: true});
  $('input-log').textContent = app.diagnosticLines.join('\n') || 'Tap the page, then press a controller button.';
  $('save-ignored').onclick = () => {
    app.ignoreButtons = new Set(
      $('ignored-buttons')
        .value.split(',')
        .filter(x => x.trim())
        .map(Number)
        .filter(x => Number.isInteger(x) && x >= 0 && x < 64),
    );
    localStorage.setItem('ps-mve-ignored', JSON.stringify([...app.ignoreButtons]));
    closeModal();
  };
}
