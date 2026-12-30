// The Start menu and what it leads to: an incoming challenge, the list of formats, Challenge a user, and Forfeit.
import {isVgcFormat, isVgcBo3Format} from '../protocol.mjs';
import {RANDOM, VGC, VGC_BO3} from '../formats.mjs';
import {SHEETS_KEY} from '../session.mjs';
import {shortFormatName} from '../teams.mjs';
import {readRecentUsers, RECENT_USERS_LIMIT} from '../recent-users.mjs';
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal, closeModal, viewStart} from '../ui.js';
import {safe, reportWarning} from './errors.js';
import {readVgcTeam, showTeams} from './vgc-teams.js';
import {setup} from './select-menu.js';
import {startLive, ownUser} from '../battle-state.js';
import {redraw} from './battle-screen.js';

// A challenge the app cannot accept (v1.86.0; Martin, 2026-12-27: "change this to instead displat a warning in the
// warning/errors channel", then "can we not autodecline the challenge?" and "Yes. build it"). session.mjs declines it
// the moment it arrives, and this writes one line to the Errors view, with the ⚠️ mark over the field, like the line
// for a picture that did not load. It opens nothing. `reason` is 'format' for a format the app does not play and
// 'team' for a VGC format it plays while no team is picked. The format is named the way the Start menu names it
// ("VGC Reg M-C"); any other format has the server's own name ("[Gen 9] OU").
// Every declined challenge writes a line of its own, also the same challenger asking again in the same format
// (Martin, 2026-12-27: "like we wont ssend a second err if same thing happens again?", then "yes" to a new line each
// time). Other warnings are written once per page load; this one counts its challenges so that each has its own cause.
export const declinedChallengeText = ({user, format, formatName, reason}) => {
  const vgc = (isVgcFormat(format) || isVgcBo3Format(format)) && formatName !== format;
  const label = vgc ? shortFormatName(formatName) : formatName;
  return reason === 'team'
    ? `${user} challenged you to ${label}. No team is picked, so the app declined the challenge.`
    : `${user} challenged you to ${label}. The app cannot accept that format, so it declined the challenge.`;
};
let declinedChallenges = 0;
export const challengeDeclined = declined =>
  reportWarning(`challenge-declined-${++declinedChallenges}`, declinedChallengeText(declined));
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
// Start (9) opens the Start menu. It has three buttons in one row, in the same places in every format and state
// (v1.84.0; Martin, 2026-12-26: "it just feels really busy, the start menu" ... "That shopudl leave the start menu
// with 3 buttiobns, Fiund Battkle, Challenge User, and Foirmat"):
//   Find Battle      searches. While a battle or a best-of-three series runs, its place holds "Forfeit battle",
//                    drawn like Find Battle with a red fill in place of the blue ("i like 2, idea a, but change label
//                    Forefeit... to Forefeit battle, and style it excactly liek FGind Battle otherwise ()blue fill
//                    etc.) but use red fill instead"). Find Battle cannot be pressed then anyway.
//   Challenge User   opens the Challenge view; while a sent challenge waits it reads "Cancel challenge".
//   Format           says the format and opens the Format view, which holds everything a format asks: the format,
//                    the team and the team sheets (showFormatMenu).
// Until the app is connected and signed in, the menu is the one button that does that, in Find Battle's place.
// What stood here before: v1.83.0 had two rows with a fixed place for each of Format, the team, Sheets, Forfeit…,
// Forfeit game…, Forfeit series… and Rematch. The team and Sheets are in the Format view now, the two series
// buttons are behind the one "Forfeit battle" (showForfeitChoice), and Rematch is the first name of the Challenge
// view (lastOpponent).
// `back` is the button the cursor lands on: the one that opened the view B just left. It is the first button that
// can be pressed when `back` is not given or cannot be pressed.
export function showBattleMenu(back = '') {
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
  const {live, inBattle, inSeries, needsTeam, formatLocked} = menuState();
  const primaryDisabled =
    !app.fixture &&
    !app.session?.stopped &&
    (!app.state.authenticated
      ? !app.state.challenge
      : (!!app.state.room && !app.state.ended) || !!app.state.challengeTo || inSeries || app.state.searching);
  // The second button challenges a named user. While a challenge is waiting for its answer, it cancels that challenge.
  const challenging = live && !!app.state.challengeTo;
  // Each entry: [id, label, disabled, extra attributes].
  const buttons = [
    inBattle || inSeries
      ? ['forfeit', 'Forfeit battle', false, 'class="forfeit-battle"']
      : ['primary', primaryLabel, primaryDisabled || (live && needsTeam), 'class="primary"'],
  ];
  if (live) {
    buttons.push([
      'challenge',
      challenging ? 'Cancel challenge' : 'Challenge User',
      !challenging && (!app.session.canStartBattle() || needsTeam),
      '',
    ]);
    buttons.push(['format', `Format: ${escape(formatLabel(playFormat()))}`, formatLocked, '']);
  }
  // A button alone stands in the middle (v1.91.0; Martin, 2026-12-27: "when we first open start menu for connect to
  // showdown center that one even though that breaks the rule for aligning buttons"). That is the menu before the
  // app is connected or signed in. With more than one button every button keeps its fixed place.
  const column = at => (buttons.length === 1 ? 2 : at + 1);
  showModal(
    'Battle',
    `<div class="menu-grid start-grid">${buttons.map(([id, label, disabled, extra], at) => btn(id, label, 'menu-1', disabled, `${extra} style="grid-row:1;grid-column:${column(at)}"`)).join('')}</div>`,
    'battle',
  );
  if (live) $('format').onclick = () => showFormatMenu();
  if ($('primary'))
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
  // Forfeit battle. A single battle goes straight to the step that asks once more. A best-of-three series first asks
  // which: the game or the series (Martin, 2026-12-26: "Let's combine forfeit game and forfeit series into a single
  // forfeit button. Hitting it opens a new menu, to forfeit game or forfeit series. Slecting one of those takes you
  // tyo a confirmation screen. But If it's just bes tof 1 format, then htting forfeit from start menu jsut shows you
  // confirmation scren").
  if ($('forfeit')) $('forfeit').onclick = () => (inSeries ? showForfeitChoice() : forfeit('battle'));
  // The cursor: the button that opened the view B just left, or the first button that can be pressed.
  if (!reopen)
    (
      (back && !$(back)?.disabled && $(back)) ||
      document.querySelector('.start-grid button:not([disabled])') ||
      viewStart()
    ).focus({preventScroll: true});
}
// What the Start menu and the views under it read from the app's state.
function menuState() {
  const live = !app.fixture && !app.session?.stopped && app.state.authenticated;
  // A battle this account is in and could give up.
  const inBattle = live && !!app.state.room && !app.state.ended;
  // A best-of-three series that has not ended. Between two of its games no battle is running, and the series still
  // is, so nothing else can be started.
  const inSeries = live && !!app.state.series && !app.state.series.over;
  // Both VGC formats, the regulation and its best-of-three, play with a team: a search and a challenge need one.
  const vgcMode = live && playFormat() !== RANDOM.key,
    vgcTeam = vgcMode ? readVgcTeam() : null;
  // Nothing about the format can change while a battle is being looked for or played.
  const formatLocked =
    !live || app.state.searching || !!app.state.challengeTo || (!!app.state.room && !app.state.ended) || inSeries;
  return {live, inBattle, inSeries, vgcMode, vgcTeam, needsTeam: vgcMode && !vgcTeam, formatLocked};
}
// The Format view (v1.84.0): everything a format asks, behind the Start menu's Format button (Martin, 2026-12-26: "I
// also think we should handle all format questions, like open/closed, and team selection, udner a menu brought up
// when you click "Format: VGC Reg M-C" or whatever"). It reads the same in every format: the same three buttons in
// the same places. A button whose answer the format decides is grayed out and says that answer (he chose this on a
// mockup, "try 2", after "i still dont like hopw inconsitebnt the experience of the format is across diff formats").
//   Format   says the format and opens the list of formats.
//   Team     opens the VGC team list; "Team: Pick a team" until one is picked. Random Battle: "Team: Random", off.
//   Sheets   best-of-one VGC: a toggle between "Sheets: Closed" and "Sheets: Open", what the app answers when the
//            server asks at team preview whether both players show their team sheets. Best-of-three: "Sheets: Open",
//            off, because its sheets are always open. Random Battle: "Sheets: Closed", off.
// B in the list of formats or the team list comes back here, with the cursor on the button that opened it.
export function showFormatMenu(back = '') {
  const reopen = modal.open && modal.dataset.view === 'formatmenu';
  const {vgcMode, vgcTeam, formatLocked} = menuState();
  const format = playFormat();
  const sheets = format === VGC_BO3.key ? 'Open' : format === VGC.key && sheetsOpen() ? 'Open' : 'Closed';
  const buttons = [
    ['pick-format', `Format: ${escape(formatLabel(format))}`, formatLocked, ''],
    [
      'vgc-team',
      `Team: ${!vgcMode ? 'Random' : escape(vgcTeam ? vgcTeam.title : 'Pick a team')}`,
      formatLocked || !vgcMode,
      '',
    ],
    [
      'sheets',
      `Sheets: ${sheets}`,
      formatLocked || format !== VGC.key,
      `aria-label="Open team sheets: ${sheets === 'Open' ? 'accept' : 'decline'}"`,
    ],
  ];
  showModal(
    'Format',
    `<div class="menu-grid start-grid">${buttons.map(([id, label, disabled, extra], at) => btn(id, label, 'menu-1', disabled, `${extra} style="grid-row:1;grid-column:${at + 1}"`)).join('')}</div>`,
    'formatmenu',
  );
  $('pick-format').onclick = () => showFormats('battle');
  $('vgc-team').onclick = () => showTeams();
  $('sheets').onclick = () => {
    localStorage.setItem(SHEETS_KEY, sheetsOpen() ? 'closed' : 'open');
    showFormatMenu('sheets');
  };
  if (!reopen || back)
    (
      (back && !$(back)?.disabled && $(back)) ||
      document.querySelector('.start-grid button:not([disabled])') ||
      viewStart()
    ).focus({preventScroll: true});
}
// A best-of-three series has two things to give up (v1.73.0; Martin, 2026-12-21: "i want both buttons yes"): the game
// being played, after which the series goes on, and the whole series. Since v1.84.0 they stand in a view of their
// own behind the Start menu's "Forfeit battle". Between two games no game is running, so "Forfeit game" is off.
// Either one opens the step that asks once more. A single battle never shows this view.
export function showForfeitChoice() {
  const reopen = modal.open && modal.dataset.view === 'forfeit';
  const {inBattle, inSeries} = menuState();
  if (!inSeries) {
    if (reopen) showBattleMenu();
    return;
  }
  showModal(
    'Forfeit',
    `<div class="menu-grid start-grid">${btn('forfeit-game', 'Forfeit game', 'menu-1', !inBattle, 'style="grid-row:1;grid-column:1"')}${btn('forfeit-series', 'Forfeit series', 'menu-1', false, 'style="grid-row:1;grid-column:2"')}</div>`,
    'forfeit',
  );
  $('forfeit-game').onclick = () => forfeit('game');
  $('forfeit-series').onclick = () => forfeit('series');
  if (!reopen) (inBattle ? $('forfeit-game') : $('forfeit-series')).focus({preventScroll: true});
}
// The player of the battle that just ended, for the Challenge view (v1.84.0; Martin, 2026-12-26: "Can we also put
// rematch functiuonality udner challenge user? And just list the most recent user under thgere?"). '' while a battle
// runs, during a series, and once the ended battle's room is gone. The name is the one in their side panel.
// The name is only shown; it is saved with the recent users when a challenge to it is sent, like any other name ("we
// shouldn't kep track of every recent user if we haven't successfully rematched them, or asked for them by name").
const lastOpponent = () => {
  const {live, inSeries} = menuState();
  // A saved battle that is played again is no battle that just ended, so it names nobody here (v1.104.0).
  return live && !app.watch && !!app.state.room && !!app.state.ended && !inSeries
    ? app.arena?.foeName(ownUser()) || ''
    : '';
};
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
  // The player of the battle that just ended stands first, saved or not, so a rematch is A on the first name.
  const sameUser = (one, other) =>
    one.toLowerCase().replace(/[^a-z0-9]/g, '') === other.toLowerCase().replace(/[^a-z0-9]/g, '');
  const last = lastOpponent(),
    saved = readRecentUsers(localStorage);
  const names = (last ? [last, ...saved.filter(name => !sameUser(name, last))] : saved).slice(0, RECENT_USERS_LIMIT),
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
