// The Select menu and the views it opens that are not big enough for a file of their own: Options, Controls, the
// type chart, and the Admin view with Setup and the Controller check.
import {writeOption, challengeTimerSeconds, CHALLENGE_TIMER} from '../options.mjs';
import {typeChart} from '../move-groups.mjs';
import {app} from '../app-state.js';
import {updateMusic} from '../battle-state.js';
import {$, escape, btn, modal, showModal, closeModal} from '../ui.js';
import {showErrors} from './errors.js';
import {playFormat} from './start-menu.js';
import {showStats} from './ladder-stats.js';
import {showReplays} from './replays.js';
import {redraw} from './battle-screen.js';

// Menu: Select opens the secondary controls in a modal. There is no header row.
// `back` is the view B just left (v1.83.0; Martin, 2026-12-26: "Pressing b to return to select menu from one of its
// submenus puts cursor back on first button (ladder stats), not on the submenu button we were just looking at"): the
// cursor goes to the button that opened that view. Each of those buttons has its view's name as its id.
// v1.96.0 (Martin, 2026-12-28: "Id also like to reduce the number of buttons in this menu. We should shoot for 5 or
// 6. I think we can fold some into an admin menu, like github and controlelr check"; to six buttons with an Admin
// view: "yes build it"). The menu has six buttons in two rows of three: what he uses while he plays on top (Ladder
// stats, Replays, Type chart), and Controls, Options and Admin under them. Until v1.95.0 it had nine, and Errors,
// Setup, Controller check and GitHub stood here; they are in the Admin view now (showAdmin).
// Chat is not here: X on the controller and C on the keyboard open it.
export function showMenu(back = '') {
  const reopen = modal.open && modal.dataset.view === 'menu';
  showModal(
    'Menu',
    `<div class="menu-grid">${btn('stats', 'Ladder stats', 'menu-1')}${btn('replays', 'Replays', 'menu-1')}${btn('typechart', 'Type chart', 'menu-1')}
    ${btn('controls', 'Controls', 'menu-2')}${btn('options', 'Options', 'menu-2')}${btn('admin', 'Admin', 'menu-2')}</div>`,
    'menu',
  );
  // Ladder stats opens on the format the Start menu is set to.
  $('stats').onclick = () => {
    app.statsFormat = playFormat();
    showStats();
  };
  $('replays').onclick = showReplays;
  $('typechart').onclick = showTypeChart;
  $('controls').onclick = showControls;
  $('options').onclick = () => showOptions();
  $('admin').onclick = () => showAdmin();
  if (!reopen) ((back && $(back)) || $('stats')).focus({preventScroll: true});
}
// Admin (v1.96.0): what is needed to set the app up or to look into a fault, and not while playing. Errors lists the
// app's errors and warnings; Setup holds the application ID, the signed-in account and the sign-out; Controller check
// shows a button's number; GitHub opens the repository. Three buttons stand in the first row and GitHub alone in the
// middle of the second, as the last row of every menu does. B in Errors or Setup comes back here with the cursor on
// the button that opened it, and B here goes back to the Select menu with the cursor on Admin (`act` in main.js).
// Errors and Setup are two views below the Select menu, which is the most a menu goes (the menu guidelines).
export function showAdmin(back = '') {
  showModal(
    'Admin',
    `<div class="menu-grid">${btn('errors', 'Errors', 'admin-1')}${btn('setup', 'Setup', 'admin-1')}${btn('diagnostics', 'Controller check', 'admin-1')}
    ${btn('github', 'GitHub', 'admin-2')}</div>`,
    'admin',
  );
  $('errors').onclick = showErrors;
  $('setup').onclick = setup;
  $('diagnostics').onclick = diagnostics;
  // GitHub opens the repository in a new tab. The source archive the build still makes is no longer linked from here.
  $('github').onclick = () => window.open('https://github.com/mepc36/pokemon-showdown-skins', '_blank', 'noopener');
  ((back && $(back)) || $('errors')).focus({preventScroll: true});
}
// Options: one row per choice. Each row is a button that A switches on or off; a check mark shows which it is, and the
// button's words never change, so nothing in the view moves. A choice is saved at once and read again on the next visit.
// The view reads as two columns (v1.105.0; Martin, 2026-12-30: "lets put inputs on right, labels on left. sort them
// into columns so they look more orderly"): every row's words start at the left, and what he sets, a switch's check
// box or the timer's field, stands at the right, one under the other. The line under a row starts where the words
// start. v1.37.0 to v1.104.0 had the box and the field at the left, before the words.
const OPTIONS = [
  ['hideFoeChat', 'Hide chat messages from the other player'],
  ['damageCalc', 'Open the damage calc with ZL'],
  // v1.100.0 (Martin, 2026-12-29: "add option to turn off music. add it into options menu ins select menu"). On by
  // default. Switched off, the tune stops at once; switched on again during a battle, it goes on from where it stopped.
  ['music', 'Play battle music'],
  // v1.102.0 (Martin, 2026-12-29: "move the bots option to the options section of the select menu", "Block them by
  // default"). On, the app opts the account out of registered bots on the ladder; off, it opts it in (botsCommand in
  // session.mjs). The line under this switch is not a choice: it shows what Showdown's server itself reports.
  ['blockBots', 'Block bots on the ladder'],
];
// The line under the "Block bots on the ladder" switch (v1.102.0; Martin, 2026-12-29: "How can we be sure it's
// working?", and "Yes" to showing the server's own word). It reads `state.botsBlocked`, which the session takes from
// the settings Showdown's server sends about this account, so it is the server's answer and not the app's own claim.
// It covers registered bots only: the server cannot tell an unregistered bot from a person. Until an account is
// signed in on this connection it says so: a guest's settings say nothing about the account he plays as.
// It first stood in the Setup view, for an hour; he had it moved here.
const botsReport = () => {
  const said = app.state?.authenticated ? app.state.botsBlocked : null;
  return said === true
    ? ['yes', 'Showdown reports: bots are blocked.']
    : said === false
      ? ['no', 'Showdown reports: bots are allowed.']
      : ['unknown', 'Showdown reports this once you are signed in.'];
};
// Called whenever the session's state changes, so the line follows the server while the Options view is open.
export function drawBotsReport() {
  const line = $('bots-blocked');
  if (!line) return;
  const [blocked, words] = botsReport();
  line.dataset.blocked = blocked;
  if (line.textContent !== words) line.textContent = words;
}
// The challenge timer is the one option that is a number (v1.96.0; Martin, 2026-12-28: "Make it an input field we
// type in. Do validation like no negative numbers, and niothing above 300 seconds, and no letters, etc."). It is a
// text field under the switches, in the right column where the switches have their check boxes: a finger taps it and types on the iPad's own keyboard ("well just handle it with
// input from the ipad's own virtual keyboard"), and the controller's cursor skips it, as it skips the chat's text
// box. What is typed is saved the moment it is whole seconds from 10 to 300 (challengeTimerSeconds in options.mjs).
// Anything else is not saved and turns the line under the field red; that line is always there, so nothing moves.
// When the field is left, it shows the saved number again. session.mjs reads the number when a challenge is sent.
function showOptions(focusId = '') {
  showModal(
    'Options',
    `<div class="options-list">${OPTIONS.map(([name, label]) =>
      btn(
        `option-${name}`,
        `<span class="option-label">${escape(label)}</span><span class="option-check" aria-hidden="true">${app.options[name] ? '✓' : ''}</span>`,
        `option-${name}`,
        false,
        `role="switch" aria-checked="${!!app.options[name]}"`,
      ),
    ).join(
      '',
    )}<p id="bots-blocked" class="option-note" data-blocked="${botsReport()[0]}">${escape(botsReport()[1])}</p><label class="option-field" for="option-challenge-timer"><span class="option-label">Seconds on the clock of a Random Battle challenge you send</span><input id="option-challenge-timer" type="text" inputmode="numeric" maxlength="3" autocomplete="off" value="${app.options.challengeTimer}" aria-describedby="option-challenge-timer-note"></label>
    <p id="option-challenge-timer-note" class="option-note" data-bad="false">Whole seconds from ${CHALLENGE_TIMER.least} to ${CHALLENGE_TIMER.most}.</p></div>`,
    'options',
  );
  for (const [name] of OPTIONS)
    $(`option-${name}`).onclick = () => {
      app.options = writeOption(localStorage, name, !app.options[name]);
      showOptions(`option-${name}`);
      updateMusic();
      if (name === 'blockBots') app.session?.applyBotsOption();
      redraw();
    };
  const field = $('option-challenge-timer'),
    note = $('option-challenge-timer-note');
  field.oninput = () => {
    const seconds = challengeTimerSeconds(field.value);
    note.dataset.bad = String(seconds == null);
    if (seconds != null) app.options = writeOption(localStorage, 'challengeTimer', seconds);
  };
  // Leaving the field, or Enter in it, shows the saved number again and puts the iPad's keyboard away.
  field.onblur = () => {
    field.value = app.options.challengeTimer;
    note.dataset.bad = 'false';
  };
  field.onkeydown = event => {
    if (event.key === 'Enter') field.blur();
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
//   The Replays view  has no row here: Y, X and the top bumpers have jobs of their own in it (v1.105.0), and the line
//                     under its list names them.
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
