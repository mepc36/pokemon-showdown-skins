import './styles.css';
import './battle-data.ts';
import {ShowdownSession, CHAT_MESSAGE_LIMIT} from './session.mjs';
import {ShowdownAuth} from './auth.mjs';
import {availableChoices, isDoublesRoom, isRandomRoom, isVgcFormat} from './protocol.mjs';
import {RANDOM, VGC} from './formats.mjs';
import {createDoublesView} from './doubles-view.js';
import {shortFormatName, parseSets} from './teams.mjs';
import championsData from './champions-moves.json';
import {startController, navigate} from './controller.mjs';
import {PlayerRating} from './rating.mjs';
import {readRecord, recordElo, resetRecord, sinceLabel} from './record.mjs';
import {readRecentUsers, RECENT_USERS_LIMIT} from './recent-users.mjs';
import {readOptions, writeOption} from './options.mjs';
import {Music, cryFile, musicActive, replayMusicOver, timerToneDue} from './music.js';
import {PossibleSets, possibleSets, narrowSets, certainMoves, knowsFourMoves, newToSets} from './possible-sets.mjs';
import {checkForNewerSets, readSavedSets} from './sets-update.mjs';
import {assetPath, missingAssetWarning} from './assets.mjs';
import {
  escapeHtml,
  facts,
  typeBadges,
  moveList,
  rolePages,
  movePages,
  abilityPage,
  fitMoveDescription,
  itemIcon,
  regionalForm,
} from './info-components.mjs';
import {demoLines, demoRequest} from './demo.mjs';
import {moveGroup, typeChart} from './move-groups.mjs';
import {panelRows, factorLabel, hitsEachTarget} from './immunity.mjs';
import {
  moveInformation,
  abilityInformation,
  effectName,
  knownOwnMoves,
  speciesInformation,
  stableOwnOrder,
  rosterOrder,
} from './information.mjs';

const $ = id => document.getElementById(id);
const escape = escapeHtml;
// Species name with a small region tag for regional forms.
const nameTag = (name, tagClass = 'form-tag') => {
  const form = regionalForm(name);
  return `<span class="mon-name">${escapeHtml(form.base)}</span>${form.region ? `<small class="${tagClass}">${escapeHtml(form.region.toUpperCase())}</small>` : ''}`;
};
const btn = (id, label, row, disabled = false, extra = '') =>
  `<button id="${id}" data-nav data-row="${row}" ${disabled ? 'disabled' : ''} ${extra}>${label}</button>`;
let arena,
  session,
  auth,
  config,
  state = {},
  fixture = true,
  tera = false,
  lastRequest,
  lastMovesRequest,
  selectedRequest,
  localNotice = '',
  ignoreButtons = new Set();
// The last move list the server sent for each own Pokémon, by ident, with PP as of that request.
const lastMovesByPokemon = new Map();
let diagnosticLines = [];
let ownOrder = [];
let shownTeam = 'own';
let previewIndex = null;
// Set when a battle room opens; the first render that has moves puts the cursor on the first move.
let landOnFirstMove = false;
let foePreviewIndex = null; // opponent roster slot under the cursor; the panels compare against it instead of their active Pokémon
let teraLabel = null; // Tera button text for the active Pokémon, restored after a bench preview
let modalReturnFocus = '';
let selectedMoveId = '',
  infoPage = null,
  rating = null,
  autoTimerRoom = '';
const modal = $('modal');
// A doubles (VGC) battle has its own controls in doubles-view.js. Everything in this file that is written for one
// active Pokémon per side hands over to it first, so none of it runs for a doubles battle.
let doublesView = null;
const doublesMode = () => !fixture && !!doublesView && isDoublesRoom(state.room);
// The opponent's roster: a random battle fills gaps from its sets data, a doubles battle reads the renderer alone.
const foes = () => (doublesMode() ? arena.opponentsPlain() : arena.opponents());
// Music is always enabled, including on devices with the old saved mute setting.
const music = new Music(undefined, {storage: null});
const sets = new PossibleSets();
// Errors in the app's own code are kept since the page loaded (newest first) and each one opens the error view at
// once, over whatever view was open, so the exact message can be read or screenshotted. B dismisses it.
// The Errors view in the Select menu lists them all; Clear empties the list.
const errors = [];
function reportError(error, where = '') {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  errors.unshift({at: new Date(), where, message, stack: error instanceof Error && error.stack ? error.stack : ''});
  if (errors.length > 50) errors.length = 50;
  showError(errors[0]);
}
const errorEntry = (entry, full) =>
  `<div class="error-entry"><small>${escape(entry.at.toLocaleTimeString())}${entry.where ? ` · ${escape(entry.where)}` : ''}</small><p>${escape(entry.message)}</p>${full && entry.stack ? `<pre class="error-stack">${escape(entry.stack)}</pre>` : ''}</div>`;
function showError(entry) {
  const returnTo = modalReturnFocus;
  if (modal.open) modal.close();
  showModal(
    'Error',
    `${errorEntry(entry, true)}<p class="small">B closes this. The Errors view in the Select menu keeps it.</p>`,
    'error',
  );
  // The cursor returns to where it was before any view opened, not to the view this one replaced.
  if (returnTo) modalReturnFocus = returnTo;
}
// Warnings (v1.53.0; Martin, 2026-12-03). A warning is one line in the Errors view. It opens nothing and stops nothing.
// So that it is seen, a small ⚠️ mark sits over the field with the number of warnings not looked at yet, like "⚠️2". It
// has the size and the look of the 💬 unread-chat mark and sits right above that mark's place, so neither moves the
// other. Opening the Errors view takes the mark away. Each `cause` is written once per page load.
const warned = new Set();
let unseenWarnings = 0;
function reportWarning(cause, message) {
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
// The sets data keeps itself up to date (sets-update.mjs). The app looks for a newer copy once a day at most, after it
// has opened, and at once when a random battle shows a Pokémon that the copy does not have (`missing`). The lines it
// writes, each with the ⚠️ mark:
//   a newer copy was downloaded and is in use              "Sets data updated."
//   the daily look failed (GitHub not reached, bad data)   "Could not check for a sets data update."
//   a Pokémon is missing and no newer copy could be had    "Sets data is out of date: Stantler is missing. Could not update."
// A changed level or a changed set raises no line of its own: the daily look brings both in, and says "Sets data updated.".
let setsLookRunning = false;
const redrawForSets = () => {
  renderRoster();
  if (!doublesMode()) renderMovePreview();
  refreshInformation();
};
async function lookForNewerSets(missing = '') {
  if (setsLookRunning || !sets.snapshot) return;
  setsLookRunning = true;
  const result = await checkForNewerSets({current: sets.snapshot, storage: localStorage, force: !!missing});
  setsLookRunning = false;
  if (result.status === 'updated') {
    sets.use(result);
    reportWarning(`sets-updated-${result.snapshot.source.commit}`, 'Sets data updated.');
    redrawForSets();
  } else if (missing)
    reportWarning('sets-missing', `Sets data is out of date: ${missing} is missing. Could not update.`);
  else if (result.status === 'failed') reportWarning('sets-look-failed', 'Could not check for a sets data update.');
}
// A Pokémon of a random battle that is new to the sets data (newToSets) makes the app look for a newer copy at once,
// whatever the day's look found. That happens once per page load. A Pokémon that has Transformed shows another
// species, so it is left out. Each Pokémon is looked up once per snapshot.
const setsChecked = new Map();
let setsCheckedFor = null,
  setsForced = false;
function checkSetsData() {
  if (fixture || setsForced || setsLookRunning || !arena || !sets.snapshot || !isRandomRoom(state.room)) return;
  if (setsCheckedFor !== sets.snapshot) {
    setsChecked.clear();
    setsCheckedFor = sets.snapshot;
  }
  const inBattle = [
    ...arena
      .opponents()
      .filter(slot => slot.revealed && !slot.transformed)
      .map(slot => slot.name),
    ...ownTeam().map(pokemon => pokemon.details.split(',')[0]),
  ];
  for (const name of inBattle) {
    if (!setsChecked.has(name)) setsChecked.set(name, newToSets(sets.snapshot, name));
    if (setsChecked.get(name)) {
      setsForced = true;
      void lookForNewerSets(name);
      return;
    }
  }
}
function showErrors() {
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
const safe = fn => {
  try {
    fn();
  } catch (error) {
    reportError(error);
  }
};

// Your clock as last drawn during a live battle, so a tone sounds once as it passes 60, 30, 20, 15, 10 and 5 seconds.
let ownClock = null;
function updateTimer() {
  const on = fixture || state.timerOn;
  const seconds = session?.timerRemaining();
  const counting = !fixture && state.timerOn && !state.ended && seconds != null ? seconds : null;
  if (timerToneDue(ownClock, counting)) music.tone();
  ownClock = counting;
  const clock = value => `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
  $('timer-value').textContent = !on ? 'Timer off' : seconds == null ? 'Timer on' : clock(seconds);
  // The opponent's clock is only known from server warnings; it shows the last warned value, not a countdown.
  $('foe-timer-value').textContent = on && state.foeTimerSeconds != null ? clock(state.foeTimerSeconds) : '—';
  // A clock at or under 30 seconds turns red. Both rows follow the same rule; only the color changes, so nothing resizes.
  $('timer-value').parentElement.dataset.low = String(!!on && seconds != null && seconds <= 30);
  $('foe-timer-value').parentElement.dataset.low = String(
    !!on && state.foeTimerSeconds != null && state.foeTimerSeconds <= 30,
  );
}

function showModal(title, content, view = '') {
  const previousFocus = modal.open ? document.activeElement?.id : '';
  if (!modal.open) modalReturnFocus = document.activeElement?.id || '';
  if (view !== 'chat') releaseReplay();
  infoPage = null;
  modal.dataset.view = view;
  $('modal-title').textContent = title;
  $('modal-body').innerHTML = content;
  if (!modal.open) modal.showModal();
  ($(previousFocus) || $('modal-close')).focus({preventScroll: true});
  modal.scrollTop = 0;
}
function closeModal() {
  infoPage = null;
  modal.close();
  releaseReplay();
  const target = $(modalReturnFocus);
  (target && !target.disabled ? target : document.querySelector('#choices button:not(:disabled)'))?.focus({
    preventScroll: true,
  });
}
$('modal-close').onclick = closeModal;
modal.addEventListener('cancel', event => {
  event.preventDefault();
  closeModal();
});

// Chat: a modal that shows one turn of Showdown's battle log at a time. Showdown writes the whole
// log into #hidden-log; each turn starts with an <h2 class="battle-history">Turn N</h2> heading.
// During a replay the log on the page only reaches the turn the replay is on, so the turns are read from the copy of
// the whole battle's log that the renderer kept (arena.logNodes): every turn then has all of its lines.
let chatTurn = null; // index of the shown turn; null = the latest turn
function chatTurns() {
  const turns = [[]];
  for (const node of arena ? arena.logNodes() : $('hidden-log').querySelectorAll('.inner > *')) {
    if (node.tagName === 'H2') turns.push([]);
    turns.at(-1).push(node);
  }
  return turns.filter(turn => turn.length);
}
// Opening the chat (Martin, 2026-12-03). In a live battle it opens on the newest turn that has lines. During a replay
// it opens on the turn the replay is showing: the replay on turn 2 opens the chat on Turn 2, with everything that
// happened in turn 2. A replay that is running is held for as long as the chat is open and carries on when the chat
// closes, so the turn on the field never moves on behind the chat. A replay that was already paused stays paused.
let chatHeldReplay = false;
function openChat() {
  chatTurn = null;
  if (arena?.replaying) {
    if (arena.replayRunning) {
      arena.pause();
      chatHeldReplay = true;
    }
    const at = chatTurns().findIndex(turn => turnNumber(turn) === arena.turn);
    chatTurn = at >= 0 ? at : arena.turn < 1 ? 0 : null;
  }
  showChat();
}
function releaseReplay() {
  if (!chatHeldReplay) return;
  chatHeldReplay = false;
  if (arena?.replaying) arena.play();
}
// What the two players wrote, placed with the turn it was written in. The log is drawn as the animation plays, so a
// message can be ahead of the log; until its turn has a heading it sits with the newest turn that has one.
const turnNumber = turn => (turn[0]?.tagName === 'H2' ? Number(turn[0].textContent.match(/\d+/)?.[0]) || 0 : 0);
// The Options view's choices, read from local storage when the page loads and kept there when one changes.
let options = readOptions(localStorage);
// The chat as it is shown: both players' messages, or only your own while the other player's chat is hidden in
// Options. Each message carries a key that stays the same when a reconnect reads the room's log again: its turn,
// writer and text, and which one it is among messages with the same three.
function shownChat() {
  const seen = new Map();
  return ((!fixture && state.chat) || [])
    .map(message => {
      const same = JSON.stringify([message.turn, message.name, message.text]),
        nth = (seen.get(same) || 0) + 1;
      seen.set(same, nth);
      return {...message, key: `${same}#${nth}`};
    })
    .filter(message => message.own || !options.hideFoeChat);
}
function chatMessages(turns) {
  const numbers = turns.map(turnNumber),
    placed = turns.map(() => []);
  for (const message of shownChat()) {
    let at = numbers.lastIndexOf(message.turn);
    if (at < 0) at = numbers.findLastIndex(number => number <= message.turn);
    (placed[Math.max(0, at)] ||= []).push(message);
  }
  return placed;
}
// The unread mark on the field shows while the other player has written something the chat has not shown yet. A
// message counts as read only once the chat has shown the turn it sits in; opening the chat on another turn leaves
// the mark up. `chatRead.keys` holds the read messages of the current battle room.
let chatRead = {room: '', keys: new Set()},
  chatShown = '';
// Sending chat (v1.51.0). The chat view ends with one row: a text box and, to its right, the Send button. The box is
// typed in by tapping it, which brings up the iPad's own keyboard; the cursor never goes to it. The keyboard's Enter key
// and the Send button both send. Left and Right move the cursor between the view's × and Send; Up and Down still turn
// the turns. The line over the row holds the reason a message was not sent: the app's own (a message that starts with
// "/" or "!" would be a command to the server), or the server's (muted, moderated chat, typing too quickly). The line
// and the row always keep their place and size.
// The row is drawn once and then left alone, like the text box of Challenge a user: redrawing it while it is being
// typed in would close the keyboard.
let chatError = '',
  chatOwnBefore = null;
const canChat = () => !fixture && !!session?.canChat();
const ownChatCount = () => (state.chat || []).filter(message => message.own).length;
function sendChat() {
  const box = $('chat-text');
  chatError = '';
  try {
    if (session.chat(box.value)) {
      box.value = '';
      chatOwnBefore = ownChatCount();
    }
  } catch (error) {
    chatError = error.message;
  }
  if (modal.open && modal.dataset.view === 'chat') showChat();
}
const chatStamp = () =>
  `${(state.chat || []).length}|${options.hideFoeChat}|${canChat()}|${chatError || state.chatNotice || ''}`;
function updateChatUnread() {
  if (chatRead.room !== (state.room || '')) chatRead = {room: state.room || '', keys: new Set()};
  const unread = message => !message.own && !chatRead.keys.has(message.key),
    mark = $('chat-unread');
  if (!shownChat().some(unread)) {
    mark.hidden = true;
    return;
  }
  // The mark names the turn to go to: the earliest turn that holds an unread message (Martin, 2026-11-30). The chat opens
  // on the newest turn and Up goes back a turn at a time, so the later unread turns are passed on the way there.
  // A message written before the first turn sits under "Battle start", so the mark says Start.
  const turns = chatTurns(),
    at = chatMessages(turns).findIndex(placed => placed?.some(unread));
  const label = turns[at]?.[0]?.tagName === 'H2' ? String(turnNumber(turns[at])) : 'Start';
  if (mark.dataset.turn !== label) {
    mark.dataset.turn = label;
    mark.innerHTML = `💬<strong>${escape(label)}</strong>`;
    mark.setAttribute(
      'aria-label',
      label === 'Start' ? 'New chat message at the battle start' : `New chat message on turn ${label}`,
    );
  }
  mark.hidden = false;
}
function showChat(step = 0) {
  // Your own message has come back from the server: the chat goes to the newest turn, where the message sits.
  if (chatOwnBefore !== null && ownChatCount() > chatOwnBefore) {
    chatOwnBefore = null;
    if (!step) chatTurn = null;
  }
  const turns = chatTurns(),
    messages = chatMessages(turns);
  // The current turn is left out while it has no lines yet, so the chat opens on the newest turn with lines.
  const hasLines = (turn, at) => turn.some(node => node.tagName !== 'H2') || !!messages[at]?.length;
  const latest = Math.max(0, turns.findLastIndex(hasLines));
  const opening = chatTurn ?? latest;
  // Down from the newest turn wraps to Battle start, and Up from Battle start wraps back to it.
  const index = opening + step > latest ? 0 : opening + step < 0 ? latest : opening + step;
  chatTurn = index;
  const turn = turns[index] || [];
  const title = turn[0]?.tagName === 'H2' ? turn[0].textContent : 'Battle start';
  // Chat is written as plain text: every character of a name or a message is escaped.
  const lines =
    turn
      .filter(node => node.tagName !== 'H2')
      .map(node => node.outerHTML)
      .join('') +
    (messages[index] || [])
      .map(
        message =>
          `<div class="chat chat-message" data-own="${message.own}"><strong>${escape(message.name)}:</strong> ${escape(message.text)}</div>`,
      )
      .join('');
  // The turn's lines are drawn again whenever they change; the row with the text box is drawn once per opening.
  if (!(modal.open && modal.dataset.view === 'chat' && $('chat-form'))) {
    chatError = '';
    chatOwnBefore = null;
    showModal(
      title,
      `<div id="chat-turn" class="chat-turn"></div><p id="chat-notice" class="chat-notice" role="status"></p>
      <form id="chat-form" class="chat-form"><input id="chat-text" type="text" maxlength="${CHAT_MESSAGE_LIMIT}" aria-label="Chat message" placeholder="Tap to type a message" enterkeyhint="send" autocomplete="off">${btn('send-chat', 'Send', 'chat-send')}</form>`,
      'chat',
    );
    $('chat-form').onsubmit = event => {
      event.preventDefault();
      sendChat();
    };
  } else $('modal-title').textContent = title;
  $('chat-turn').innerHTML = lines || '<p class="small">Nothing happened yet.</p>';
  $('chat-notice').textContent = chatError || state.chatNotice || '';
  // Without a battle's room there is nobody to write to: the box and the button keep their places and are switched off.
  $('chat-text').disabled = $('send-chat').disabled = !canChat();
  if ($('send-chat').disabled && document.activeElement === document.body)
    $('modal-close').focus({preventScroll: true});
  chatShown = chatStamp();
  if (chatRead.room !== (state.room || '')) chatRead = {room: state.room || '', keys: new Set()};
  for (const message of messages[index] || []) if (!message.own) chatRead.keys.add(message.key);
  updateChatUnread();
}
// New log lines while the chat is open re-render the shown turn but never move it. Showdown
// appends lines as the animation plays, after the arena callback, so the log element is watched.
let chatRefreshQueued = false;
function refreshChat() {
  if (!modal.open || modal.dataset.view !== 'chat' || chatRefreshQueued) return;
  chatRefreshQueued = true;
  requestAnimationFrame(() => {
    chatRefreshQueued = false;
    if (modal.open && modal.dataset.view === 'chat') showChat();
  });
}
new MutationObserver(refreshChat).observe($('hidden-log'), {childList: true, subtree: true});
// Menu: Select (or H) opens the secondary controls in a modal. There is no header row.
function showMenu() {
  const reopen = modal.open && modal.dataset.view === 'menu';
  // Three buttons on each of the first two rows, so the d-pad moves between rows instead of jumping to the close
  // button. Type chart and Options share the third row, the pair in the middle of it.
  // Chat is not here: X on the controller and C on the keyboard open it.
  showModal(
    'Menu',
    `<div class="menu-grid">${btn('stats', 'Ladder stats', 'menu-1')}${btn('controls', 'Controls', 'menu-1')}${btn('errors', 'Errors', 'menu-1')}
    ${btn('setup', 'Setup', 'menu-2')}${btn('diagnostics', 'Controller check', 'menu-2')}${btn('github', 'GitHub', 'menu-2')}
    ${btn('typechart', 'Type chart', 'menu-3')}${btn('options', 'Options', 'menu-3')}</div>`,
    'menu',
  );
  // Ladder stats opens on the format the Start menu is set to.
  $('stats').onclick = () => {
    statsFormat = playFormat();
    showStats();
  };
  $('controls').onclick = showControls;
  $('errors').onclick = showErrors;
  $('typechart').onclick = showTypeChart;
  $('options').onclick = () => showOptions();
  $('setup').onclick = setup;
  $('diagnostics').onclick = diagnostics;
  // GitHub opens the repository in a new tab. The source archive the build still makes is no longer linked from here.
  $('github').onclick = () => window.open('https://github.com/mepc36/pokemon-showdown-skins', '_blank', 'noopener');
  if (!reopen) $('stats').focus({preventScroll: true});
}
// Options: one row per choice. Each row is a button that A switches on or off; a check mark shows which it is, and the
// button's words never change, so nothing in the view moves. A choice is saved at once and read again on the next visit.
const OPTIONS = [['hideFoeChat', 'Hide chat messages from the other player']];
function showOptions(focusId = '') {
  showModal(
    'Options',
    `<div class="options-list">${OPTIONS.map(([name, label]) =>
      btn(
        `option-${name}`,
        `<span class="option-check" aria-hidden="true">${options[name] ? '✓' : ''}</span><span>${escape(label)}</span>`,
        `option-${name}`,
        false,
        `role="switch" aria-checked="${!!options[name]}"`,
      ),
    ).join('')}</div>`,
    'options',
  );
  for (const [name] of OPTIONS)
    $(`option-${name}`).onclick = () => {
      options = writeOption(localStorage, name, !options[name]);
      showOptions(`option-${name}`);
      render();
    };
  $(focusId || `option-${OPTIONS[0][0]}`).focus({preventScroll: true});
}
// Controls: what each controller button and keyboard key does, one row per action. Keep it in step with BUTTONS and
// the keys in controller.mjs.
const CONTROLS = [
  ['Move the cursor, page inside a view', 'D-pad or left stick', 'Arrow keys'],
  ['Press the button under the cursor', 'A', 'Enter'],
  ['Close a view, undo a choice, go to your first move', 'B', 'Escape'],
  ['Accept or decline a challenge, then A again to confirm', 'A or B', 'Enter or Escape'],
  ["Go to your active Pokémon's first move", 'Top left bumper', '1'],
  ['Go to their active Pokémon', 'Top right bumper', '2'],
  ['Open or close a move or Pokémon page', 'Y', 'I'],
  ['Open or close the chat', 'X', 'C'],
  ['Open the Select menu', 'Select', 'Tab'],
  ['Open the Start menu', 'Start', 'Space'],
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
// Start (9) opens the battle menu: sign in / find a battle / cancel the search, challenge a user / cancel the
// challenge, and Forfeit.
// Connecting or signing in from the menu opens it again once Showdown confirms the login, with the cursor on
// Find Battle. Nothing is searched for until a button is pressed.
let menuAfterLogin = false;
// The user whose challenge is waiting for an answer. It shows the moment it arrives, during a battle too, over the
// whole screen, and nothing else can be done until it is answered. It has two buttons, Accept and Decline; the d-pad
// moves between them and A presses the one under the cursor, which starts on Accept. Either answer is then asked
// once more, with Yes and No and the cursor on Yes; No (or B) goes back to Accept and Decline. Accepting during a
// battle forfeits that battle, and the question says so. `challengeStep` holds the answer picked for the challenger
// on screen ('' until one is picked).
const incomingChallenger = () => (!fixture && state.authenticated ? state.challengers?.[0] || '' : '');
let challengeStep = {name: '', choice: ''},
  challengeDrawn = '',
  challengeReturn = '',
  challengeRestore = '';
// Puts the cursor back where it was before the challenge appeared. It runs after the screen is redrawn, because the
// redraw replaces the buttons.
function restoreAfterChallenge() {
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
function drawChallenge() {
  const challenger = incomingChallenger();
  if (challengeStep.name !== challenger) challengeStep = {name: challenger, choice: ''};
  $('challenge-incoming').hidden = !challenger;
  const inBattle = !!state.room && !state.ended;
  // A challenge in another format than Gen 9 Random Battle names its format.
  const vgc = !!challenger && isVgcFormat(state.challengeFormats?.[challenger.toLowerCase().replace(/[^a-z0-9]/g, '')]);
  $('challenge-question').textContent = !challenger
    ? ''
    : challengeStep.choice === 'accept'
      ? inBattle
        ? 'Are you sure you want to leave and forfeit the current game?'
        : `Accept ${challenger}'s challenge?`
      : challengeStep.choice === 'decline'
        ? `Decline ${challenger}'s challenge?`
        : `${challenger} challenges you${vgc ? ` · ${formatLabel(VGC.key)}` : ''}`;
  $('challenge-a-label').textContent = challengeStep.choice ? 'Yes' : 'Accept';
  $('challenge-b-label').textContent = challengeStep.choice ? 'No' : 'Decline';
  // The cursor goes to the first button each time the question changes, and stays where the d-pad put it otherwise.
  // Where the cursor was is remembered when the challenge appears, and it goes back there once it is answered.
  const drawn = challenger ? `${challenger}|${challengeStep.choice}` : '';
  if (drawn && !challengeDrawn) challengeReturn = document.activeElement?.id || '';
  if (drawn && drawn !== challengeDrawn && !modal.open) $('challenge-a').focus({preventScroll: true});
  if (!drawn && challengeDrawn) challengeRestore = challengeReturn;
  challengeDrawn = drawn;
}
function pressChallenge(button) {
  const challenger = incomingChallenger();
  if (!challenger) return;
  if (!challengeStep.choice) challengeStep = {name: challenger, choice: button === 'a' ? 'accept' : 'decline'};
  else if (button === 'b') challengeStep = {name: challenger, choice: ''};
  else {
    const accept = challengeStep.choice === 'accept';
    challengeStep = {name: '', choice: ''};
    safe(() => (accept ? session.acceptChallenge(challenger) : session.rejectChallenge(challenger)));
  }
  drawChallenge();
  restoreAfterChallenge();
}
$('challenge-a').onclick = () => pressChallenge('a');
$('challenge-b').onclick = () => pressChallenge('b');
function showBattleMenu() {
  const reopen = modal.open && modal.dataset.view === 'battle';
  // Opening the menu puts away the last answer about a challenge (user not found, challenge rejected).
  if (!reopen && !fixture) {
    challengeError = '';
    session.clearChallengeNotice();
  }
  const primaryLabel =
    fixture || session?.stopped
      ? 'Connect to Showdown'
      : !state.authenticated
        ? 'Sign in with Showdown'
        : state.searching
          ? 'Cancel search'
          : 'Find Battle';
  const live = !fixture && !session?.stopped && state.authenticated;
  // A battle this account is in and could give up. Forfeit shows only then.
  const inBattle = live && !!state.room && !state.ended;
  const primaryDisabled =
    !fixture &&
    !session?.stopped &&
    (!state.authenticated ? !state.challenge : (!!state.room && !state.ended) || !!state.challengeTo);
  // The second button challenges a named user. While a challenge is waiting for its answer, it cancels that challenge.
  const challenging = live && !!state.challengeTo;
  // The Format button says which format Find Battle and Challenge User are for, and opens the list of formats.
  // A VGC search and a VGC challenge both need a team, so in VGC the team button sits beside Format; it reads
  // "Pick a team" until one is picked and the team's name after. In Random Battle there is no team button.
  const vgcMode = live && playFormat() === VGC.key,
    vgcTeam = vgcMode ? readVgcTeam() : null;
  const needsTeam = vgcMode && !vgcTeam;
  const formatLocked = !live || state.searching || !!state.challengeTo || (!!state.room && !state.ended);
  // After a battle, one button challenges the same player again (Martin, 2026-12-05): "Rematch Name" stands where
  // Forfeit stands during the battle. It challenges in the format of the battle that just ended, with the team picked
  // now in VGC. Showdown lets anyone be challenged who has not blocked challenges, so no friendship is needed, and a
  // sent challenge puts the name on top of the recent users. The name is the one drawn under the Turn badge.
  const rematchName = live && !!state.room && !!state.ended ? arena?.foeName(config.username) || '' : '';
  const rematchVgc = !!rematchName && isDoublesRoom(state.room);
  // Until the app is connected and signed in, the menu is the one button that does that. Signed in, its buttons fill
  // rows of three from the top (Martin, 2026-12-05; rows of two before), in this order: Find Battle, Challenge User,
  // Format, the team (VGC only), then Forfeit during a battle or Rematch after one. So only the last row can hold
  // fewer than three buttons, and those sit in the middle of their row (styles.css).
  // Every button is the size of a Select menu button.
  const buttons = [
    ['primary', primaryLabel, primaryDisabled || (live && !state.searching && needsTeam), 'class="primary"'],
  ];
  if (live) {
    buttons.push([
      'challenge',
      challenging ? 'Cancel challenge' : 'Challenge User',
      !challenging && (!session.canStartBattle() || needsTeam),
      '',
    ]);
    buttons.push(['format', `Format: ${escape(formatLabel(playFormat()))}`, formatLocked, '']);
    if (vgcMode)
      buttons.push([
        'vgc-team',
        escape(vgcTeam ? vgcTeam.title : 'Pick a team'),
        formatLocked,
        vgcTeam ? `aria-label="Team: ${escape(vgcTeam.title)}"` : '',
      ]);
    if (inBattle) buttons.push(['forfeit', 'Forfeit…', false, '']);
    else if (rematchName)
      buttons.push([
        'rematch',
        `Rematch ${escape(rematchName)}`,
        !session.canStartBattle() || !!state.challengeTo || (rematchVgc && (!state.vgc || !readVgcTeam())),
        `aria-label="Rematch: challenge ${escape(rematchName)} again"`,
      ]);
  }
  // The d-pad's rows are the rows on the screen: three buttons each.
  showModal(
    'Battle',
    `<div class="menu-grid start-grid">${buttons.map(([id, label, disabled, extra], at) => btn(id, label, `menu-${Math.floor(at / 3) + 1}`, disabled, extra)).join('')}</div>`,
    'battle',
  );
  if (live) $('format').onclick = () => showFormats('battle');
  if ($('vgc-team')) $('vgc-team').onclick = () => showTeams();
  $('primary').onclick = () =>
    safe(() => {
      localNotice = '';
      closeModal();
      if (fixture || session.stopped) {
        menuAfterLogin = true;
        startLive();
        return;
      }
      if (!state.authenticated) {
        if (!auth.clientId) setup();
        else {
          menuAfterLogin = true;
          void session.login(true);
        }
      } else if (state.searching) session.cancelSearch();
      else if (playFormat() === VGC.key) session.searchVgc(readVgcTeam()?.id);
      else session.search();
    });
  if (live)
    $('challenge').onclick = () =>
      safe(() => {
        if (state.challengeTo) {
          session.cancelChallenge();
          closeModal();
        } else showChallenge();
      });
  if (inBattle) $('forfeit').onclick = forfeit;
  // Rematch closes the menu: the field then shows "Waiting for Name", or the server's answer if it refuses.
  if ($('rematch'))
    $('rematch').onclick = () =>
      safe(() => {
        challengeError = '';
        session.challenge(rematchName, rematchVgc);
        closeModal();
      });
  // Focus the first button that can be pressed: Find Battle is disabled mid-battle, so Forfeit takes the cursor then.
  if (!reopen)
    (document.querySelector('.start-grid button:not([disabled])') || $('modal-close')).focus({preventScroll: true});
}

// VGC team: the teams uploaded to the Showdown account, newest first, 2 columns of 5 like the recent users. The
// teambuilder runs in its own tab on Showdown's site; a team built there reaches this app once it is uploaded to the
// account. A on a team marks it as the team every VGC battle uses, and B goes back to the Start menu, where the
// team's name now sits. Only its number and name are kept in this browser: each search, challenge and accept reads
// the team itself from the account again, so an edit made in the teambuilder is never missed.
// The room the offline preview's test battle plays in, before any real battle.
const DEMO_ROOM = `battle-${RANDOM.id}-0`;
const VGC_TEAM_KEY = 'ps-mve-vgc-team',
  TEAM_CELLS = 10;
// The format the Start menu plays, by its key in formats.mjs: 'random' or 'vgc'. It is remembered in this browser. VGC can be the format only
// while the server lists a VGC regulation that can be searched for.
const FORMAT_KEY = 'ps-mve-format';
const playFormat = () => (localStorage.getItem(FORMAT_KEY) === VGC.key && state.vgc ? VGC.key : RANDOM.key);
const formatLabel = key => (key === VGC.key && state.vgc ? shortFormatName(state.vgc.name) : RANDOM.label);
const formatKeys = () => (!fixture && state.vgc ? [RANDOM.key, VGC.key] : [RANDOM.key]);
// Format: the list of formats, in the same ten cells as the team list. A marks a format and B goes back to the view
// the list was opened from, which then shows that format. The Start menu's format is the one battles use; the Ladder
// stats view has its own, so looking at another format's stats never changes what Find Battle searches for.
let formatsFor = 'battle',
  statsFormat = RANDOM.key;
function showFormats(target = formatsFor) {
  const reopen = modal.open && modal.dataset.view === 'formats';
  formatsFor = target;
  const keys = formatKeys(),
    chosen = target === 'stats' ? statsFormat : playFormat();
  const focusId = reopen ? document.activeElement?.id : '';
  showModal(
    'Format',
    `<div id="format-list" class="recent-users" aria-label="Formats">${Array.from({length: TEAM_CELLS}, (_, at) =>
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
      if (target === 'stats') statsFormat = key;
      else localStorage.setItem(FORMAT_KEY, key);
      showFormats(target);
    };
  });
  ($(focusId) || $(`format-${Math.max(1, keys.indexOf(chosen) + 1)}`))?.focus({preventScroll: true});
}
function readVgcTeam() {
  try {
    const team = JSON.parse(localStorage.getItem(VGC_TEAM_KEY));
    return Number.isInteger(team?.id) && typeof team.title === 'string' ? team : null;
  } catch {
    return null;
  }
}
// The list holds ten teams a page. Down on the last row shows the next ten and up on the first row the ten before;
// the status line says which page is showing. `teamsPage` is the page on screen.
let teamsCursorPlaced = false,
  teamsPage = 0; // the cursor goes to the chosen team once, when the list first shows
const vgcTeams = () => (state.teams || []).filter(team => isVgcFormat(team.format));
// `focusTeam` is the number of a team to put the cursor on: the one whose Pokémon were just looked at.
function showTeams(load = true, focusTeam = null) {
  const reopen = modal.open && modal.dataset.view === 'teams';
  if (!reopen) teamsCursorPlaced = false;
  const all = vgcTeams(),
    chosen = readVgcTeam(),
    pages = Math.max(1, Math.ceil(all.length / TEAM_CELLS));
  const wantedAt = all.findIndex(team => team.id === (focusTeam ?? (teamsCursorPlaced ? null : chosen?.id)));
  if (wantedAt >= 0) teamsPage = Math.floor(wantedAt / TEAM_CELLS);
  else if (!teamsCursorPlaced) teamsPage = 0;
  teamsPage = Math.min(teamsPage, pages - 1);
  const teams = all.slice(teamsPage * TEAM_CELLS, (teamsPage + 1) * TEAM_CELLS);
  const problem =
    state.teamsStatus === 'loading' && !state.teams
      ? 'Reading your teams…'
      : state.teamsStatus && !['loading', 'ready'].includes(state.teamsStatus)
        ? state.teamsStatus
        : state.teams && !all.length
          ? 'No VGC team is uploaded to this account yet.'
          : '';
  const status = problem || (pages > 1 ? `Page ${teamsPage + 1} of ${pages}` : '');
  const focusId = reopen ? document.activeElement?.id : '';
  showModal(
    'VGC team',
    `<p id="teams-status" class="challenge-notice" role="status" data-quiet="${!problem}">${escape(status)}</p>
    <div id="team-list" class="recent-users" aria-label="Your uploaded VGC teams, newest first">${Array.from(
      {length: TEAM_CELLS},
      (_, at) =>
        teams[at]
          ? btn(
              `team-${at + 1}`,
              `<span class="team-title">${escape(teams[at].title)}</span><small>${escape(shortFormatName(teams[at].formatName).replace(/^VGC /, ''))}</small>`,
              `team-${(at % 5) + 1}`,
              false,
              `data-chosen="${teams[at].id === chosen?.id}"`,
            )
          : `<button class="recent-empty" disabled aria-hidden="true"></button>`,
    ).join('')}</div>
    <p class="small">Y shows a team's Pokémon. Upload a team in Showdown's teambuilder to see it here.</p>`,
    'teams',
  );
  teams.forEach((team, at) => {
    $(`team-${at + 1}`).onclick = () => {
      localStorage.setItem(VGC_TEAM_KEY, JSON.stringify({id: team.id, title: team.title, format: team.format}));
      showTeams(false);
    };
  });
  const listed = wantedAt >= 0 ? $(`team-${(wantedAt % TEAM_CELLS) + 1}`) : teamsCursorPlaced ? null : $('team-1');
  const target = listed || $(focusId);
  if (all.length) teamsCursorPlaced = true;
  if (target && !target.disabled) target.focus({preventScroll: true});
  // Asked for after the view is up, so the list that arrives is drawn into this view.
  if (load) safe(() => session.loadTeams());
}
// Up on the first row or down on the last row of the team list turns its page, and the cursor stays in its column.
// It answers false when there is no page that way, and the d-pad then moves as in any other view.
function turnTeamsPage(direction) {
  const cell = Number(document.activeElement?.id.match(/^team-(\d+)$/)?.[1]);
  if (!cell) return false;
  const row = (cell - 1) % 5,
    column = Math.floor((cell - 1) / 5),
    pages = Math.ceil(vgcTeams().length / TEAM_CELLS);
  if (direction === 'down' && row === 4 && teamsPage < pages - 1) teamsPage++;
  else if (direction === 'up' && row === 0 && teamsPage > 0) teamsPage--;
  else return false;
  showTeams(false);
  ($(`team-${column * 5 + (direction === 'down' ? 1 : 5)}`) || $('team-1'))?.focus({preventScroll: true});
  return true;
}
// Y on a team in the list shows its six Pokémon: item, ability, nature, spread and the four moves. The team is
// read from the account when the view opens. B or Y goes back to the list, with the cursor on the same team.
let teamDetail = null;
function openTeamDetail() {
  const cell = Number(document.activeElement?.id.match(/^team-(\d+)$/)?.[1]);
  const team = cell ? vgcTeams()[teamsPage * TEAM_CELLS + cell - 1] : null;
  if (!team) return;
  teamDetail = {id: team.id, title: team.title, formatName: team.formatName};
  showTeamDetail();
  safe(() => session.viewTeam(team.id));
}
function showTeamDetail() {
  const view = state.teamView?.id === teamDetail.id ? state.teamView : null;
  const sets = view?.status === 'ready' ? parseSets(view.text).slice(0, 6) : [];
  const problem = !view || view.status === 'loading' ? 'Reading the team…' : view.status !== 'ready' ? view.status : '';
  const moveType = name => {
    const move = moveInformation(name);
    return championsData.moves[move.id]?.type || move.type || '';
  };
  // Six cells that never change size: a cell is empty until its Pokémon is read.
  showModal(
    teamDetail.title,
    `<p id="team-detail-status" class="challenge-notice" role="status" data-quiet="${!problem}">${escape(problem || shortFormatName(teamDetail.formatName))}</p>
    <div id="team-detail" class="team-sets">${Array.from({length: 6}, (_, at) =>
      sets[at]
        ? `<div class="team-set"><strong>${escape(sets[at].species)}</strong>
      <span><b>Item</b> ${escape(sets[at].item || '—')}</span><span><b>Ability</b> ${escape(sets[at].ability || '—')}</span>
      <small>${escape(sets[at].nature ? `${sets[at].nature} Nature` : '—')}</small><small>${escape(sets[at].spread || '—')}</small>
      <ul class="team-moves">${Array.from({length: 4}, (_, move) => (sets[at].moves[move] ? `<li data-type="${escape(moveType(sets[at].moves[move]))}">${escape(sets[at].moves[move])}</li>` : '<li class="team-move-empty"></li>')).join('')}</ul></div>`
        : '<div class="team-set team-set-empty" aria-hidden="true"></div>',
    ).join('')}</div>`,
    'teamdetail',
  );
}
// The server's reasons for refusing the team of a VGC search, in its own words. They stay up until B closes them.
function showTeamProblems(problems) {
  const shown = problems.slice(0, 8);
  showModal(
    'Team not accepted',
    `<ul class="team-problems">${shown.map(problem => `<li>${escape(problem)}</li>`).join('')}</ul>${problems.length > shown.length ? `<p class="small">And ${problems.length - shown.length} more.</p>` : ''}`,
    'teamproblems',
  );
}

// Challenge a user: a text box for a new name, typed on the iPad's own keyboard after a tap, and the last 10 users
// challenged or accepted, most recently used first, in 2 columns of 5 that the cursor moves through. A on a name
// challenges that user. The list always has its 10 cells, so the view keeps one size.
// The text box is drawn once and then left alone: redrawing it while it is being typed in would close the keyboard.
let challengeError = '';
function showChallenge() {
  const reopen = modal.open && modal.dataset.view === 'challenge';
  if (!reopen) {
    showModal(
      playFormat() === VGC.key ? `Challenge a user · ${formatLabel(VGC.key)}` : 'Challenge a user',
      `<form id="challenge-form" class="challenge-form"><input id="challenge-name" type="text" maxlength="18" aria-label="User name" placeholder="Tap to type a user name" enterkeyhint="go" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">${btn('send-challenge', 'Challenge', 'challenge-send')}</form>
      <p id="challenge-notice" class="challenge-notice" role="status"></p><div id="recent-users" class="recent-users" aria-label="Recent users, most recent first"></div>`,
      'challenge',
    );
    $('challenge-form').onsubmit = event => {
      event.preventDefault();
      sendChallenge($('challenge-name').value);
    };
  }
  const able = session.canStartBattle() && !state.challengeTo;
  $('send-challenge').disabled = !able;
  $('challenge-notice').textContent = state.challengeTo
    ? `Challenging ${state.challengeTo}…`
    : challengeError || state.challengeNotice || '';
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
    session.challenge(name, playFormat() === VGC.key);
  } catch (error) {
    challengeError = error.message;
  }
  if (modal.open && modal.dataset.view === 'challenge') showChallenge();
}

function setup() {
  showModal(
    'Connect your account',
    `<p>Sign in through Showdown. Your password stays there.</p>
    <p class="setup-origin">This origin: <code>${escape(location.origin)}</code></p>
    <label for="client-id">Public application ID</label><input id="client-id" type="text" autocomplete="off" value="${escape(auth.clientId)}" placeholder="Assigned by Pokémon Showdown">
    <p class="small">Expected account: <strong>${escape(config.username)}</strong>. Authorization is saved in this browser. No password is stored.</p>
    <div class="modal-actions">${btn('save-setup', 'Save setup', 'modal-actions')}${btn('sign-out', 'Clear saved sign-in', 'modal-actions')}</div>`,
    'setup',
  );
  $('save-setup').onclick = () => {
    const value = $('client-id').value.trim();
    if (value !== auth.clientId) {
      auth.forget();
      session.stop();
    }
    auth.clientId = value;
    localStorage.setItem('ps-mve-client-id', value);
    closeModal();
    render();
  };
  $('sign-out').onclick = () => {
    session.stop();
    auth.forget();
    closeModal();
    localNotice = 'Saved authorization cleared from this browser.';
    render();
  };
}

function diagnostics() {
  showModal(
    'Controller check',
    `<p>Press a button to check its mapping.</p>
    <pre id="input-log"></pre><label for="ignored-buttons">Ignore button numbers (comma separated)</label><input id="ignored-buttons" type="text" inputmode="numeric" value="${[...ignoreButtons].join(', ')}" placeholder="For example: 4, 5, 6, 7">
    <p class="small">Ignored buttons do nothing here. iPadOS shortcuts may still run.</p>${btn('save-ignored', 'Save ignored buttons', 'modal-actions')}`,
    'diagnostics',
  );
  // The cursor starts on no button, so A and B can be pressed to read their numbers. B does not close this screen;
  // it closes with A on × or on Save.
  $('input-log').tabIndex = -1;
  $('input-log').focus({preventScroll: true});
  $('input-log').textContent = diagnosticLines.join('\n') || 'Tap the page, then press a controller button.';
  $('save-ignored').onclick = () => {
    ignoreButtons = new Set(
      $('ignored-buttons')
        .value.split(',')
        .filter(x => x.trim())
        .map(Number)
        .filter(x => Number.isInteger(x) && x >= 0 && x < 64),
    );
    localStorage.setItem('ps-mve-ignored', JSON.stringify([...ignoreButtons]));
    closeModal();
  };
}

const currentRequest = () => (fixture ? demoRequest : state.request);
// Set inference is pure in the slot's revealed facts, and the roster re-renders several times a
// second during animations, so each opponent's result is cached until one of those facts changes.
const inferenceCache = new Map();
let inferenceSnapshot = null;
function inferSets(slot) {
  if (inferenceSnapshot !== sets.snapshot) {
    inferenceCache.clear();
    inferenceSnapshot = sets.snapshot;
  }
  const key = JSON.stringify([
    slot.name,
    slot.level,
    !!slot.transformed,
    slot.baseAbility || '',
    slot.teraType || '',
    (slot.moves || []).map(move => [move.id || move.name, !!move.copied]),
  ]);
  if (!inferenceCache.has(key)) inferenceCache.set(key, narrowSets(sets.snapshot, slot.name, slot.level, slot));
  return inferenceCache.get(key);
}
// Display order: the lead first, then the rest as first seen. Each entry keeps
// serverIndex, the position in the latest request, for stats and switches.
// Tera is used up for the rest of the battle once the log shows the own side Terastallizing.
const teraSpent = () => !!state.teraSides?.includes((state.request || lastRequest)?.side?.id);
function ownTeam() {
  const result = stableOwnOrder((fixture ? demoRequest : lastRequest)?.side?.pokemon || [], ownOrder);
  ownOrder = result.order;
  return result.team;
}
const serverIndex = index => ownTeam()[index - 1]?.serverIndex || index;
function teamSlots(side) {
  return side === 'opponent'
    ? foes()
    : Array.from({length: 6}, (_, i) => {
        const p = ownTeam()[i];
        return {
          index: i + 1,
          revealed: !!p,
          active: !!p && arena.ownActive(p),
          fainted: !!p && arena.ownHealth(p).fainted,
          name: p?.details.split(',')[0] || 'Not available',
          level: Number(p?.details.match(/, L(\d+)/)?.[1] || 100),
          gender: p?.details.match(/, ([MF])(?:,|$)/)?.[1] || '',
        };
      });
}

function knownMoves(side, index) {
  if (side === 'opponent') return foes()[index - 1]?.moves || [];
  // Doubles: each active Pokémon has its own entry in the request, and no single target to read a cue against.
  if (doublesMode()) {
    const pokemon = ownTeam()[index - 1];
    return knownOwnMoves(pokemon, {...state.request, active: [state.request?.active?.[pokemon?.serverIndex - 1]]});
  }
  return knownOwnMoves(ownTeam()[index - 1], currentRequest()).map(move => ({
    ...move,
    ...arena.moveHint(serverIndex(index), move.id, ownTeam()[index - 1]?.active && tera),
  }));
}

function refreshMoveHints() {
  if (!arena || doublesMode()) return;
  const index = ownTeam().find(p => p.active)?.serverIndex || 0;
  const moves = currentRequest()?.active?.[0]?.moves || [];
  for (const [i, move] of moves.entries()) {
    const button = $(`move-${i + 1}`);
    if (!button) continue;
    const hint = arena.moveHint(index, move.id, tera);
    button.dataset.cue = hint.cue || '';
    button.title = hint.label ? `${hint.label} vs ${hint.target}. Based on known battle information.` : '';
    if (hint.type) {
      button.dataset.type = hint.type;
      button.querySelector('.move-type').textContent = hint.type;
    }
  }
}

// Ladder stats: the ladder's own numbers from Showdown's public data (GXE, Elo, all-time wins and losses), and what
// this browser keeps (the peak Elo it has seen, and the wins and losses since the last reset). Reset clears those
// wins and losses and the last 10 results; it keeps the peak. Opening the view looks the rating up, so the peak is
// known before the first rated battle. There is no Refresh button: closing and opening the view looks it up again.
// Under the numbers comes the row of the last 10 results, oldest on the left, newest on the right, and under that the
// Format button, the last thing in the view (Martin, 2026-11-30). The view opens with the cursor on the Format button.
// The Reset button is the last cell of the row that holds the all-time and since-reset wins and losses.
// The Format button opens the list of formats; B there comes back here with the picked format's stats. Each
// format has its own rating, peak, wins, losses and last 10, and Reset clears only the shown format's.
const ratings = new Map();
function ratingFor(key) {
  if (key !== VGC.key || !state.vgc) return rating;
  if (!ratings.has(state.vgc.id)) ratings.set(state.vgc.id, new PlayerRating(config.username, {format: state.vgc.id}));
  return ratings.get(state.vgc.id);
}
function showStats(load = true) {
  const key = statsFormat === VGC.key && formatKeys().includes(VGC.key) ? VGC.key : RANDOM.key;
  const shown = ratingFor(key),
    format = key === VGC.key ? state.vgc.id : undefined,
    name = key === VGC.key ? formatLabel(VGC.key) : RANDOM.ladderName;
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
    `<p class="info-kicker">${escape(config.username)} · ${escape(name)}${status ? ` · ${escape(status)}` : ''}</p>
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

function showInfo(page) {
  // `extra` holds the pages that follow a revealed Pokémon's own pages: its ability page.
  let title,
    banner = '',
    pages,
    foePage = false,
    extra = [];
  if (page.kind === 'move') {
    const {current, count} = movePP(page);
    // A VGC battle is played with Pokémon Champions' numbers; a random battle with plain Gen 9's.
    const move = moveInformation(page.id, current, doublesMode() ? championsData.moves[page.id] || null : null, {
      ...count,
      champions: doublesMode(),
    });
    title = move.name;
    const categoryEmoji = {Physical: '⚔️', Special: '✨', Status: '🌀'}[move.category] || '';
    banner = `<div class="inspection-banner move-banner">${typeBadges([move.type])}<strong>${categoryEmoji} ${escape(move.category)}</strong></div>`;
    pages = movePages(move);
  } else {
    const slot = teamSlots(page.side)[page.index - 1];
    title = slot.revealed ? `${slot.name} · Lv ${slot.level}` : `Unknown Pokémon · slot ${page.index}`;
    if (!slot.revealed) {
      banner = `<div class="inspection-banner"><strong>${page.side === 'own' ? 'Your team' : 'Opponent'} · slot ${page.index}</strong></div>`;
      pages = [
        {
          key: 'overview',
          label: 'Overview',
          content: '<p class="empty-info">This Pokémon has not been revealed.</p>',
          note: 'Species, abilities, Speed and moves are unknown.',
        },
      ];
    } else {
      const own = page.side === 'own',
        p = own ? ownTeam()[page.index - 1] : slot;
      const species = speciesInformation(slot.name);
      // The sets data is Gen 9 Random Battle's. A doubles battle shows what has been revealed and nothing else.
      const plain = doublesMode();
      const inference = own || plain ? null : inferSets(slot);
      const candidates = plain ? [] : inference?.sets || possibleSets(sets.snapshot, slot.name, slot.level);
      const abilities = [...new Set(candidates.flatMap(set => set.roles.flatMap(role => Object.keys(role.abilities))))];
      const ability = own ? effectName('abilities', p.ability || p.baseAbility) : p.ability;
      const abilityText =
        ability || (own ? 'Unknown' : (abilities.length ? abilities : species.abilities).join(' / ') || 'Unknown');
      const stats = own ? arena.stats(p.serverIndex) : null;
      const speed = arena.speed(page.side, own ? p.serverIndex : page.index);
      const speedLabel = speed.kind === 'estimate' ? 'Speed · estimated' : 'Speed';
      const speedInfo = `<div class="identity-speed"><small>${escape(speedLabel)}</small><strong>${escape(speed.value)}</strong>${speed.kind === 'estimate' ? '<small>before modifiers</small>' : speed.modified != null && speed.modified !== speed.value ? `<small>Current: ${escape(speed.modified)}</small>` : ''}</div>`;
      // Same reading order as the main screen: who it is, what it holds, how fast, what it can do.
      // Own HP reads like "118/324 (36.4%)", also when fainted ("0/324 (0%)"), followed by a status if there is one.
      const exactHp = own ? arena.ownExactHealth(p) : '',
        ownStatus = own ? arena.ownHealth(p).condition.match(/ (\w{3})$/)?.[1] : '';
      const hp = own
        ? `${exactHp}${ownStatus && ownStatus !== 'fnt' ? ` ${ownStatus}` : ''}`
        : `${p.health}${p.status ? ` · ${p.status.toUpperCase()}` : ''}`;
      // The ability page: the known ability, or for an opponent every ability it can still have.
      const abilityNames = ability
        ? [ability]
        : own
          ? ['Unknown']
          : abilities.length
            ? abilities
            : species.abilities.length
              ? species.abilities
              : ['Unknown'];
      extra = [abilityPage(abilityNames.map(abilityInformation), !own && !ability && abilityNames.length > 1)];
      banner = `<div class="inspection-banner"><div class="identity-types">${typeBadges(own ? species.types : p.types)}</div>
        <div class="identity-hp"><small>${own ? 'HP' : 'Last shown HP'}</small><strong>${escape(hp)}</strong></div></div>`;
      const abilityEntry = [!own && !ability ? 'Possible abilities' : 'Ability', abilityText];
      const summary = plain
        ? [
            abilityEntry,
            [
              'Item',
              own
                ? effectName('items', p.item) || 'No item'
                : p.item || (p.previousItem ? `Lost ${p.previousItem}` : 'Not revealed'),
              {item: own || !!p.item},
            ],
          ]
        : own
          ? [
              abilityEntry,
              ['Item', effectName('items', p.item) || 'No item', {item: true}],
              ['Tera', p.teraType || 'Unknown', p.teraType],
            ]
          : [
              abilityEntry,
              ['Item', p.item || (p.previousItem ? `Lost ${p.previousItem}` : 'Not revealed'), {item: !!p.item}],
              inference?.teraType
                ? [
                    'Tera · inferred',
                    inference.teraType,
                    {type: inference.teraType, cue: 'green', hint: 'All remaining set definitions have this Tera type'},
                  ]
                : ['Tera', p.teraType || 'Not revealed', p.teraType],
            ];
      // Opponent pages show the same five stat boxes as the own page, estimated (~) from base stats and level.
      const foeStats = own || plain ? null : arena.foeStats(page.index);
      const statCells = stats
        ? [
            ...stats.entries.map(([name, value]) => [name, value]),
            [
              'Speed',
              speed.kind === 'known' && speed.modified != null && speed.modified !== speed.value
                ? `${speed.value} → ${speed.modified}`
                : speed.value,
            ],
          ]
        : foeStats
          ? [
              ['Attack', `~${foeStats.atk}`],
              ['Defense', `~${foeStats.def}`],
              ['Sp. Atk', `~${foeStats.spa}`],
              ['Sp. Def', `~${foeStats.spd}`],
              ['Speed', speed.kind === 'estimate' ? `~${speed.value}` : speed.value],
            ]
          : null;
      // A VGC battle is played with Pokémon Champions' data, which changes the type of a few moves.
      const moves = knownMoves(page.side, page.index).map(move =>
        doublesMode() && championsData.moves[move.id]?.type ? {...move, type: championsData.moves[move.id].type} : move,
      );
      const count = Math.max(1, Math.ceil(moves.length / 4));
      pages = Array.from({length: count}, (_, i) => ({
        key: `overview:${i}`,
        label: count > 1 ? `Overview ${i + 1}/${count}` : 'Overview',
        content: `<div class="overview-layout">${facts(summary)}<h3>${stats?.label.startsWith('Original') ? 'Original stats · before Transform' : stats ? 'Stats (before modifiers)' : 'Speed estimate · before modifiers'}</h3>
          ${statCells ? `<div class="stats-layout">${facts(statCells)}</div>` : `<div class="stats-layout">${speedInfo}</div>`}
          <h3>${own ? 'Moves' : 'Revealed moves'}</h3>${moveList(moves.slice(i * 4, i * 4 + 4), 4)}</div>`,
        note: moves.some(m => m.copied)
          ? '* Copied move'
          : own
            ? ''
            : plain
              ? 'Only what this battle has revealed is shown.'
              : inference?.identified
                ? `Role inferred: ${inference.role}. Unrevealed moves/items remain candidates.`
                : inference?.status === 'unmatched'
                  ? 'Reveals do not match this snapshot; showing all candidates.'
                  : 'Unrevealed information stays unknown.',
      }));
      // An opponent's page: revealed facts on top, then its moves in two sections, "Always has" and "Could have" (rolePages),
      // all on one page. The dialog is marked as such a page (data-foe-page), which sizes its rows so that every Pokémon's moves fit.
      if (!own && !plain) {
        foePage = true;
        pages = rolePages(
          sets,
          slot.name,
          slot.level,
          statCells
            ? `<div class="stats-layout">${facts(statCells)}</div>`
            : `<div class="stats-layout">${speedInfo}</div>`,
          inference,
          {
            known: {
              ability,
              item: p.item,
              previousItem: p.previousItem,
              teraType: p.teraType,
              inferredTera: inference?.teraType,
            },
            revealed: new Set(moves.filter(m => !m.copied).map(m => moveInformation(m.id).id)),
            certain: certainMoves(sets.snapshot, inference),
          },
        );
      }
    }
  }
  let tab;
  const draw = () => {
    tab = Math.max(0, Math.min(page.tab || 0, pages.length - 1));
    const current = pages[tab];
    const single = pages.length < 2;
    // No tab strip: the footer's page arrows and "Page 1 / 2" already show the pages. Left/right moves between Pokémon like the roster.
    const pagingArrows = page.kind === 'pokemon' ? ['↑', '↓'] : ['←', '→'];
    const nav = `<div class="inspection-footer">${single ? '' : `<div class="inspection-paging"><button id="prev-info-page" aria-label="Previous page">${pagingArrows[0]}</button><span>Page ${tab + 1} / ${pages.length}</span><button id="next-info-page" aria-label="Next page">${pagingArrows[1]}</button></div>`}
      ${page.kind === 'pokemon' ? '<div class="inspection-paging"><button id="prev-info-mon" aria-label="Previous Pokémon">←</button><span>Pokémon</span><button id="next-info-mon" aria-label="Next Pokémon">→</button></div>' : ''}<span><kbd>B</kbd> Close</span></div>`;
    showModal(
      current.title || title,
      `${banner}<div id="info-content">${current.content}</div>${current.note ? `<p class="inspection-note">${escape(current.note)}</p>` : ''}${nav}`,
      page.kind,
    );
    modal.dataset.foePage = String(foePage);
    // An opponent's page names its role in the title. An identified role is drawn in green (Martin, 2026-12-03: identified
    // roles should stand out, not black); the title's text is the same either way.
    if (current.roleLabel)
      $('modal-title').innerHTML =
        `${escape(current.titleLead)}<span class="title-role${current.identified ? ' identified' : ''}">${escape(current.roleLabel)}</span>`;
  };
  // The ability page keeps the title of the first page, role badge included.
  const withExtra = list => [
    ...list,
    ...extra.map(added => ({
      ...added,
      title: list[0].title,
      titleLead: list[0].titleLead,
      roleLabel: list[0].roleLabel,
      identified: list[0].identified,
    })),
  ];
  pages = withExtra(pages);
  draw();
  infoPage = {...page, tab, total: pages.length};
  if (page.kind === 'move' || pages[tab].key === 'ability') fitMoveDescription($('info-content'));
  if ($('prev-info-page')) {
    $('prev-info-page').onclick = () => turnPage(-1);
    $('next-info-page').onclick = () => turnPage(1);
  }
  if ($('prev-info-mon')) {
    $('prev-info-mon').onclick = () => navigateInfo('left');
    $('next-info-mon').onclick = () => navigateInfo('right');
  }
  if ($('retry-sets')) {
    $('retry-sets').onclick = () => {
      const loading = sets.load();
      showInfo(infoPage);
      void loading.then(refreshInformation);
    };
    $('retry-sets').focus({preventScroll: true});
  }
}

// The PP a move page shows, as PP remaining over full PP. `page.owner` is the Pokémon the page was opened from:
// {side: 'own' or 'opponent', index}. It returns what moveInformation() takes: `current` and `count`.
//   your Pokémon on the field, in a live battle   the server's own numbers, the same as on its move button
//   your other Pokémon, and every replay          full PP less the PP the battle has shown spent; in a live battle the
//                                                 count the server sent when that Pokémon last chose a move is used
//                                                 when it is lower
//   their Pokémon                                 full PP less the PP the battle has shown spent (Martin, 2026-12-03)
// A move that has not been used reads full over full, like 24/24. A page opened without an owner reads as before
// v1.52.0: the server's numbers when your Pokémon on the field has the move.
function movePP(page) {
  const owner = page.owner;
  const onField = () =>
    doublesMode()
      ? doublesView.moveEntry(page.id)
      : currentRequest()?.active?.[0]?.moves?.find(move => move.id === page.id);
  if (!owner) return {current: onField(), count: {}};
  if (owner.side === 'opponent') {
    const known = foes()
      .find(slot => slot.index === owner.index)
      ?.moves?.find(move => move.id === page.id);
    return {current: null, count: {used: known?.used || 0, copied: !!known?.copied}};
  }
  const pokemon = ownTeam()[owner.index - 1];
  if (!pokemon) return {current: onField(), count: {}};
  const finished = !fixture && !!arena?.finished;
  // Doubles: each of your Pokémon on the field has its own entry in the request.
  const sent =
    finished || !pokemon.active
      ? null
      : doublesMode()
        ? state.request?.active?.[pokemon.serverIndex - 1]?.moves?.find(move => move.id === page.id)
        : onField();
  if (Number.isFinite(sent?.pp)) return {current: sent, count: {}};
  const last = lastMovesByPokemon.get(pokemon.ident)?.find(move => move.id === page.id);
  return {
    current: Number.isFinite(last?.maxpp) ? {maxpp: last.maxpp} : null,
    count: {used: fixture ? 0 : arena?.ownPPUsed(pokemon.ident, page.id) || 0, left: finished ? undefined : last?.pp},
  };
}

// A move page fits its description to the space it has, so a new screen size fits it again.
window.addEventListener('resize', () => {
  if (modal.open && infoPage) fitMoveDescription($('info-content'));
});
// Pages do not wrap: Down on the last page and Up on the first do nothing.
const turnPage = step => {
  const tab = infoPage.tab + step;
  if (tab >= 0 && tab < infoPage.total) showInfo({...infoPage, tab});
};
// Pokémon pages: left/right is the next Pokémon on the same team, up/down the next page.
// Move pages: left/right is the next move of the same Pokémon.
// Both wrap around at the ends and never leave the team or the Pokémon the page was opened on.
function navigateInfo(direction) {
  const step = direction === 'left' || direction === 'up' ? -1 : 1;
  const wrap = (list, current) => {
    const at = list.indexOf(current);
    return at < 0 ? list[step > 0 ? 0 : list.length - 1] : list[(at + step + list.length) % list.length];
  };
  if (infoPage.kind === 'move') {
    const moves = infoPage.moves || [];
    if ((direction === 'left' || direction === 'right') && moves.length > 1)
      showInfo({...infoPage, id: wrap(moves, infoPage.id), tab: 0});
    return;
  }
  if (direction === 'up' || direction === 'down') {
    turnPage(step);
    return;
  }
  // Only revealed Pokémon: the opponent's unknown slots are skipped, so the page after their last known Pokémon is their first.
  // The pages follow the team row's left-to-right order on both sides.
  const slots = rosterOrder(teamSlots(infoPage.side));
  const revealed = slots.flatMap(slot => (slot.revealed ? [slot.index] : []));
  const index = revealed.length ? wrap(revealed, infoPage.index) : infoPage.index;
  if (index !== infoPage.index) showInfo({...infoPage, index, tab: 0});
}
function refreshInformation() {
  if (modal.open && infoPage) showInfo(infoPage);
}

// The own moves the move row shows right now, including the locked ones kept while waiting, while choosing a
// replacement, and after the battle. R3 reads the focused move from here.
let shownMoves = [];
function info(index) {
  if (doublesMode()) {
    doublesView.info();
    return;
  }
  if (Number.isInteger(index)) {
    showInfo({kind: 'pokemon', side: 'own', index});
    return;
  }
  const focusedId = document.activeElement?.id || '';
  const slot = focusedId.match(/^(switch|opponent)-(\d+)$/);
  if (slot) {
    showInfo({kind: 'pokemon', side: slot[1] === 'switch' ? 'own' : 'opponent', index: Number(slot[2])});
    return;
  }
  const moveIndex = Number(focusedId.match(/^move-(\d+)$/)?.[1]);
  const move = shownMoves.find(shown => shown.index === moveIndex);
  // `moves` lists the ids of the same Pokémon's moves, for left/right on the move page.
  // `owner` is the Pokémon the move belongs to, for the PP on the move page: here the one of yours on the field.
  if (move) {
    showInfo({
      kind: 'move',
      id: move.id,
      moves: shownMoves.map(shown => shown.id),
      owner: {
        side: 'own',
        index: ownTeam().findIndex(pokemon => (arena ? arena.ownActive(pokemon) : pokemon.active)) + 1,
      },
    });
    return;
  }
  // A grayed preview move belongs to the previewed opponent, or to the previewed bench Pokémon.
  const previewMoveIndex = Number(focusedId.match(/^preview-move-(\d+)$/)?.[1]);
  const foe = foeMoveIndex ? foeMoveSlots(arena?.opponents()[foeMoveIndex - 1], foeMoveOffset) : null;
  const foeMove = foe?.moves[previewMoveIndex - 1];
  if (foeMove?.id) {
    showInfo({
      kind: 'move',
      id: foeMove.id,
      moves: foe.all.map(known => known.id),
      owner: {side: 'opponent', index: foeMoveIndex},
    });
    return;
  }
  const previewMoves = previewIndex && !foeMoveIndex ? knownMoves('own', previewIndex) : [];
  const previewMove = previewMoves[previewMoveIndex - 1];
  if (previewMove)
    showInfo({
      kind: 'move',
      id: previewMove.id,
      moves: previewMoves.map(known => known.id),
      owner: {side: 'own', index: previewIndex},
    });
}
document.addEventListener('focusin', event => {
  if (doublesMode()) return; // doubles-view.js has its own
  const id = event.target.id || '';
  const index = Number(id.match(/^move-(\d+)$/)?.[1]);
  const move = currentRequest()?.active?.[0]?.moves?.[index - 1];
  if (move) selectedMoveId = move.id;
  // The cursor on a bench Pokémon previews it; anywhere in the move row or header returns to the active one.
  const own = id.match(/^switch-(\d+)$/);
  if (own) setPreview(Number(own[1]));
  else if (move || (event.target.closest('.moves') && !event.target.classList.contains('move-preview')))
    setPreview(null);
  // The cursor on an opponent roster button swaps that Pokémon into the side panels and the move row.
  const foe = id.match(/^opponent-(\d+)$/);
  setFoePreview(foe ? Number(foe[1]) : null);
  // Their slid move row returns to its first four moves once the cursor is anywhere else on the battle screen.
  if (foeMoveOffset && !event.target.classList.contains('move-preview') && !event.target.closest('dialog')) {
    foeMoveOffset = 0;
    renderMovePreview();
  }
  if (foe || move || (event.target.closest('.moves') && !event.target.classList.contains('move-preview')) || own)
    setFoeMovePreview(foe ? Number(foe[1]) : null);
});
// The locked move row belongs to the Pokémon that is active now. The last request with moves can belong to the one
// that just left the field: you switch, the opponent uses U-turn, and the server's wait request carries no move list.
// Then the row shows the new Pokémon's own last move list, or its move ids with PP unknown if it has none yet.
function lockedMoves(request) {
  const active = request?.side?.pokemon?.find(p => p.active);
  const lastActive = lastMovesRequest.side?.pokemon?.find(p => p.active);
  const moves =
    !active || active.ident === lastActive?.ident
      ? lastMovesRequest.active[0].moves
      : lastMovesByPokemon.get(active.ident) ||
        (active.moves || []).map(id => ({id, move: window.BattleMovedex[id]?.name || id}));
  return availableChoices({active: [{moves}]}).moves;
}
function focusFirstMove() {
  if (doublesMode()) {
    doublesView.focusHome();
    return;
  }
  setPreview(null);
  setFoeMovePreview(null);
  (
    document.querySelector('#choices .moves > button[id^="move-"]:not([hidden])') ||
    document.querySelector('#choices .moves > button:not([hidden])')
  )?.focus({preventScroll: true});
}
// Which opponent the move row describes. null = the own side (active or previewed own Pokémon).
let foeMoveIndex = null;
function setFoeMovePreview(index) {
  if (index === foeMoveIndex) return;
  foeMoveIndex = index;
  foeMoveOffset = 0;
  renderMovePreview();
}
// The opponent's move row: revealed moves first, then the unseen moves every remaining set has, then every other move
// the remaining sets allow, before and after the role is identified (Martin, 2026-11-30). The row has four buttons.
// When their Pokémon has more moves than that, the row shows four of them in a row and slides one move at a time
// (slideFoeMoves): `offset` is how many moves are hidden to the left, `before` and `after` count the hidden moves on
// each side. ✅ marks a move we know they have (seen, or in every remaining set); ❓ marks a possible one (`candidate`).
function foeMoveSlots(slot, offset = 0) {
  const revealed = slot?.moves || [];
  const inference = slot?.revealed && sets.snapshot ? inferSets(slot) : null;
  const revealedIds = new Set(revealed.map(m => moveInformation(m.id).id));
  const certain = certainMoves(sets.snapshot, inference);
  const pool = [
    ...new Map(
      (inference?.sets || [])
        .flatMap(set => set.roles.flatMap(role => Object.keys(role.moves)))
        .map(name => moveInformation(name))
        .filter(move => !revealedIds.has(move.id))
        .map(move => [move.id, move]),
    ).values(),
  ];
  // A Pokémon has four moves: once four are known, no possible move is listed any more (knowsFourMoves).
  const full = knowsFourMoves(revealed, certain);
  const candidates = pool
    .map(move => ({id: move.id, name: move.name, type: move.type, candidate: !certain.has(move.id)}))
    .filter(move => !full || !move.candidate)
    .sort((first, second) => Number(first.candidate) - Number(second.candidate));
  // `all` is every revealed move and every candidate; `moves` is the four the row shows now.
  const all = [...revealed, ...candidates],
    before = Math.max(0, Math.min(offset, all.length - 4));
  return {
    moves: all.slice(before, before + 4),
    all,
    before,
    after: Math.max(0, all.length - before - 4),
    teraType: slot?.teraType || inference?.teraType || '',
  };
}
// How many of their moves are hidden to the left of the move row. It returns to 0 when the cursor leaves the row.
let foeMoveOffset = 0;
// Left and right at the ends of their move row (Martin, 2026-11-30: "pressing d pad to right on +3 move button brings
// the others up"). Right on the fourth button slides the row one move while moves are hidden to the right, and the
// cursor stays on the fourth button, which now holds the next move. Left on the first button slides back the same way.
// At their last move, right does nothing, and at their first move, left does nothing: the cursor stops there until it
// goes back the other way (Martin, 2026-11-30: "just stop and dont go any further til they go back to left").
// Returns false when the row has nothing to slide, so the cursor moves as usual.
function slideFoeMoves(direction) {
  if (doublesMode() || !foeMoveIndex || (direction !== 'left' && direction !== 'right')) return false;
  const at = Number(document.activeElement?.id?.match(/^preview-move-(\d+)$/)?.[1]);
  if (at !== (direction === 'right' ? 4 : 1)) return false;
  const foe = foeMoveSlots(arena?.opponents()[foeMoveIndex - 1], foeMoveOffset);
  if (foe.all.length <= 4) return false;
  if (!(direction === 'right' ? foe.after : foe.before)) return true;
  foeMoveOffset = foe.before + (direction === 'right' ? 1 : -1);
  renderMovePreview();
  $(`preview-move-${at}`)?.focus({preventScroll: true});
  return true;
}
function setFoePreview(index) {
  const slot = index ? arena?.opponents()[index - 1] : null;
  const next = slot?.revealed && !slot.active ? index : null;
  if (next === foePreviewIndex) return;
  foePreviewIndex = next;
  renderMatchup();
}

// Preview: which own Pokémon the move row and side panels describe. null = the active one.
function setPreview(index) {
  const next = index && !ownTeam()[index - 1]?.active ? index : null;
  if (next === previewIndex) return;
  previewIndex = next;
  renderMovePreview();
  renderMatchup();
}
// Bench preview: the focused Pokémon's four known moves, with effectiveness cues. The cursor can
// land on them, but pressing one does nothing; only the active Pokémon's moves can be chosen.
// Tera button: the type name plus Showdown's Tera gem for that type, kept in the repository under public/tera. Selected and used states are drawn, not written:
// selected deepens the tint, and used (data-used) turns the button gray with the type struck through.
function teraMarkup(type) {
  const gem =
    type && type !== 'Unknown'
      ? `<img class="tera-gem" src="./tera/Tera${encodeURIComponent(type)}.png" alt="" width="20" height="20">`
      : '';
  return `<span class="tera-type">${escape(type)}</span>${gem}`;
}

// What their move row shows, as one string: the moves with their marks, how many are hidden on each side, and the Tera
// type. The row is drawn again only when this string changes (refreshFoeMoveRow).
const foeRowStamp = foe =>
  JSON.stringify([foe.moves.map(move => [move.id, !!move.candidate]), foe.before, foe.after, foe.teraType]);
let foeRowShown = '';
// Their move row follows the battle while the cursor stays on their Pokémon (v1.52.1). The field learns of a move
// when its animation plays, which is seconds after the turn's lines arrived and the screen was drawn for them. Before
// this, the row kept what it showed until the cursor moved: their Ninetales used Encore, the side panel listed Encore
// with ✅, and the move buttons still showed Encore with ❓ and "+2▶". Now the row is drawn again as soon as it would
// read differently, and never otherwise. A cursor on one of the four buttons stays on that button.
function refreshFoeMoveRow() {
  if (doublesMode() || !foeMoveIndex || !document.querySelector('#choices .moves')) return;
  if (foeRowStamp(foeMoveSlots(arena?.opponents()[foeMoveIndex - 1], foeMoveOffset)) === foeRowShown) return;
  const focused = /^preview-move-\d$/.test(document.activeElement?.id || '') ? document.activeElement.id : '';
  renderMovePreview();
  if (focused) $(focused)?.focus({preventScroll: true});
}
function renderMovePreview() {
  const row = document.querySelector('#choices .moves');
  if (!row) return;
  foeRowShown = '';
  for (const el of row.querySelectorAll('.move-preview')) el.remove();
  // The roster button of the Pokémon whose moves the row shows: theirs under the cursor, your benched one under the
  // cursor, or your active one. The d-pad reads it to go from the move row back down to that button (controller.mjs).
  row.dataset.owner = foeMoveIndex
    ? `opponent-${foeMoveIndex}`
    : `switch-${previewIndex || ownTeam().findIndex(p => p.active) + 1 || 1}`;
  row.dataset.preview = String(!!previewIndex);
  row.dataset.bench = String(!!previewIndex && !foeMoveIndex);
  // The Tera button follows the previewed Pokémon too, and returns to the active one's type.
  const previewed = previewIndex ? ownTeam()[previewIndex - 1] : null;
  // Once anyone on the team has Terastallized, the previewed Pokémon's Tera button is grayed out too.
  const teraUsed = teraSpent();
  if (foeMoveIndex) {
    const slot = arena?.opponents()[foeMoveIndex - 1];
    const foe = foeMoveSlots(slot, foeMoveOffset);
    foeMoveOffset = foe.before;
    foeRowShown = foeRowStamp(foe);
    row.dataset.preview = 'true';
    $('tera').innerHTML = teraMarkup(foe.teraType || 'Unknown');
    $('tera').dataset.type = foe.teraType || 'Unknown';
    $('tera').disabled = true;
    $('tera').dataset.used = 'false';
    row.insertAdjacentHTML(
      'afterbegin',
      Array.from({length: 4}, (_, i) =>
        previewMoveButton(
          foe.moves[i],
          i,
          foe.moves[i]?.candidate ? 'Not selectable: possible move, not certain' : "Not selectable: opponent's move",
          foe.moves[i]?.candidate ? 'data-candidate="true"' : foe.moves[i] ? 'data-seen="true"' : '',
          '',
          {before: i === 0 ? foe.before : 0, after: i === 3 ? foe.after : 0},
        ),
      ).join(''),
    );
    return;
  }
  if (previewed) {
    const type = previewed.terastallized || previewed.teraType || 'Unknown';
    $('tera').innerHTML = teraMarkup(type);
    $('tera').dataset.type = type;
    $('tera').disabled = teraLabel ? teraLabel.disabled || teraUsed : teraUsed;
    $('tera').dataset.used = String(teraUsed);
  } else if (teraLabel) {
    $('tera').innerHTML = teraLabel.html;
    $('tera').dataset.type = teraLabel.type;
    $('tera').disabled = teraLabel.disabled;
    $('tera').dataset.used = teraLabel.used;
  }
  if (!previewIndex) return;
  const moves = knownMoves('own', previewIndex);
  row.insertAdjacentHTML(
    'afterbegin',
    Array.from({length: 4}, (_, i) => {
      const move = moves[i];
      const pp = move?.current ? `${escape(move.current.pp ?? '—')} / ${escape(move.current.maxpp ?? '—')} PP` : '';
      return previewMoveButton(
        move,
        i,
        'Not selectable: this Pokémon is on the bench',
        move ? `data-cue="${escape(move.cue || '')}" title="${escape(move.label || '')}"` : '',
        pp,
      );
    }).join(''),
  );
}
// The parts both kinds of battle build their side panels from. They only turn values into markup.
const box = (label, value, estimate = false, cue = '') =>
  `<div class="stat-box" data-stat="${cue}"><small>${escape(label)}</small><strong>${value == null ? '—' : `${estimate ? '~' : ''}${escape(value)}`}</strong></div>`;
const cols = (first, second) =>
  `<div class="matchup-cols" aria-hidden="true"><span>${first}</span><span>${second}</span></div>`;
// Both names sit above the columns: the attacker over ⚔️, the defender over 🛡️.
const names = (first, second) =>
  `<h4 class="matchup-names"><span>${nameTag(first, 'form-tag panel-form-tag')}</span><span>${nameTag(second, 'form-tag panel-form-tag')}</span></h4>`;
// Their label starts with a mark that shows at a glance whether the role is known: ❓ until it is, ✅ once it is.
const role = (present, inference, marked = false) =>
  `<p class="matchup-role${present && marked && inference?.identified ? ' identified' : ''}">${!present ? '' : `${marked ? `${inference?.identified ? '✅' : '❓'} ` : ''}${inference?.identified ? escape(inference.role) : 'Role Unknown'}`}</p>`;
// Your moves against their Pokémon; every move their remaining sets allow against your Pokémon.
// A damaging move is a row of three parts: the multiplier (green or red), the move's type as Showdown's type label
// from public/types, drawn one and a half times its size, then the marks: ✅ for a type they are known to have a move of (seen, or in every remaining set), ❓
// for a type of a move they may have. Moves with the same multiplier and type share one row. A "?" after
// the multiplier means their ability is not revealed and the abilities they can still have disagree.
// A status move keeps its name, which starts where the type labels start. The status moves' icon 🌀 stands where the
// multiplier would be. When the target is immune to the move, or the move fails against it, "0x" stands there instead,
// colored like the 0x of a type row.
// A status row carries the mark of its move after the name, by the same rule as a damaging move's type (Martin,
// 2026-11-30); a name too wide for the row with its mark steps its own font down (fitMoveGroups).
const TYPE_LABELS = new Set([
  'Normal',
  'Fire',
  'Water',
  'Electric',
  'Grass',
  'Ice',
  'Fighting',
  'Poison',
  'Ground',
  'Flying',
  'Psychic',
  'Bug',
  'Rock',
  'Ghost',
  'Dragon',
  'Dark',
  'Steel',
  'Fairy',
  'Stellar',
]);
const typeLabel = type =>
  TYPE_LABELS.has(type)
    ? `<img class="type-label" src="./types/${encodeURIComponent(type)}.png" alt="${escape(type)}" width="32" height="14">`
    : `<span class="type-label type-label-text">${escape(type)}</span>`;
const groups = (entries, ally = false) =>
  `<div class="matchup-moves">${panelRows(entries)
    .map(row =>
      row.kind === 'type'
        ? `<p class="move-line type-row"${ally ? ' data-ally="true"' : ''} data-factor="${row.label}" data-uncertain="${row.uncertain}" data-type="${escape(row.type)}"><b class="factor">${row.label}${row.uncertain ? '?' : ''}</b>${typeLabel(row.type)}<span class="row-cues">${row.cues.join('')}</span></p>`
        : `<p class="move-line status-row"${ally ? ' data-ally="true"' : ''} data-blocked="${row.blocked}"${row.blocked ? ' data-factor="0x"' : ''} data-move="${escape(row.id)}"><b class="factor">${row.blocked ? '0x' : '<span class="status-icon" aria-hidden="true">🌀</span>'}</b><span class="status-name">${escape(row.name)}</span>${row.cue ? `<span class="row-cues">${row.cue}</span>` : ''}</p>`,
    )
    .join('')}</div>`;
// The Tera row, for the panel's attacker. It sits under the item row and above the move rows (v1.50.1), so it is at the same
// height in both panels however many move rows each has. open: nobody on that side has Terastallized, so the gem shows in
// color. used: this Pokémon has, so the row is a box tinted in its type with the type's name in bold after the gem, on
// both sides. spent: another Pokémon on that side has, so the gem is gray. Only the used state prints the type's name
// (Martin, 2026-11-30); in the other states the name is the gem's title.
// The row carries no ✅ (Martin, 2026-11-30): one gem already says the Tera type is known, several gems say it is not.
const teraRow = (present, type, used, spent) =>
  `<div class="matchup-tera" data-state="${!present ? 'none' : used ? 'used' : spent ? 'spent' : 'open'}" data-type="${escape(type || 'Unknown')}"${present ? ` role="img" aria-label="Tera type: ${escape(type || 'Unknown')}"` : ''}>${
    !present
      ? ''
      : `<img class="tera-gem" src="./tera/Tera${encodeURIComponent(type || 'Stellar')}.png" alt="" title="${escape(type || 'Unknown')}" width="22" height="22">${used ? `<span class="tera-type">${escape(type || 'Unknown')}</span>` : ''}`
  }</div>`;
// The item row, between the stats and the Tera row, for the panel's attacker (Martin, 2026-11-30: both rows above the move rows,
// so they are at the same height on both sides; your side has four moves at most and theirs can list more). It shows icons only,
// never an item's name (Martin, 2026-11-30: "dont print names of items, just the item icon"); the name is the icon's title.
// It carries no ✅ and no ❓: one icon alone says the item is known, several icons say it is not.
//   held      the item's icon: yours, or theirs once it is known, because the battle showed it or because their remaining
//             sets allow only one
//   lost      🚫 and the lost item's icon in gray: the Pokémon holds nothing now (Knock Off, a berry it ate)
//   possible  the icon of every item their remaining sets allow, side by side, until the item is known
//   none      an empty row of the same height
const itemRow = ({held = '', lost = '', possible = []} = {}) =>
  held
    ? `<div class="matchup-item" data-state="held" role="img" aria-label="Item: ${escape(effectName('items', held) || held)}">${itemIcon(held, 'item-icon panel-item')}</div>`
    : lost
      ? `<div class="matchup-item" data-state="lost" role="img" aria-label="Lost ${escape(effectName('items', lost) || lost)}"><span class="item-lost" aria-hidden="true">🚫</span>${itemIcon(lost, 'item-icon panel-item')}</div>`
      : possible.length
        ? `<div class="matchup-item" data-state="possible" role="img" aria-label="Possible items: ${escape(possible.join(', '))}"><span class="item-icons">${possible.map(name => itemIcon(name, 'item-icon panel-item')).join('')}</span></div>`
        : '<div class="matchup-item" data-state="none"></div>';
// The item row never grows or spills. Many possible items are drawn smaller together until they fit the row (seven for Klawf).
function fitItemRow(panel) {
  const row = panel?.querySelector('.matchup-item'),
    icons = row?.querySelector('.item-icons');
  if (!icons) return;
  icons.style.zoom = '';
  const css = getComputedStyle(row),
    room = row.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight),
    wide = icons.getBoundingClientRect().width;
  if (wide > room && room > 0) icons.style.zoom = String(Math.floor((room / wide) * 100) / 100);
}
// A panel is redrawn only when its content changes: the rosters re-render several times a second during animations,
// and fitting the move list measures the layout.
function drawPanels(panels) {
  for (const [side, panel] of [
    ['own', $('matchup-own')],
    ['foe', $('matchup-foe')],
  ]) {
    if (!panel || (shownPanels[side] === panels[side] && panel.firstChild)) continue;
    shownPanels[side] = panels[side];
    panel.innerHTML = panels[side];
    fitItemRow(panel);
    fitMoveGroups(panel.querySelector('.matchup-moves'));
  }
}
// Side panels: left is the shown own Pokémon attacking their active one, right is
// their active one attacking it. ⚔️ marks the attacking column, 🛡️ the defending one.
// The panels stay in place even with no opponent on the field, so the battlefield never resizes.
function renderMatchup() {
  const left = $('matchup-own'),
    right = $('matchup-foe');
  if (!left || !right || !arena) return;
  // A doubles battle fills the panels only while a target is being picked (renderDoublesMatchup).
  if (doublesMode()) {
    renderDoublesMatchup();
    return;
  }
  const team = ownTeam();
  // After the battle the left panel follows the replay: your Pokémon on the field at the point the screen shows.
  const index = previewIndex || team.findIndex(p => arena.ownActive(p)) + 1;
  const pokemon = team[index - 1];
  const data = pokemon ? arena.matchup(pokemon.serverIndex, sets.snapshot, foePreviewIndex) : null;
  const own = data?.own || arena.ownStats?.(pokemon?.serverIndex) || {};
  const foe = data?.foe || {};
  // Every column shows the higher of its pair green and the lower red; a tie turns both yellow. Unknowns get no cue.
  const higher = (a, b) =>
    a == null || b == null ? ['', ''] : a === b ? ['tie', 'tie'] : a > b ? ['high', 'low'] : ['low', 'high'];
  const lower = higher;
  const [ownAtk, ownSpa] = higher(own.atk, own.spa),
    [foeDef, foeSpd] = lower(foe.def, foe.spd);
  const [foeAtk, foeSpa] = higher(foe.atk, foe.spa),
    [ownDef, ownSpd] = lower(own.def, own.spd);
  const badge = side =>
    !data || data.first === 'tie'
      ? '<div class="speed-badge" data-first="true"><span aria-hidden="true">🐇</span>1</div>'
      : (data.first === 'own') === (side === 'own')
        ? '<div class="speed-badge" data-first="true"><span aria-hidden="true">🐇</span>1</div>'
        : '<div class="speed-badge" data-first="false"><span aria-hidden="true">🐢</span>2</div>';
  const name = pokemon ? pokemon.details.split(',')[0] : '—',
    foeName = data?.foeName || '—';
  // The Pokémon each panel's attacker is: yours on the left, theirs on the right.
  const foeSlot = data
    ? foePreviewIndex
      ? arena.opponents()[foePreviewIndex - 1]
      : arena.opponents().find(slot => slot.active)
    : null;
  const foeInference = foeSlot?.revealed && sets.snapshot ? inferSets(foeSlot) : null;
  // The set label: the role once the remaining sets agree on one. Your own set is narrowed from your four moves, ability and Tera type.
  const ownInference =
    pokemon && sets.snapshot
      ? narrowSets(sets.snapshot, name, Number(pokemon.details.match(/, L(\d+)/)?.[1] || 100), {
          moves: (pokemon.moves || []).map(id => ({id})),
          baseAbility: pokemon.baseAbility || '',
          teraType: pokemon.teraType || '',
        })
      : null;
  // The type chart alone, for the moments the full calculation has no Pokémon to read (see panelEntries in renderer.js).
  const FACTORS = {'4x': 4, '2x': 2, '1x': 1, '.5x': 0.5, '.25x': 0.25, Immune: 0};
  const chartEntries = (moves, types) =>
    !types?.length
      ? []
      : moves.flatMap(move => {
          const group = moveGroup(move.id, types),
            known = moveInformation(move.id);
          return !group
            ? []
            : [
                {
                  ...move,
                  type: known.type,
                  category: group === 'Status' ? 'Status' : known.category,
                  factor: FACTORS[group] ?? 1,
                  blocked: false,
                  uncertain: false,
                },
              ];
        });
  // During a replay the row shows the Tera as it stood at that point (ownTeraNow in renderer.js).
  const ownTeraNow = arena.ownTeraNow(pokemon, teraSpent());
  const ownTera = teraRow(
    !!pokemon,
    pokemon?.terastallized || pokemon?.teraType || '',
    ownTeraNow.used,
    ownTeraNow.spent,
  );
  // Their Tera row. Once the type is known (it has Terastallized, or the battle has shown it), the row is drawn like
  // yours. Until then it holds the gems of every type the Pokémon's remaining sets allow, side by side with no words:
  // in color while their side can still Terastallize, gray once another of their Pokémon has.
  const foeSpent = arena.opponents().some(slot => slot.terastallized);
  const possibleTera =
    foeSlot && !foeSlot.teraType
      ? [
          ...new Set(
            (foeInference?.sets || []).flatMap(set => set.roles.flatMap(role => Object.keys(role.teraTypes || {}))),
          ),
        ]
      : [];
  const knownTera = foeSlot?.teraType || (possibleTera.length === 1 ? possibleTera[0] : '');
  const foeTera =
    !foeSlot || knownTera
      ? teraRow(!!foeSlot, knownTera, !!foeSlot?.terastallized, foeSpent)
      : `<div class="matchup-tera" data-state="${foeSpent ? 'spent' : 'open'}" data-possible="true" role="img" aria-label="${possibleTera.length ? `Possible Tera types: ${escape(possibleTera.join(', '))}` : 'Tera type not known'}">${possibleTera
          .map(
            type =>
              `<img class="tera-gem" src="./tera/Tera${encodeURIComponent(type)}.png" alt="" title="${escape(type)}" width="22" height="22">`,
          )
          .join('')}</div>`;
  const ownMoves = pokemon ? knownMoves('own', index).map(move => ({id: move.id, name: move.name})) : [];
  const seen = new Set((foeSlot?.moves || []).map(move => move.id));
  // ✅ marks the type of a move we know they have: seen, or in every remaining set. ❓ marks the type of every other
  // possible move, before and after the role is identified.
  const certainFoeMoves = certainMoves(sets.snapshot, foeInference);
  // A Pokémon has four moves: once four are known, no possible move is listed any more (knowsFourMoves).
  const foeMovesFull = knowsFourMoves(foeSlot?.moves, certainFoeMoves);
  const candidates = foeInference
    ? foeInference.sets
        .flatMap(set => set.roles.flatMap(role => Object.keys(role.moves)))
        .map(move => moveInformation(move))
        .filter(move => !foeMovesFull || certainFoeMoves.has(move.id))
    : [];
  const foeMoves = foeSlot
    ? [
        ...(foeSlot.moves || []).map(move => ({id: move.id, name: move.name, cue: '✅'})),
        ...[
          ...new Map(
            candidates
              .filter(move => !seen.has(move.id))
              .map(move => [move.id, {id: move.id, name: move.name, cue: certainFoeMoves.has(move.id) ? '✅' : '❓'}]),
          ).values(),
        ],
      ]
    : [];
  // While their ability is not revealed, every ability their remaining sets allow is tried; with no sets data, every ability of the species.
  // A known ability is passed too: during a replay the roster knows it from the end of the battle before the field does.
  const foeAbilities = !foeSlot
    ? []
    : foeSlot.ability
      ? [foeSlot.ability]
      : (found => (found.length ? found : speciesInformation(foeSlot.name).abilities))([
          ...new Set(
            (foeInference?.sets || []).flatMap(set => set.roles.flatMap(role => Object.keys(role.abilities || {}))),
          ),
        ]);
  const foeAt = foeSlot?.index || null;
  const ownEntries =
    !pokemon || !foeSlot
      ? []
      : arena.panelEntries('own', pokemon.serverIndex, foeAt, ownMoves, foeAbilities) ||
        chartEntries(ownMoves, foeSlot.types);
  const foeEntries =
    !pokemon || !foeSlot
      ? []
      : arena.panelEntries('foe', pokemon.serverIndex, foeAt, foeMoves, foeAbilities) ||
        chartEntries(foeMoves, arena.ownTypes(pokemon));
  // The item rows. Yours: what the request says you hold, or the item the battle saw you lose. Theirs: the item once the
  // battle has shown it; the item it lost; otherwise every item its remaining sets allow. When they allow only one, the
  // item is known, so the row shows that icon alone. No ✅ and no ❓: one icon says the item is known, several say it is
  // not (Martin, 2026-11-30).
  const ownItemNow = pokemon ? arena.ownItemNow(pokemon) : null;
  const ownItem = !pokemon
    ? itemRow()
    : ownItemNow.item
      ? itemRow({held: ownItemNow.item})
      : itemRow({lost: ownItemNow.previous});
  const foeItem = !foeSlot
    ? itemRow()
    : foeSlot.item
      ? itemRow({held: foeSlot.item})
      : foeSlot.previousItem
        ? itemRow({lost: foeSlot.previousItem})
        : (possible => (possible.length === 1 ? itemRow({held: possible[0]}) : itemRow({possible})))([
            ...new Set(
              (foeInference?.sets || []).flatMap(set => set.roles.flatMap(role => Object.keys(role.items || {}))),
            ),
          ]);
  const panels = {
    own: `${role(!!pokemon, ownInference)}${names(name, foeName)}${cols('⚔️', '🛡️')}
    <div class="stat-pair">${box('Atk', own.atk, false, ownAtk)}${box('Def', foe.def, true, foeDef)}</div>
    <div class="stat-pair">${box('SpA', own.spa, false, ownSpa)}${box('SpD', foe.spd, true, foeSpd)}</div>
    <div class="stat-pair">${box('Spe', own.spe)}${data ? badge('own') : box('Spe', null)}</div>${ownItem}${ownTera}${groups(ownEntries)}`,
    // The attacker is always the left column: their name, ⚔️ and attack stats; yours defend on the right.
    foe: `${role(!!foeSlot, foeInference, true)}${names(foeName, name)}${cols('⚔️', '🛡️')}
    <div class="stat-pair">${box('Atk', foe.atk, true, foeAtk)}${box('Def', own.def, false, ownDef)}</div>
    <div class="stat-pair">${box('SpA', foe.spa, true, foeSpa)}${box('SpD', own.spd, false, ownSpd)}</div>
    <div class="stat-pair">${box('Spe', foe.spe, true)}${data ? badge('foe') : box('Spe', null)}</div>${foeItem}${foeTera}${groups(foeEntries)}`,
  };
  drawPanels(panels);
}
// Side panels in a doubles (VGC) battle. They show both panels at the size a random battle gives them, with dashes,
// until a target is being picked. Then the cursor's target button decides what they compare (Martin, 2026-11-30):
//   one of their Pokémon   left: your Pokémon's picked move into it; right: the moves it has used so far into your Pokémon
//   your partner           left: the picked move into your partner; right: dashes
//   a button for several   left: one row per Pokémon the move hits, the multiplier and then the name; right: dashes
// Their stats and Speed stay dashes: VGC has no sets data to estimate them from. Your own stats are exact.
// A row that hits your own partner has its colors turned round: 2x into your partner is red, 0x is green.
function renderDoublesMatchup() {
  const aim = doublesView.matchup();
  const empty = () => `${role(false)}${names('—', '—')}${cols('⚔️', '🛡️')}
    <div class="stat-pair">${box('Atk', null)}${box('Def', null)}</div>
    <div class="stat-pair">${box('SpA', null)}${box('SpD', null)}</div>
    <div class="stat-pair">${box('Spe', null)}${box('Spe', null)}</div>${groups([])}${teraRow(false)}`;
  if (!aim) {
    drawPanels({own: empty(), foe: empty()});
    return;
  }
  const user = aim.user,
    userName = user.details.split(',')[0],
    own = arena.ownStats(user.serverIndex) || {};
  const typeOf = id => championsData.moves[id]?.type || '';
  const picked = [{id: aim.move.id, name: moveInformation(aim.move.id).name}];
  const nameOf = pokemon => pokemon.details.split(',')[0];
  // While their ability is not revealed, every ability of the species is tried, as a random battle does without sets data.
  const abilitiesOf = client =>
    client.ability || client.baseAbility ? [] : speciesInformation(client.getSpeciesForme()).abilities;
  const stats = (attack, defense) => `<div class="stat-pair">${box('Atk', attack.atk)}${box('Def', defense.def)}</div>
    <div class="stat-pair">${box('SpA', attack.spa)}${box('SpD', defense.spd)}</div>
    <div class="stat-pair">${box('Spe', attack.spe)}${box('Spe', null)}</div>`;
  const panel = (
    attacker,
    defender,
    attack,
    defense,
    list,
  ) => `${role(false)}${names(attacker, defender)}${cols('⚔️', '🛡️')}
    ${stats(attack, defense)}${list}${teraRow(false)}`;
  // One Pokémon the move can hit: {entry, name, ally}. entry is null when the calculation has nothing to read.
  const against = target => {
    if (target.side === 'opponent')
      return target.client
        ? {
            name: target.name,
            ally: false,
            entry:
              arena.panelEntries('own', user.serverIndex, null, picked, abilitiesOf(target.client), {
                foe: target.client,
                typeOf,
              })?.[0] || null,
          }
        : null;
    const partner = ownTeam()[target.index - 1];
    return partner
      ? {
          name: nameOf(partner),
          ally: true,
          entry: arena.allyEntries(user.serverIndex, partner.serverIndex, picked, typeOf)?.[0] || null,
        }
      : null;
  };
  if (aim.targets.length === 1) {
    const target = aim.targets[0],
      hit = aim.cells[0] === 'self' ? null : against(target);
    // A move the Pokémon uses on itself (Protect) has nobody to compare with: its row shows, the defender's column stays dashes.
    const self = aim.cells[0] === 'self' ? arena.allyEntries(user.serverIndex, user.serverIndex, picked, typeOf) : null;
    const partner = hit?.ally ? ownTeam()[target.index - 1] : null;
    const ownPanel = panel(
      userName,
      hit ? hit.name : '—',
      own,
      partner ? arena.ownStats(partner.serverIndex) || {} : {},
      groups(self || (hit?.entry ? [hit.entry] : []), !!hit?.ally),
    );
    const client = hit && !hit.ally ? target.client : null;
    const used = client
      ? (arena.opponentsPlain().find(slot => slot.index === target.index)?.moves || []).map(move => ({
          id: move.id,
          name: move.name,
        }))
      : [];
    const foePanel = client
      ? panel(
          hit.name,
          userName,
          {},
          own,
          groups(
            arena.panelEntries('foe', user.serverIndex, null, used, abilitiesOf(client), {foe: client, typeOf}) || [],
          ),
        )
      : empty();
    drawPanels({own: ownPanel, foe: foePanel});
    return;
  }
  // One button for several Pokémon. A move that hits each of them (Rock Slide, Earthquake) gets a row per Pokémon;
  // any other (Rain Dance, Tailwind) gets its own row once.
  const hits = hitsEachTarget(aim.move.id)
    ? aim.targets.flatMap((target, at) => (aim.cells[at] === 'self' ? [] : [against(target)].filter(Boolean)))
    : null;
  const list = hits
    ? targetRows(hits)
    : groups(arena.allyEntries(user.serverIndex, user.serverIndex, picked, typeOf) || []);
  drawPanels({own: panel(userName, '—', own, {}, list), foe: empty()});
}
// The rows of a move that hits several Pokémon: the multiplier, then the Pokémon's name where a type label would be.
// A status move has 🌀 for the multiplier, or 0x when that Pokémon is immune to it.
const targetRows = hits =>
  `<div class="matchup-moves">${hits
    .map(({name, ally, entry}) => {
      const status = entry?.category === 'Status';
      const label = !entry ? '' : status ? (entry.blocked ? '0x' : '') : `${factorLabel(entry.factor)}`;
      return `<p class="move-line target-row"${label ? ` data-factor="${label}"` : ''}${ally ? ' data-ally="true"' : ''}><b class="factor">${!entry ? '—' : status && !entry.blocked ? '<span class="status-icon" aria-hidden="true">🌀</span>' : `${label}${entry.uncertain ? '?' : ''}`}</b><span class="status-name">${nameTag(name, 'form-tag panel-form-tag')}</span></p>`;
    })
    .join('')}</div>`;
// A move list is never cut off. It starts at 14px and steps down a pixel at a time to 10px until it fits its box, which
// never changes size. A list that still does not fit goes compact: its moves share lines, separated by commas, under
// their label, and the font steps down again from 14px, to 8px at the lowest.
const shownPanels = {own: '', foe: ''};
function fitMoveGroups(list) {
  if (!list) return;
  const step = lowest => {
    list.style.fontSize = '';
    for (let size = 13; size >= lowest && list.scrollHeight > list.clientHeight; size--)
      list.style.fontSize = `${size}px`;
  };
  list.dataset.compact = 'false';
  step(10);
  if (list.scrollHeight > list.clientHeight) {
    list.dataset.compact = 'true';
    step(8);
  }
  // A status move's name too wide for its row (Clangorous Soul, Burning Bulwark) steps its own font down a pixel at a
  // time, to 9px at the lowest, so the whole name stays readable. Only that name shrinks; the rest of the list keeps
  // its size. A name that still does not fit at 9px is cut with dots by the stylesheet.
  for (const name of list.querySelectorAll('.status-name')) {
    name.style.fontSize = '';
    for (
      let size = Math.floor(parseFloat(getComputedStyle(name).fontSize)) - 1;
      size >= 9 && name.scrollWidth > name.clientWidth;
      size--
    )
      name.style.fontSize = `${size}px`;
  }
}
// A panel changes size with the window and when the battlefield is laid out, without its content changing, so each
// panel's list is fitted again whenever the panel's own size changes.
const panelSizes = new ResizeObserver(entries => {
  for (const entry of entries) {
    fitItemRow(entry.target);
    fitMoveGroups(entry.target.querySelector('.matchup-moves'));
  }
});
for (const panel of [$('matchup-own'), $('matchup-foe')]) if (panel) panelSizes.observe(panel);

// Nothing can be chosen while signed out, recovering, after the battle, or without a request.
const choicesDisabled = request => !fixture && (!state.authenticated || state.recovering || state.ended || !request);
// One grayed preview-move button, shared by own bench previews and foe previews.
// `hidden` is for their sliding row: the first button counts the moves hidden to its left (◀2) in front of its type, and
// the fourth counts the moves hidden to its right (+2▶) where a PP count would be.
function previewMoveButton(move, index, description, extra = '', pp = '', hidden = {before: 0, after: 0}) {
  if (!move)
    return `<button id="preview-move-${index + 1}" class="move-preview unknown-move" data-nav data-row="moves" aria-disabled="true" aria-label="Unknown move">—</button>`;
  const type = move.type || window.BattleMovedex[move.id]?.type || '';
  return `<button id="preview-move-${index + 1}" class="move-preview" data-nav data-row="moves" aria-disabled="true" data-type="${escape(type)}" ${extra} aria-description="${description}${hidden.before ? `. ${hidden.before} more to the left` : ''}${hidden.after ? `. ${hidden.after} more to the right` : ''}"><strong>${escape(move.name)}</strong><small>${hidden.before ? `<span class="more-mark" data-side="before">◀${hidden.before}</span>` : ''}<span class="move-type">${escape(type)}</span><span>${hidden.after ? `<span class="more-mark" data-side="after">+${hidden.after}▶</span>` : pp}</span></small></button>`;
}

function renderRoster() {
  if (doublesMode()) {
    doublesView.refresh();
    return;
  }
  if (!$('roster')) return;
  const focusId = document.activeElement?.id;
  const request = currentRequest();
  const disabled = choicesDisabled(request);
  const choices = availableChoices(request);
  // The Pokémon chosen to come in is shaded until the server answers.
  const chosenSwitch =
    !fixture && state.pending && state.chosen?.kind === 'switch' ? (state.chosen.index ?? null) : null;
  const foeTeraSpent = arena.opponents().some(slot => slot.terastallized);
  checkSetsData();
  for (const rosterSide of ['own', 'opponent']) {
    const roster = $(rosterSide === 'own' ? 'roster' : 'opponent-roster');
    const team =
      rosterSide === 'own'
        ? rosterOrder(
            ownTeam().map((p, i) => {
              const shown = arena.ownHealth(p);
              const itemState = arena.ownItemState(p);
              return {
                index: i + 1,
                serverIndex: p.serverIndex,
                name: p.details.split(',')[0],
                revealed: true,
                fainted: shown.fainted,
                active: arena.ownActive(p),
                item: p.item || '',
                previousItem: itemState.previous,
                itemEffect: itemState.effect,
                ability: effectName('abilities', p.ability || p.baseAbility) || '',
                teraType: p.terastallized || p.teraType || '',
                percent: shown.percent,
                health: shown.fainted ? 'Fainted' : shown.condition,
                status: shown.condition.match(/ (\w{3})$/)?.[1] || '',
                canSwitch:
                  !disabled && choices.switches.some(choice => choice.index === p.serverIndex && choice.enabled),
              };
            }),
          )
        : rosterOrder(arena.opponents());
    // Between battles your row keeps six empty slots so the field above never resizes.
    if (rosterSide === 'own' && !fixture && !team.length)
      for (let slot = 1; slot <= 6; slot++)
        team.push({
          index: slot,
          serverIndex: null,
          name: '',
          revealed: false,
          fainted: false,
          active: false,
          item: '',
          ability: '',
          teraType: '',
          percent: null,
          health: '',
          status: '',
          canSwitch: false,
        });
    roster.innerHTML = team
      .map(p => {
        const inference = rosterSide === 'opponent' && p.revealed ? inferSets(p) : null;
        // Speed and stat comparisons live in the side panels now, not on borders.
        const speed =
          rosterSide === 'own'
            ? {}
            : inference?.identified
              ? {
                  cue: 'green',
                  label: `Role inferred: ${inference.role}${inference.teraType ? `; Tera inferred: ${inference.teraType}` : ''}. Open details.`,
                }
              : {};
        // No HP numbers or "Active" text on the roster: the bar shows HP, the
        // status tag sits on the name line, and the active Pokémon is marked by style.
        const status = p.revealed && !p.fainted ? (p.status || '').toUpperCase() : '';
        const spoken = !p.revealed
          ? `Slot ${p.index}`
          : p.fainted
            ? 'Fainted'
            : `${p.active ? 'Active, ' : ''}${p.health}`;
        const icon = p.revealed
          ? `<span class="picon" aria-hidden="true" style="${escape(arena.icon(p.name))}"></span>`
          : '<span class="unknown-pokemon" aria-hidden="true">?</span>';
        // Below the name: ability as small text, then the held item sprite and a Tera type badge.
        // Opponents show each only once revealed (or, for Tera, once inferred).
        // Opponents: revealed values first; otherwise what every remaining set agrees on, marked inferred.
        const shown = p.revealed; // fainted Pokémon keep ability, item and Tera visible
        const abilityInferred = shown && !p.ability && !!inference?.ability,
          itemInferred = shown && !p.item && !p.previousItem && !!inference?.item;
        const ability = shown ? p.ability || inference?.ability || '' : '';
        // A Pokémon that holds nothing after losing its item (Knock Off, a berry it ate, a popped Air Balloon) shows 🚫
        // where the item's icon sat, and no guessed item. When the item comes back (Recycle, Harvest, Pickup) the icon
        // returns. An item that came from another Pokémon (Trick, Switcheroo, Thief, Bestow) shows its icon
        // like any other item, with no mark (Martin, 2026-11-30: the item matters, not that it was switched).
        const itemLost = shown && !p.item && !!p.previousItem;
        const itemName = shown && !itemLost ? p.item || inference?.item || '' : '';
        const held = itemLost
          ? `<span class="roster-item-mark roster-item-lost" title="Lost ${escape(p.previousItem)}">🚫</span>`
          : itemName
            ? `<span class="roster-item-box">${itemIcon(itemName, `item-icon roster-item${itemInferred ? ' inferred' : ''}`)}</span>`
            : '';
        const teraType = shown ? p.teraType || inference?.teraType || '' : '';
        // Their Tera is used up once one of their Pokémon has Terastallized (Martin, 2026-12-03: it should be easier to tell).
        // From then on the Tera badge of every other Pokémon on the Foe row is gray with its type struck through, the look of
        // your own Tera button once your Tera is used. The Pokémon that Terastallized keeps its badge in color.
        const teraSpentBadge = rosterSide === 'opponent' && foeTeraSpent && !p.terastallized;
        const teraBadge = teraType
          ? `<span class="type-badge roster-tera${!p.teraType && inference?.teraType ? ' inferred' : ''}" data-type="${escape(teraType)}" data-spent="${teraSpentBadge}" title="Tera ${escape(teraType)}${teraSpentBadge ? ', used up' : ''}">${escape(teraType)}</span>`
          : '';
        const details =
          ability || held || teraBadge
            ? `<span class="roster-details" aria-hidden="true"><small class="roster-ability${abilityInferred ? ' inferred' : ''}">${escape(ability)}</small><span class="roster-held">${held}${teraBadge}</span></span>`
            : '';
        return btn(
          `${rosterSide === 'own' ? 'switch' : 'opponent'}-${p.index}`,
          `${icon}<strong>${p.revealed ? nameTag(p.name) : '<span class="mon-name">Unknown</span>'}${status ? `<small class="status-tag">${escape(status)}</small>` : ''}</strong>${details}${p.percent != null ? `<span class="team-hp" aria-hidden="true" data-health="${p.percent <= 20 ? 'critical' : p.percent <= 50 ? 'low' : 'healthy'}"><span style="width:${p.percent}%"></span></span>` : ''}`,
          `team-${rosterSide}`,
          false,
          `data-unavailable="${!p.canSwitch}" data-chosen="${rosterSide === 'own' && chosenSwitch !== null && p.serverIndex === chosenSwitch}" data-fainted="${!!p.fainted}" data-active="${!!p.active}" data-cue="${speed.cue || ''}" title="${escape(speed.label || '')}" aria-label="${rosterSide === 'opponent' ? `Opponent slot ${p.index}, ` : ''}${escape(p.name)}, ${escape(spoken)}.${ability ? ` ${abilityInferred ? 'Likely ' : ''}${escape(ability)}.` : ''}${itemName ? ` ${itemInferred ? 'Likely ' : ''}${escape(itemName)}.` : ''}${itemLost ? ` Lost ${escape(p.previousItem)}.` : ''}${teraType ? ` Tera ${escape(teraType)}.` : ''} ${escape(speed.label || '')} ${p.canSwitch ? 'Switch Pokémon' : ''}"`,
        );
      })
      .join('');
    // A on a roster button only switches. The Pokémon's page opens with R3 alone, so A does nothing on the active
    // Pokémon, a fainted one, or an opponent.
    for (const p of team)
      $(`${rosterSide === 'own' ? 'switch' : 'opponent'}-${p.index}`).onclick = () => {
        if (rosterSide === 'own' && p.canSwitch) choose('switch', p.serverIndex);
      };
  }
  if (!modal.open && focusId) $(focusId)?.focus({preventScroll: true});
  renderMatchup();
}

// One team row shows at a time; the top bumpers (4 and 5) or the keys 1 and 2 pick one. The right stick does nothing.
// Focus always lands on the shown side's active Pokémon, wherever the cursor was.
function showTeam(side) {
  if (doublesMode()) {
    doublesView.showTeam(side);
    return;
  }
  shownTeam = side;
  const focused = document.activeElement?.id.match(/^(switch|opponent)-(\d+)$/);
  for (const row of document.querySelectorAll('.team-row')) row.hidden = row.dataset.side !== side;
  // Their active Pokémon just fainted and no replacement is in yet: nobody is active, so the cursor lands on the fainted one in the first cell.
  const justFainted =
    side === 'opponent' ? document.querySelector('#opponent-roster button:first-child[data-fainted="true"]') : null;
  const active =
    document.querySelector(`.team-row[data-side="${side}"] [data-active="true"]`) ||
    justFainted ||
    $(`${side === 'own' ? 'switch' : 'opponent'}-${focused?.[2] || 1}`);
  // Flipping to the opponent lands on their active Pokémon's roster button; the move row shows that Pokémon's moves.
  const foeIndex = Number(active?.id.match(/^opponent-(\d+)$/)?.[1]);
  if (foeIndex) {
    setFoePreview(foeIndex);
    setFoeMovePreview(foeIndex);
  }
  // Flipping back to the own side lands on the active Pokémon's first move, like B does.
  if (side === 'own' && !modal.open && document.querySelector('#choices .moves > button[id^="move-"]'))
    focusFirstMove();
  else active?.focus({preventScroll: true});
  arena?.resize();
}

function forfeit() {
  if (!state.room || state.ended) return;
  showModal(
    'Forfeit battle?',
    `<p>This counts as a loss on Showdown.</p><div class="modal-actions">${btn('keep-playing', 'Keep playing', 'modal-actions')}${btn('confirm-forfeit', 'Forfeit', 'modal-actions', false, 'class="danger"')}</div>`,
  );
  $('keep-playing').onclick = () => closeModal();
  $('confirm-forfeit').onclick = () =>
    safe(() => {
      session.roomCommand('/forfeit');
      closeModal();
    });
  $('keep-playing').focus();
}

function choose(kind, index) {
  if (fixture) {
    const name =
      kind === 'move'
        ? demoRequest.active[0].moves[index - 1].move
        : demoRequest.side.pokemon[index - 1].details.split(',')[0];
    localNotice = `${name}${tera && kind === 'move' ? ' + Tera' : ''} selected. Offline preview; nothing was sent.`;
    render();
    return;
  }
  safe(() => {
    localNotice = '';
    session.choose(kind, index, kind === 'move' && tera);
  });
}

// The overlays on the field that every battle format shares: an incoming challenge, a sent one, the server's last
// answer about a challenge, the search, and the unread-chat mark.
function drawOverlays() {
  // Searching shows as an overlay on the field, so nothing below it moves.
  // An incoming challenge, a sent challenge that waits for its answer, and the server's last answer about a challenge
  // show the same way. The incoming challenge covers the other two while it waits.
  const challenger = incomingChallenger();
  // An incoming challenge must be answered first, so whatever view is open closes. The error view stays: it is
  // read and closed with B, and the challenge is there once it closes.
  if (challenger && modal.open && modal.dataset.view !== 'error') closeModal();
  drawChallenge();
  const waitingFor = !fixture && state.challengeSent ? state.challengeTo : '';
  // The server's last answer about a challenge shows between battles only; it never covers a battle in progress.
  const challengeStatus = waitingFor
    ? `Waiting for ${waitingFor}`
    : (!fixture && !state.challengeTo && !(state.room && !state.ended) && state.challengeNotice) || '';
  $('challenge-status').textContent = challengeStatus;
  $('challenge-overlay').dataset.waiting = String(!!waitingFor);
  $('challenge-overlay').hidden = !challengeStatus || !!challenger;
  $('search-overlay').hidden = fixture || !state.searching || !!challenger;
  updateChatUnread();
}

// After a battle the replay controls get their own row above the move row, in every format.
const replayRowHtml = () =>
  `<div class="replay-row" role="group" aria-label="Replay">${[btn('replay', '🔁 Replay battle', 'replay'), btn('first-turn', '⏮️ First turn', 'replay'), btn('prev-turn', '◀️ Prev turn', 'replay'), btn('play', '⏯️ Play', 'replay'), btn('next-turn', '▶️ Next turn', 'replay'), btn('end-turn', '⏭️ Last turn', 'replay'), btn('open-replay', '🔗 Open replay', 'replay', !state.replayUrl)].map(html => html.replace('<button ', '<button class="end-control" ')).join('')}</div>`;
function wireReplayRow() {
  $('replay').onclick = () => {
    arena.replay();
    replayMusic = true;
    music.rewind();
    updateMusic();
  };
  $('first-turn').onclick = () => arena.seekTurn(1);
  $('prev-turn').onclick = () => arena.seekTurn(arena.turn - 1);
  // Play begins a replay when none is running, so the tune starts from its beginning; a running replay keeps its music as it is.
  $('play').onclick = () => {
    arena.play();
    if (!replayMusic && !arena.atEnd) {
      replayMusic = true;
      music.rewind();
    }
    updateMusic();
  };
  $('next-turn').onclick = () => arena.seekTurn(arena.turn + 1);
  $('end-turn').onclick = () => arena.seekTurn(Infinity);
  // Disabled until the saved replay's upload finishes and the server reports its link.
  $('open-replay').onclick = () => {
    if (state.replayUrl) window.open(state.replayUrl, '_blank', 'noopener');
  };
}

// The end of every render, in every format: the timer, the field's size, the open view, and the cursor.
function finishRender(focusId) {
  // The timer starts itself once per battle; there is no Timer button.
  if (
    !fixture &&
    state.room &&
    !state.ended &&
    state.authenticated &&
    !state.recovering &&
    !state.timerOn &&
    !state.timerPending &&
    autoTimerRoom !== state.room
  ) {
    autoTimerRoom = state.room;
    safe(() => session.toggleTimer());
  }
  updateTimer();
  arena?.resize();
  if (modal.open && infoPage) showInfo(infoPage);
  if (modal.open && modal.dataset.view === 'menu') showMenu();
  if (modal.open && modal.dataset.view === 'battle') showBattleMenu();
  if (modal.open && modal.dataset.view === 'teams') showTeams(false);
  if (modal.open && modal.dataset.view === 'teamdetail') showTeamDetail();
  if (modal.open && modal.dataset.view === 'formats') showFormats();
  // The challenge view closes once the server confirms the challenge; the field then shows who is being waited for.
  if (modal.open && modal.dataset.view === 'challenge') {
    if (state.challengeSent) closeModal();
    else showChallenge();
  }
  // A chat message that arrives while the chat is open joins the shown turn; the shown turn never moves.
  if (modal.open && modal.dataset.view === 'chat' && chatShown !== chatStamp()) showChat();
  if (landOnFirstMove && !modal.open && document.querySelector('#choices .moves > button[id^="move-"]')) {
    landOnFirstMove = false;
    if (shownTeam !== 'own') showTeam('own');
    else focusFirstMove();
    // Redrawing drops the cursor; put it back where it was. A redraw nested inside this one (the automatic timer
    // request answers at once) may already have placed the cursor, and that placement stands.
  } else if (focusId && !modal.open && (!document.activeElement || document.activeElement === document.body)) {
    const target = $(focusId);
    if (target && !target.disabled) target.focus({preventScroll: true});
  }
  restoreAfterChallenge();
}

// A doubles battle: the shared parts of render() around the controls doubles-view.js draws.
function renderDoubles(focusId) {
  const request = state.request;
  if (request?.side) lastRequest = request;
  $('arena-wrap').dataset.room = state.room || '';
  drawOverlays();
  $('notice').textContent = '';
  $('notice').parentElement.hidden = true;
  renderMatchup();
  doublesView.draw(focusId || '');
  finishRender(focusId);
}

function render() {
  const focusId = document.activeElement?.id;
  if (menuAfterLogin && !fixture && (state.authenticated || state.status === 'Sign in required')) {
    menuAfterLogin = false;
    if (state.authenticated && !state.room && !modal.open) showBattleMenu();
  }
  if (doublesMode()) {
    renderDoubles(focusId);
    return;
  }
  const request = fixture ? demoRequest : state.request;
  if (request?.side) lastRequest = request;
  if (request?.active?.[0]?.moves?.length) {
    lastMovesRequest = request;
    const ident = request.side?.pokemon?.find(p => p.active)?.ident;
    if (ident) lastMovesByPokemon.set(ident, request.active[0].moves);
  }
  if (request !== selectedRequest) {
    selectedRequest = request;
    tera = false;
  }
  const choices = availableChoices(request);
  // While the opponent picks a replacement, and after the battle, keep showing the active Pokémon's four moves, locked.
  if (!fixture && (request?.wait || request?.forceSwitch || state.ended) && lastMovesRequest)
    choices.moves = lockedMoves(request);
  shownMoves = choices.moves;
  const disabled = choicesDisabled(request);
  // While a choice is pending or the opponent is moving, moves stay focusable for review but cannot be chosen.
  const waiting = !fixture && !disabled && (state.pending || !!request.wait || !!request.forceSwitch);
  const activePokemon = request?.side?.pokemon?.find(p => p.active) || lastRequest?.side?.pokemon?.find(p => p.active);
  const teraType = request?.active?.[0]?.canTerastallize || activePokemon?.teraType || 'Unknown';
  $('tera').hidden = !activePokemon;
  $('tera').disabled = disabled || waiting || !choices.tera;
  $('tera').innerHTML = teraMarkup(teraType);
  $('tera').dataset.used = String(teraSpent());
  $('tera').dataset.type = teraType;
  teraLabel = {html: $('tera').innerHTML, type: teraType, disabled: $('tera').disabled, used: $('tera').dataset.used};
  // A selected Tera looks pressed in, like the move chosen this turn (v1.51.0), and stays so while the choice waits.
  // After a page reload the server repeats the sent choice ("move 2 terastallize"), so the button is marked from that too.
  const sentTera = !fixture && !!state.pending && /^move .*\bterastallize\b/.test(state.sent || '');
  $('tera').setAttribute('aria-pressed', String(tera || sentTera));
  $('tera').title = choices.tera
    ? 'Toggle Terastallize for your next move'
    : 'This Pokémon’s Tera type; Terastallize is unavailable right now.';
  const canCancel =
    !fixture &&
    state.pending &&
    request &&
    !request.noCancel &&
    state.authenticated &&
    !state.recovering &&
    !state.ended;
  // No Cancel button in the row: B is cancel. The node stays in #action-slots so B can trigger it.
  $('undo').hidden = true;
  $('undo').disabled = !canCancel;
  $('arena-wrap').dataset.room = state.room || '';
  // A sent choice (move or switch) grays the move row and the active Pokémon until the server answers.
  $('choices').dataset.pending = String(!fixture && !!state.pending);
  // A wait request (the opponent is choosing, for example their switch-in after Volt Switch) locks the active
  // Pokémon's moves; a benched Pokémon's previewed moves take the same locked look.
  $('choices').dataset.waiting = String(!fixture && !disabled && !!request.wait);
  // The move chosen this turn is shaded until the server answers.
  const chosenMove = !fixture && state.pending && state.chosen?.kind === 'move' ? state.chosen : null;
  // The heading row is gone; the few states worth words share the notice strip.
  const prompt =
    fixture || state.ended
      ? ''
      : state.recovering
        ? 'Restoring your battle…'
        : state.pending || request?.wait
          ? ''
          : request?.forceSwitch
            ? 'Choose a Pokémon'
            : '';
  drawOverlays();
  const redundantNotice =
    (state.ended && /won the battle\.$|ended in a tie\.$/.test(state.notice || '')) ||
    state.notice === 'Choice sent. Waiting for the server.';
  $('notice').textContent =
    localNotice || (!redundantNotice && state.notice) || (!fixture && !state.authenticated ? state.status : prompt);
  $('notice').parentElement.hidden = true; // the top strip never shows; it would resize the field
  $('action-slots').append($('tera'), $('undo'));
  // After the battle the replay controls get their own row above the move slots. The panel grows once,
  // when the battle ends; both team sides keep their move slots, so flipping teams never resizes it.
  const endControls = !fixture && state.ended ? replayRowHtml() : '';
  // After the battle the own moves stay as locked slots: the cursor can land on them, nothing can be chosen.
  const reviewOnly = !fixture && state.ended;
  $('choices').innerHTML = `${endControls}<div class="moves" role="group" aria-label="Moves">${choices.moves
    .map(move => {
      const type = window.BattleMovedex[move.id]?.type || '';
      return btn(
        `move-${move.index}`,
        `<strong>${escape(move.move)}</strong><small><span class="move-type">${escape(type)}</span><span>${escape(move.pp ?? '—')} / ${escape(move.maxpp ?? '—')} PP</span></small>`,
        'moves',
        !reviewOnly && (disabled || (!waiting && !move.enabled)),
        `data-type="${escape(type)}" data-locked="${reviewOnly || waiting || !move.enabled}" data-chosen="${!!chosenMove && (move.index === chosenMove.index || move.id === chosenMove.id)}" aria-description="Y or I for move information"`,
      );
    })
    .join('')}</div>
    <div class="team-row" data-side="own" ${shownTeam === 'own' ? '' : 'hidden'}><span class="team-label">You</span><div id="roster" class="team" role="group" aria-label="Your six Pokémon"></div></div>
    <div class="team-row" data-side="opponent" ${shownTeam === 'opponent' ? '' : 'hidden'}><span class="team-label">Foe</span><div id="opponent-roster" class="team" role="group" aria-label="Opponent’s six Pokémon"></div></div>`;
  // Tera and Cancel keep their nodes and handlers; they sit at the end of the move row.
  $('choices').querySelector('.moves').append($('tera'));
  renderRoster();
  refreshMoveHints();
  renderMovePreview();
  for (const move of choices.moves)
    $(`move-${move.index}`).onclick = () => {
      if (!reviewOnly && !waiting && move.enabled) choose('move', move.index);
    };
  if (endControls) wireReplayRow();
  $('tera').onclick = () => {
    tera = !tera;
    render();
  };
  $('undo').onclick = () =>
    safe(() => {
      localNotice = '';
      tera = false;
      session.undo();
      const previous =
        choices.moves.find(move => move.id === selectedMoveId && move.enabled) ||
        choices.moves.find(move => move.enabled);
      if (previous) $(`move-${previous.index}`)?.focus({preventScroll: true});
    });
  finishRender(focusId);
}

function startLive() {
  fixture = false;
  localNotice = '';
  lastRequest = null;
  lastMovesRequest = null;
  lastMovesByPokemon.clear();
  ownOrder = [];
  selectedMoveId = '';
  arena.reset(DEMO_ROOM);
  session.connect();
}
// Audio may only start inside an event the browser counts as a user gesture. A finger's pointerdown is not one
// (HTML spec); WebKit lifts its audio restriction on touchend. A mouse click counts on pointerdown.
for (const type of ['pointerdown', 'touchend']) document.addEventListener(type, () => music.unlock(), {passive: true});
// Music follows the live battle. After it ends, music plays from the moment a replay begins (🔁, or ⏯️ with no replay
// running) until the replay reaches its last step. Pausing on a turn does not stop it.
let replayMusic = false;
// The battle room whose tune is playing. A different room is a new battle, which gets a new tune.
let musicRoom = '';
function updateMusic() {
  if (replayMusic && replayMusicOver(state, arena.atEnd)) replayMusic = false;
  music.update(
    musicActive(state, {fixture, hidden: document.hidden, stopped: session.stopped, replaying: replayMusic}),
  );
}
document.addEventListener('keydown', event => {
  if (!event.repeat && event.isTrusted) music.unlock();
});

// Their name stands under the Turn badge at the top left of the field, as "vs Name" (Martin, 2026-12-05: names can
// help him tell whether the opponent is a bot). It is drawn over the field, so it takes no room and moves nothing.
function refreshFoeName() {
  const name = arena?.foeName(config?.username) || '',
    mark = $('foe-name');
  mark.textContent = name ? `vs ${name}` : '';
  mark.hidden = !name;
}

async function init() {
  // The version badge tells a fresh deploy from an iPad cache hit. Bump package.json on every release.
  $('app-version').textContent = typeof __APP_VERSION__ === 'string' ? `v${__APP_VERSION__}` : '';
  config = await fetch('./config.json', {cache: 'no-store'}).then(response => response.json());
  rating = new PlayerRating(config.username);
  auth = new ShowdownAuth(localStorage.getItem('ps-mve-client-id') || config.clientId);
  try {
    ignoreButtons = new Set(JSON.parse(localStorage.getItem('ps-mve-ignored') || '[]'));
  } catch {}
  const {Arena, onCry} = await import('./renderer.js');
  // A Pokémon's cry sounds as it switches in, unless the page is in the background.
  onCry((species, delay) => {
    if (!document.hidden) music.cry(cryFile(species), delay);
  });
  arena = new Arena($('arena'), $('hidden-log'), () => {
    renderRoster();
    refreshFoeName();
    refreshFoeMoveRow();
    refreshMoveHints();
    refreshInformation();
    // A replay ends when it reaches the last step; that lands here.
    if (replayMusic) updateMusic();
  });
  arena.setFit('wide');
  arena.setsSnapshot = () => sets.snapshot;
  // Showdown's own team code turns the teambuilder's export text into the packed line the server takes.
  const {Teams} = await import('../vendor/pokemon-showdown/battle-teams');
  const packTeam = text => {
    const team = Teams.import(text);
    return team.length ? Teams.pack(team) : '';
  };
  arena.receive({room: DEMO_ROOM, lines: demoLines, snapshot: true, request: demoRequest});
  session = new ShowdownSession({
    url: config.server,
    username: config.username,
    auth,
    storage: localStorage,
    packTeam,
    onState(next) {
      const problems = next.teamProblems && next.teamProblems !== state.teamProblems ? next.teamProblems : null;
      if (next.room !== state.room) doublesView?.reset();
      if (state.room && !next.room) {
        lastRequest = null;
        lastMovesRequest = null;
        lastMovesByPokemon.clear();
        ownOrder = [];
      }
      if (next.room && next.room !== musicRoom) {
        musicRoom = next.room;
        music.newBattle();
      }
      // A new battle starts on your active Pokémon: nothing from the last battle stays previewed, and the cursor
      // lands on the first move instead of on the roster slot it was left on.
      if (next.room !== state.room) {
        previewIndex = null;
        foePreviewIndex = null;
        foeMoveIndex = null;
        landOnFirstMove = !!next.room;
      }
      // A battle that starts while the Start menu or the challenge view is open closes it.
      if (next.room && next.room !== state.room && modal.open && ['battle', 'challenge'].includes(modal.dataset.view))
        closeModal();
      state = next;
      updateMusic();
      render();
      if (problems) showTeamProblems(problems);
    },
    onBattle(packet) {
      try {
        if (arena.room !== packet.room) {
          lastRequest = null;
          lastMovesRequest = null;
          lastMovesByPokemon.clear();
          ownOrder = [];
          if (modal.open && infoPage) closeModal();
        }
        arena.receive(packet);
      } catch (error) {
        reportError(error, 'battle display');
      }
    },
  });
  state = session.state;
  doublesView = createDoublesView({
    session,
    arena,
    modal,
    state: () => state,
    active: doublesMode,
    ownTeam,
    safe,
    showInfo,
    replayRow: replayRowHtml,
    wireReplayRow,
    drawPanels: renderMatchup,
  });
  render();
  setInterval(updateTimer, 1000);
  // Their move row lists moves from the sets data (foeMoveSlots), so it is drawn again once that data has loaded.
  // The sets data: the copy shipped with the app, or a newer one this browser saved earlier. Then, in the background, the
  // look for a newer copy (once a day at most). The app never waits for that look.
  void sets.load().then(shipped => {
    const saved = shipped ? readSavedSets(localStorage, shipped) : null;
    if (saved) sets.use(saved);
    redrawForSets();
    if (shipped) void lookForNewerSets();
  });
  startController({
    ignored: () => ignoreButtons,
    diagnostic(line) {
      diagnosticLines = [...diagnosticLines.slice(-2), line];
      if ($('input-log')) $('input-log').textContent = diagnosticLines.join('\n');
    },
    action(action) {
      // An incoming challenge takes every button until it is answered: A and B answer it and the rest do nothing.
      // Only the error view, which stays open over it, keeps its own B.
      if (!modal.open && incomingChallenger()) {
        const onSecond = document.activeElement === $('challenge-b');
        if (action === 'left' || action === 'right')
          $(onSecond ? 'challenge-a' : 'challenge-b').focus({preventScroll: true});
        else if (action === 'confirm') pressChallenge(onSecond ? 'b' : 'a');
        else if (action === 'cancel' && challengeStep.choice) pressChallenge('b');
        return;
      }
      if (['up', 'down', 'left', 'right'].includes(action)) {
        if (modal.open && infoPage) {
          navigateInfo(action);
          return;
        }
        if (modal.open && modal.dataset.view === 'chat') {
          if (action === 'up') showChat(-1);
          else if (action === 'down') showChat(1);
          // Left and Right move the cursor between the × and Send. The text box is typed in by tapping it; the cursor never goes there.
          else if (!$('send-chat').disabled)
            (document.activeElement === $('send-chat') ? $('modal-close') : $('send-chat')).focus({
              preventScroll: true,
            });
          return;
        }
        if (modal.open && modal.dataset.view === 'teams' && turnTeamsPage(action)) return;
        if (!modal.open && slideFoeMoves(action)) return;
        navigate(action);
        return;
      }
      if (action === 'cancel') {
        // B on the battle screen undoes: a pending choice (and its Tera), or a Tera that is switched on with no
        // choice sent yet. From either team row it then returns to the own row with the cursor on the active
        // Pokémon's first move. With a menu, view or page open, B only closes it and leaves the team row as it is.
        // On the controller check it only shows its number.
        // B closes a move or Pokémon page and the chat too; Y (or I) and X (or C) also close the one they opened.
        if (modal.open && modal.dataset.view === 'diagnostics') return;
        // A view opened from the Select menu goes back to that menu; a second B closes the menu.
        else if (
          modal.open &&
          ['stats', 'controls', 'errors', 'setup', 'typechart', 'options'].includes(modal.dataset.view)
        )
          showMenu();
        // The challenge view goes back to the Start menu the same way.
        else if (modal.open && ['challenge', 'teams'].includes(modal.dataset.view)) showBattleMenu();
        // The format list goes back to the view it was opened from, which now shows the picked format.
        // A team's Pokémon go back to the team list, with the cursor on that team.
        else if (modal.open && modal.dataset.view === 'teamdetail') showTeams(false, teamDetail.id);
        else if (modal.open && modal.dataset.view === 'formats') {
          if (formatsFor === 'stats') showStats();
          else showBattleMenu();
        } else if (modal.open) closeModal();
        // A doubles battle has its own B: take back the sent choice, or one step of the choice being made.
        else if (doublesMode()) doublesView.cancel();
        else {
          if (tera && !state.pending) {
            tera = false;
            render();
          } else $('undo')?.click();
          showTeam('own');
          focusFirstMove();
        }
        return;
      }
      if (action === 'confirm') {
        if (document.activeElement?.matches('[data-nav], [data-info-tab], .inspection-footer button'))
          document.activeElement.click();
        else navigate('right');
        return;
      }
      // Select closes the Select menu and Start closes the Start menu; either still opens its own menu from the battle screen.
      if (action === 'tools' && modal.open && modal.dataset.view === 'menu') {
        closeModal();
        return;
      }
      if (action === 'battle' && modal.open && modal.dataset.view === 'battle') {
        closeModal();
        return;
      }
      // X opens the chat from the battle screen and closes it again; with anything else open it does nothing.
      if (action === 'chat' && modal.open && modal.dataset.view === 'chat') {
        closeModal();
        return;
      }
      // Y and the keyboard key I close the Pokémon or move page they opened, from any of its pages.
      if (action === 'infoToggle') action = 'info';
      if (action === 'info' && modal.open && infoPage) {
        closeModal();
        return;
      }
      // In the team list Y shows the team under the cursor, and Y again goes back to the list.
      if (action === 'info' && modal.open && modal.dataset.view === 'teams') {
        openTeamDetail();
        return;
      }
      if (action === 'info' && modal.open && modal.dataset.view === 'teamdetail') {
        showTeams(false, teamDetail.id);
        return;
      }
      if (modal.open) return;
      // The top left bumper shows the own row and puts the cursor on the own active Pokémon's first move.
      // The top right bumper shows the opponent row and puts the cursor on their active Pokémon's roster button.
      // Each also does that while its row is already showing. Y opens the page of whatever is under the cursor.
      ({
        home: () => {
          showTeam('own');
          focusFirstMove();
        },
        foe: () => showTeam('opponent'),
        info,
        tools: showMenu,
        battle: showBattleMenu,
        chat: openChat,
      })[action]?.();
    },
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      music.update(false);
      return;
    }
    if (!fixture && !session.stopped && Date.now() - session.lastMessage > 30000) session.connect();
    updateMusic();
  });
}
init().catch(error => {
  reportError(error, 'startup');
  console.error(error);
});
// Errors outside the guarded paths (event handlers, timers, promises) open the error view too.
window.addEventListener('error', event => {
  if (event.error) reportError(event.error, 'uncaught');
});
// v1.55.0 (Martin, 2026-12-05): pictures come from the assets bucket (assets.mjs), no longer from Showdown's server. A
// picture that does not load from there, such as the sprite of a Pokémon Showdown added after the bucket's last sync,
// stays empty on the field and adds one warning line that names the file. The battle carries on. The app does not
// load the file from Showdown's server instead. One line per page load, for the first such file.
// A failed load does not bubble, so this listens in the capture phase.
document.addEventListener(
  'error',
  event => {
    const path = assetPath(event.target?.src);
    if (path) reportWarning('asset', missingAssetWarning(path));
  },
  true,
);
window.addEventListener('unhandledrejection', event => reportError(event.reason, 'promise'));
