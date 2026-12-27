// The Start menu and what it leads to: an incoming challenge, the list of formats, Challenge a user, and Forfeit.
import {isDoublesRoom, isSeriesGameRoom, isVgcFormat, isVgcBo3Format} from '../protocol.mjs';
import {RANDOM, VGC, VGC_BO3} from '../formats.mjs';
import {SHEETS_KEY} from '../session.mjs';
import {shortFormatName} from '../teams.mjs';
import {readRecentUsers, RECENT_USERS_LIMIT} from '../recent-users.mjs';
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal, closeModal} from '../ui.js';
import {safe} from './errors.js';
import {readVgcTeam, showTeams} from './vgc-teams.js';
import {setup} from './select-menu.js';
import {startLive} from '../battle-state.js';
import {redraw} from './battle-screen.js';

// The user whose challenge is waiting for an answer. It shows the moment it arrives, during a battle too, over the
// whole screen, and nothing else can be done until it is answered. It has two buttons, Accept and Decline; the d-pad
// moves between them and A presses the one under the cursor, which starts on Accept. Either answer is then asked
// once more, with Yes and No and the cursor on Yes; No (or B) goes back to Accept and Decline. Accepting during a
// battle forfeits that battle, and the question says so. `challengeStep` holds the answer picked for the challenger
// on screen ('' until one is picked).
export const incomingChallenger = () =>
  !app.fixture && app.state.authenticated ? app.state.challengers?.[0] || '' : '';
let challengeDrawn = '';
let challengeReturn = '';
let challengeRestore = '';
// Puts the cursor back where it was before the challenge appeared. It runs after the screen is redrawn, because the
// redraw replaces the buttons.
export function restoreAfterChallenge() {
  if (!challengeRestore) return;
  const back = $(challengeRestore);
  challengeRestore = '';
  const active = document.activeElement;
  if (
    !modal.open &&
    back &&
    !back.disabled &&
    (!active || active === document.body || $('challenge-incoming').contains(active))
  )
    back.focus({preventScroll: true});
}
export function drawChallenge() {
  const challenger = incomingChallenger();
  if (app.challengeStep.name !== challenger) app.challengeStep = {name: challenger, choice: ''};
  $('challenge-incoming').hidden = !challenger;
  const inBattle = !!app.state.room && !app.state.ended;
  // A challenge in another format than Gen 9 Random Battle names its format.
  const asked = challenger ? app.state.challengeFormats?.[challenger.toLowerCase().replace(/[^a-z0-9]/g, '')] : '';
  const vgc = isVgcBo3Format(asked) ? formatLabel(VGC_BO3.key) : isVgcFormat(asked) ? formatLabel(VGC.key) : '';
  $('challenge-question').textContent = !challenger
    ? ''
    : app.challengeStep.choice === 'accept'
      ? inBattle
        ? 'Are you sure you want to leave and forfeit the current game?'
        : `Accept ${challenger}'s challenge?`
      : app.challengeStep.choice === 'decline'
        ? `Decline ${challenger}'s challenge?`
        : `${challenger} challenges you${vgc ? ` · ${vgc}` : ''}`;
  $('challenge-a-label').textContent = app.challengeStep.choice ? 'Yes' : 'Accept';
  $('challenge-b-label').textContent = app.challengeStep.choice ? 'No' : 'Decline';
  // The cursor goes to the first button each time the question changes, and stays where the d-pad put it otherwise.
  // Where the cursor was is remembered when the challenge appears, and it goes back there once it is answered.
  const drawn = challenger ? `${challenger}|${app.challengeStep.choice}` : '';
  if (drawn && !challengeDrawn) challengeReturn = document.activeElement?.id || '';
  if (drawn && drawn !== challengeDrawn && !modal.open) $('challenge-a').focus({preventScroll: true});
  if (!drawn && challengeDrawn) challengeRestore = challengeReturn;
  challengeDrawn = drawn;
}
export function pressChallenge(button) {
  const challenger = incomingChallenger();
  if (!challenger) return;
  if (!app.challengeStep.choice) app.challengeStep = {name: challenger, choice: button === 'a' ? 'accept' : 'decline'};
  else if (button === 'b') app.challengeStep = {name: challenger, choice: ''};
  else {
    const accept = app.challengeStep.choice === 'accept';
    app.challengeStep = {name: '', choice: ''};
    safe(() => (accept ? app.session.acceptChallenge(challenger) : app.session.rejectChallenge(challenger)));
  }
  redraw();
}
// Start (9) opens the battle menu: sign in / find a battle / cancel the search, challenge a user / cancel the
// challenge, and Forfeit.
export function showBattleMenu() {
  const reopen = modal.open && modal.dataset.view === 'battle';
  // Opening the menu puts away the last answer about a challenge (user not found, challenge rejected).
  if (!reopen && !app.fixture) {
    challengeError = '';
    app.session.clearChallengeNotice();
  }
  const primaryLabel =
    app.fixture || app.session?.stopped
      ? 'Connect to Showdown'
      : !app.state.authenticated
        ? 'Sign in with Showdown'
        : 'Find Battle';
  const live = !app.fixture && !app.session?.stopped && app.state.authenticated;
  // A battle this account is in and could give up. Forfeit shows only then.
  const inBattle = live && !!app.state.room && !app.state.ended;
  // A best-of-three series that has not ended. Between two of its games no battle is running, and the series still
  // is, so nothing else can be started.
  const inSeries = live && !!app.state.series && !app.state.series.over;
  const primaryDisabled =
    !app.fixture &&
    !app.session?.stopped &&
    (!app.state.authenticated
      ? !app.state.challenge
      : (!!app.state.room && !app.state.ended) || !!app.state.challengeTo || inSeries || app.state.searching);
  // The second button challenges a named user. While a challenge is waiting for its answer, it cancels that challenge.
  const challenging = live && !!app.state.challengeTo;
  // The Format button says which format Find Battle and Challenge User are for, and opens the list of formats.
  // A VGC search and a VGC challenge both need a team, so in VGC the team button sits beside Format; it reads
  // "Pick a team" until one is picked and the team's name after. In Random Battle there is no team button.
  // Both VGC formats, the regulation and its best-of-three, play with a team.
  const vgcMode = live && playFormat() !== RANDOM.key,
    vgcTeam = vgcMode ? readVgcTeam() : null;
  const needsTeam = vgcMode && !vgcTeam;
  const formatLocked =
    !live || app.state.searching || !!app.state.challengeTo || (!!app.state.room && !app.state.ended) || inSeries;
  // After a battle, one button challenges the same player again (Martin, 2026-12-05): "Rematch Name" stands where
  // Forfeit stands during the battle. It challenges in the format of the battle that just ended, with the team picked
  // now in VGC. Showdown lets anyone be challenged who has not blocked challenges, so no friendship is needed, and a
  // sent challenge puts the name on top of the recent users. The name is the one drawn under the Turn badge.
  // After a best-of-three series Rematch challenges in best-of-three again. Between two games of a series there is
  // no Rematch.
  const rematchName =
    live && !!app.state.room && !!app.state.ended && !inSeries ? app.arena?.foeName(app.config.username) || '' : '';
  const rematchVgc = !rematchName ? false : isSeriesGameRoom(app.state.room) ? 'bo3' : isDoublesRoom(app.state.room);
  const rematchFormat = rematchVgc === 'bo3' ? app.state.vgcBo3 : app.state.vgc;
  // Every button of the Start menu has one fixed place in a grid of three columns and two rows, and keeps it in every
  // format and every state (v1.83.0; Martin, 2026-12-26, on a mockup: "Keep the buttons in the same place as much as
  // possible ... So for example format should always be in left column under find battle. But this is the only menu I
  // want to make that exception for"). A place whose button does not show stays empty, and no row is centered: this
  // menu alone is the exception to the rule that the buttons of a row sit in its middle as a group.
  //   top row      what you do:  Find Battle | Challenge User | Forfeit…, Forfeit game… or Rematch
  //   bottom row   the settings: Format      | the team (VGC) | Sheets (best-of-one VGC), or Forfeit series… in a series
  // Until the app is connected and signed in, the menu is the one button that does that, in Find Battle's place.
  // (v1.54.0 to v1.82.0: the buttons filled rows of three in the order Find Battle, Challenge User, Format, team,
  // Sheets, then Forfeit or Rematch, and a row with fewer than three sat in the middle.)
  // Every button is the size of a Select menu button.
  // Each entry: [id, label, disabled, extra attributes, row, column].
  const buttons = [['primary', primaryLabel, primaryDisabled || (live && needsTeam), 'class="primary"', 1, 1]];
  if (live) {
    buttons.push([
      'challenge',
      challenging ? 'Cancel challenge' : 'Challenge User',
      !challenging && (!app.session.canStartBattle() || needsTeam),
      '',
      1,
      2,
    ]);
    // A best-of-three series has two Forfeit buttons (v1.73.0; Martin, 2026-12-21: "i want both buttons yes").
    // "Forfeit game…" gives up the game being played, and the series goes on; it shows while a game is running.
    // "Forfeit series…" gives up the whole series. They show only in a series, never in a single battle, "since
    // forfeiting there enjds both game AND set technically"; a single battle keeps its one "Forfeit…" button.
    // "Forfeit game…" stands where "Forfeit…" stands, and "Forfeit series…" right under it, where Sheets stands in
    // best-of-one (v1.83.0; Martin, 2026-12-26: "yes").
    if (inSeries) {
      if (inBattle) buttons.push(['forfeit-game', 'Forfeit game…', false, '', 1, 3]);
    } else if (inBattle) buttons.push(['forfeit', 'Forfeit…', false, '', 1, 3]);
    else if (rematchName)
      buttons.push([
        'rematch',
        `Rematch ${escape(rematchName)}`,
        !app.session.canStartBattle() || !!app.state.challengeTo || (rematchVgc && (!rematchFormat || !readVgcTeam())),
        `aria-label="Rematch: challenge ${escape(rematchName)} again"`,
        1,
        3,
      ]);
    buttons.push(['format', `Format: ${escape(formatLabel(playFormat()))}`, formatLocked, '', 2, 1]);
    if (vgcMode)
      buttons.push([
        'vgc-team',
        escape(vgcTeam ? vgcTeam.title : 'Pick a team'),
        formatLocked,
        vgcTeam ? `aria-label="Team: ${escape(vgcTeam.title)}"` : '',
        2,
        2,
      ]);
    // In VGC the Sheets button follows the team button (v1.72.0; Martin, 2026-12-21: "yes the menu looks fine"). It
    // says what the app answers when the server asks at team preview whether both players show their team sheets.
    // It is a toggle: A flips it between "Sheets: Open" and "Sheets: Closed" in place, and no other view opens.
    // It is off whenever the Format button is, so the answer cannot change while a battle is being looked for or played.
    // Best-of-three has no Sheets button: its sheets are always open. A button that applies to one format shows only
    // while that format is selected (Martin, 2026-12-21). So during a series, whose sheets are always open, the place
    // holds "Forfeit series…" and never Sheets, whatever the Format button says.
    if (inSeries) buttons.push(['forfeit-series', 'Forfeit series…', false, '', 2, 3]);
    else if (playFormat() === VGC.key)
      buttons.push([
        'sheets',
        `Sheets: ${sheetsOpen() ? 'Open' : 'Closed'}`,
        formatLocked,
        `aria-label="Open team sheets: ${sheetsOpen() ? 'accept' : 'decline'}"`,
        2,
        3,
      ]);
  }
  // The d-pad's rows are the rows on the screen.
  showModal(
    'Battle',
    `<div class="menu-grid start-grid">${buttons.map(([id, label, disabled, extra, row, column]) => btn(id, label, `menu-${row}`, disabled, `${extra} style="grid-row:${row};grid-column:${column}"`)).join('')}</div>`,
    'battle',
  );
  if (live) $('format').onclick = () => showFormats('battle');
  if ($('vgc-team')) $('vgc-team').onclick = () => showTeams();
  if ($('sheets'))
    $('sheets').onclick = () => {
      localStorage.setItem(SHEETS_KEY, sheetsOpen() ? 'closed' : 'open');
      showBattleMenu();
      $('sheets').focus({preventScroll: true});
    };
  $('primary').onclick = () =>
    safe(() => {
      app.localNotice = '';
      closeModal();
      if (app.fixture || app.session.stopped) {
        app.menuAfterLogin = true;
        startLive();
        return;
      }
      if (!app.state.authenticated) {
        if (!app.auth.clientId) setup();
        else {
          app.menuAfterLogin = true;
          void app.session.login(true);
        }
      } else if (playFormat() !== RANDOM.key) app.session.searchVgc(readVgcTeam()?.id, playFormat() === VGC_BO3.key);
      else app.session.search();
    });
  if (live)
    $('challenge').onclick = () =>
      safe(() => {
        if (app.state.challengeTo) {
          app.session.cancelChallenge();
          closeModal();
        } else showChallenge();
      });
  if ($('forfeit')) $('forfeit').onclick = () => forfeit('battle');
  if ($('forfeit-game')) $('forfeit-game').onclick = () => forfeit('game');
  if ($('forfeit-series')) $('forfeit-series').onclick = () => forfeit('series');
  // Rematch closes the menu: the field then shows "Waiting for Name", or the server's answer if it refuses.
  if ($('rematch'))
    $('rematch').onclick = () =>
      safe(() => {
        challengeError = '';
        app.session.challenge(rematchName, rematchVgc);
        closeModal();
      });
  // Focus the first button that can be pressed: Find Battle is disabled mid-battle, so Forfeit takes the cursor then.
  if (!reopen)
    (document.querySelector('.start-grid button:not([disabled])') || $('modal-close')).focus({preventScroll: true});
}
// Whether the app accepts open team sheets in a VGC battle (session.mjs reads the same key). Closed until he opens them.
const sheetsOpen = () => localStorage.getItem(SHEETS_KEY) === 'open';
// The format the Start menu plays, by its key in formats.mjs: 'random', 'vgc' or 'vgcbo3'. It is remembered in this
// browser. A VGC format can be the format only while the server lists one of its kind that can be searched for.
// serverFormat is the server's format for a key, as {id, name}; null for Random Battle and for a kind it does not list.
const FORMAT_KEY = 'ps-mve-format';
export const serverFormat = key =>
  key === VGC.key ? app.state.vgc || null : key === VGC_BO3.key ? app.state.vgcBo3 || null : null;
export const playFormat = () =>
  serverFormat(localStorage.getItem(FORMAT_KEY)) ? localStorage.getItem(FORMAT_KEY) : RANDOM.key;
export const formatLabel = key => (serverFormat(key) ? shortFormatName(serverFormat(key).name) : RANDOM.label);
export const formatKeys = () =>
  app.fixture ? [RANDOM.key] : [RANDOM.key, ...[VGC.key, VGC_BO3.key].filter(key => serverFormat(key))];
// Format: the list of formats, in the same ten cells as the team list. A marks a format and B goes back to the view
// the list was opened from, which then shows that format. The Start menu's format is the one battles use; the Ladder
// stats view has its own, so looking at another format's stats never changes what Find Battle searches for.
// The list of formats has ten cells, two columns of five like the recent users.
const FORMAT_CELLS = 10;
export function showFormats(target = app.formatsFor) {
  const reopen = modal.open && modal.dataset.view === 'formats';
  app.formatsFor = target;
  const keys = formatKeys(),
    chosen = target === 'stats' ? app.statsFormat : playFormat();
  const focusId = reopen ? document.activeElement?.id : '';
  showModal(
    'Format',
    `<div id="format-list" class="recent-users" aria-label="Formats">${Array.from({length: FORMAT_CELLS}, (_, at) =>
      keys[at]
        ? btn(
            `format-${at + 1}`,
            escape(formatLabel(keys[at])),
            `format-${(at % 5) + 1}`,
            false,
            `data-chosen="${keys[at] === chosen}"`,
          )
        : `<button class="recent-empty" disabled aria-hidden="true"></button>`,
    ).join('')}</div>`,
    'formats',
  );
  keys.forEach((key, at) => {
    $(`format-${at + 1}`).onclick = () => {
      if (target === 'stats') app.statsFormat = key;
      else localStorage.setItem(FORMAT_KEY, key);
      showFormats(target);
    };
  });
  ($(focusId) || $(`format-${Math.max(1, keys.indexOf(chosen) + 1)}`))?.focus({preventScroll: true});
}
// Challenge a user: a text box for a new name, typed on the iPad's own keyboard after a tap, and the last 10 users
// challenged or accepted, most recently used first, in 2 columns of 5 that the cursor moves through. A on a name
// challenges that user. The list always has its 10 cells, so the view keeps one size.
// The text box is drawn once and then left alone: redrawing it while it is being typed in would close the keyboard.
let challengeError = '';
export function showChallenge() {
  const reopen = modal.open && modal.dataset.view === 'challenge';
  if (!reopen) {
    showModal(
      playFormat() !== RANDOM.key ? `Challenge a user · ${formatLabel(playFormat())}` : 'Challenge a user',
      `<form id="challenge-form" class="challenge-form"><input id="challenge-name" type="text" maxlength="18" aria-label="User name" placeholder="Tap to type a user name" enterkeyhint="go" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">${btn('send-challenge', 'Challenge', 'challenge-send')}</form>
      <p id="challenge-notice" class="challenge-notice" role="status"></p><div id="recent-users" class="recent-users" aria-label="Recent users, most recent first"></div>`,
      'challenge',
    );
    $('challenge-form').onsubmit = event => {
      event.preventDefault();
      sendChallenge($('challenge-name').value);
    };
  }
  const able = app.session.canStartBattle() && !app.state.challengeTo;
  $('send-challenge').disabled = !able;
  $('challenge-notice').textContent = app.state.challengeTo
    ? `Challenging ${app.state.challengeTo}…`
    : challengeError || app.state.challengeNotice || '';
  const names = readRecentUsers(localStorage),
    key = JSON.stringify([names, able]);
  if ($('recent-users').dataset.key !== key) {
    const focusId = document.activeElement?.id;
    $('recent-users').dataset.key = key;
    $('recent-users').innerHTML = Array.from({length: RECENT_USERS_LIMIT}, (_, at) =>
      names[at]
        ? btn(`recent-${at + 1}`, escape(names[at]), `recent-${(at % 5) + 1}`, !able)
        : `<button class="recent-empty" disabled aria-hidden="true"></button>`,
    ).join('');
    names.forEach((name, at) => {
      $(`recent-${at + 1}`).onclick = () => sendChallenge(name);
    });
    if (reopen && focusId?.startsWith('recent-') && $(focusId) && !$(focusId).disabled)
      $(focusId).focus({preventScroll: true});
  }
  // The view opens with the cursor on the most recently used name, so a repeat challenge is one press.
  if (!reopen && names.length && able) $('recent-1').focus({preventScroll: true});
}
function sendChallenge(name) {
  challengeError = '';
  try {
    app.session.challenge(name, playFormat() === VGC_BO3.key ? 'bo3' : playFormat() === VGC.key);
  } catch (error) {
    challengeError = error.message;
  }
  if (modal.open && modal.dataset.view === 'challenge') showChallenge();
}
// The step that asks once more before a forfeit. kind: 'battle' for a single battle, 'game' for the game being played
// in a best-of-three series, 'series' for the whole series.
const FORFEIT_WORDS = {
  battle: ['Forfeit battle?', 'This counts as a loss on Showdown.'],
  game: ['Forfeit this game?', 'This game counts as lost, and the series goes on with the next game.'],
  series: ['Forfeit the series?', 'The whole series counts as a loss on Showdown.'],
};
function forfeit(kind) {
  if (kind === 'series' ? !app.state.series || app.state.series.over : !app.state.room || app.state.ended) return;
  showModal(
    FORFEIT_WORDS[kind][0],
    `<p>${FORFEIT_WORDS[kind][1]}</p><div class="modal-actions">${btn('keep-playing', 'Keep playing', 'modal-actions')}${btn('confirm-forfeit', 'Forfeit', 'modal-actions', false, 'class="danger"')}</div>`,
  );
  $('keep-playing').onclick = () => closeModal();
  $('confirm-forfeit').onclick = () =>
    safe(() => {
      if (kind === 'series') app.session.forfeitSeries();
      else app.session.roomCommand('/forfeit');
      closeModal();
    });
  $('keep-playing').focus();
}
