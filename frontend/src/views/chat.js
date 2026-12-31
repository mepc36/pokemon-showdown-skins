// The chat view (X on the controller, C on the keyboard): one turn of the battle log at a time, as a row of spots
// with the picked spot's lines under it, the two players' messages, the unread mark over the field, and sending a
// message.
import {CHAT_MESSAGE_LIMIT} from '../session.mjs';
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal, viewStart} from '../ui.js';
import {boldNames, lineLevels, chatFontSize} from '../chat-lines.mjs';
import {spotPieces, END_SPOT} from '../turn-spots.mjs';

// Chat: a modal that shows one turn of Showdown's battle log at a time. Showdown writes the whole
// log into #hidden-log; each turn starts with an <h2 class="battle-history">Turn N</h2> heading.
// During a replay the log on the page only reaches the turn the replay is on, so the turns are read from the copy of
// the whole battle's log that the renderer kept (arena.logNodes): every turn then has all of its lines.
let chatTurn = null; // index of the shown turn; null = the latest turn
function chatTurns() {
  const turns = [[]];
  for (const node of app.arena ? app.arena.logNodes() : $('hidden-log').querySelectorAll('.inner > *')) {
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
export function openChat() {
  chatTurn = null;
  if (app.arena?.replaying) {
    if (app.arena.replayRunning) {
      app.arena.pause();
      chatHeldReplay = true;
    }
    const at = chatTurns().findIndex(turn => turnNumber(turn) === app.arena.turn);
    chatTurn = at >= 0 ? at : app.arena.turn < 1 ? 0 : null;
  }
  showChat();
}
export function releaseReplay() {
  if (!chatHeldReplay) return;
  chatHeldReplay = false;
  if (app.arena?.replaying) app.arena.play();
}
// What the two players wrote, placed with the turn it was written in. The log is drawn as the animation plays, so a
// message can be ahead of the log; until its turn has a heading it sits with the newest turn that has one.
const turnNumber = turn => (turn[0]?.tagName === 'H2' ? Number(turn[0].textContent.match(/\d+/)?.[0]) || 0 : 0);
// The chat as it is shown: both players' messages, or only your own while the other player's chat is hidden in
// Options. Each message carries a key that stays the same when a reconnect reads the room's log again: its turn,
// writer and text, and which one it is among messages with the same three.
function shownChat() {
  const seen = new Map();
  return (
    ((!app.fixture && app.state.chat) || [])
      .map(message => {
        const same = JSON.stringify([message.turn, message.name, message.text]),
          nth = (seen.get(same) || 0) + 1;
        seen.set(same, nth);
        return {...message, key: `${same}#${nth}`};
      })
      // The line that says the other player left the room is not something they wrote, so it shows either way.
      .filter(message => message.own || message.left || !app.options.hideFoeChat)
  );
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
let chatRead = {room: '', keys: new Set()};
// Sending chat (v1.51.0). The chat view ends with one row: a text box and, to its right, the Send button. The box is
// typed in by tapping it, which brings up the iPad's own keyboard; the cursor never goes to it. The keyboard's Enter
// key and the Send button both send, and so does A while the typing cursor is in the box. A message with nothing in
// it is not sent and shows no reason. Up and Down turn the turns.
// v1.65.0 (Martin, 2026-12-09: "The cursor should not focus by default on the x in top right. It should focus on send
// instead"): the chat opens with the cursor on Send, and Left and Right no longer move it; from v1.67.0 they pick
// the spot of the turn's row. Before, the cursor started on the × and Left and Right moved it between the × and Send.
// The × is for a finger; B and X close the chat. Without a battle Send is switched off and the cursor is on the ×.
// The line over the row holds the reason a message was not sent: the app's own (a message that starts with "/" or "!"
// would be a command to the server), or the server's (muted, moderated chat, typing too quickly). The line and the
// row always keep their place and size.
// The row is drawn once and then left alone, like the text box of Challenge a user: redrawing it while it is being
// typed in would close the keyboard.
let chatError = '';
let chatOwnBefore = null;
// A saved battle that is played again has no room on the server to write to (v1.104.0).
const canChat = () => !app.fixture && !app.watch && !!app.session?.canChat();
const ownChatCount = () => (app.state.chat || []).filter(message => message.own).length;
function sendChat() {
  const box = $('chat-text');
  chatError = '';
  try {
    if (app.session.chat(box.value)) {
      box.value = '';
      chatOwnBefore = ownChatCount();
    }
  } catch (error) {
    chatError = error.message;
  }
  if (modal.open && modal.dataset.view === 'chat') showChat();
}
export const chatStamp = () =>
  `${(app.state.chat || []).length}|${app.options.hideFoeChat}|${canChat()}|${chatError || app.state.chatNotice || ''}`;
export function updateChatUnread() {
  if (chatRead.room !== (app.state.room || '')) chatRead = {room: app.state.room || '', keys: new Set()};
  // The line that says the other player left the room never shows the mark (Martin, 2026-12-07: "no dont show this").
  const unread = message => !message.own && !message.left && !chatRead.keys.has(message.key),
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
// v1.67.0 (Martin, 2026-12-10 and 2026-12-14). A turn is shown as a row of spots with the picked spot's lines under
// it. His words: "The sprites of the Pokémon on the field stand in a row across the top of the chat view, from left to
// right in order of fastest to slowest", a last spot for the end of the turn, and "under the spot with the cursor
// stands what happened during that Pokémon's move".
//   - The row has one cell for each position of the field and one for "End of turn": five in a VGC battle, three in
//     a random battle. A position nobody stood on when the turn started keeps its cell, with "—" in it. The battle's
//     first lines, before turn 1, have the leads in the order they came out, and "—" in the last cell.
//   - A cell reads "You" or "Foe" over the Pokémon's icon, as the team rows' labels do, and the Pokémon's name
//     under it (2026-12-14: "use your idea from befoire, foe etc., but write it above the sprite"). A Pokémon that
//     fainted in the turn has the red of a fainted team button ("no i like red better"). A spot with no line of its
//     own reads "No action taken.".
//   - The picked spot has the pressed look. The cursor stays on Send. Left and Right on the controller, a sideways
//     swipe, and a tap on a spot pick a spot; the first and the last spot are ends.
//   - The lines are Showdown's own, every one of them, with each Pokémon's name in bold, a bullet at the start of
//     every line, and what a move caused indented under the move (chat-lines.mjs). No name has a color.
//   - No turn has pages. A spot with more lines than fit under the row gets smaller letters, as small as it needs
//     (2026-12-14: "we either delete lines, or mk the font/margin/etc. smaller").
// The renderer marks each line of the log with its spot and each turn's heading with the turn's row (markTurns in
// renderer.js, turn-spots.mjs). A turn nobody marked is shown as one list with no row.
let chatSpot = ''; // the key of the picked spot; '' = the turn's first spot
let shownSpots = []; // the keys that can be picked in the turn on screen, from left to right
// The row of a turn: the cells the renderer wrote onto the turn's heading, then the end of the turn.
// The battle's first lines, before turn 1, have the leads as their row, written onto one of the lines, and nothing
// ends there: the last cell is empty.
function turnSpots(turn) {
  const numbered = turn[0]?.tagName === 'H2',
    holder = numbered ? turn[0] : turn.find(node => node.dataset?.spots);
  const read = () => {
    try {
      return JSON.parse(holder?.dataset.spots || 'null');
    } catch {
      return null;
    }
  };
  const cells = read();
  return Array.isArray(cells) && cells.length
    ? [...cells, numbered ? {key: END_SPOT, end: true} : {key: 'none', empty: true}]
    : null;
}
// A turn's pieces of Showdown's log. A piece can hold several lines with a line break after each, such as an
// ability's name and then the stat it changed.
const turnPieces = nodes =>
  nodes
    .map(node => {
      if (node.matches?.('.spacer')) return {kind: 'gap'};
      if (!node.matches?.('.battle-history')) return {kind: 'other', html: node.outerHTML, spot: ''};
      return {
        kind: node.querySelector(':scope > small') ? 'small' : 'big',
        node,
        lines: node.innerHTML.split(/<br\s*\/?>/i).filter(line => line.trim()),
        spot: node.dataset.spot || '',
        faint: node.dataset.faint || '',
      };
    })
    .filter(piece => !piece.node || piece.lines.length);
// The pieces as the chat view draws them, one line a row.
function piecesHtml(pieces) {
  const names = app.arena ? app.arena.pokemonNames() : [],
    levels = lineLevels(pieces.map(piece => piece.kind));
  return pieces
    .map((piece, at) => {
      if (piece.kind === 'gap') return '<div class="spacer battle-history"><br></div>';
      if (!piece.node) return piece.html;
      const row = piece.node.cloneNode(false);
      row.dataset.level = levels[at];
      return piece.lines
        .map(line => {
          row.innerHTML = boldNames(line, names);
          return row.outerHTML;
        })
        .join('');
    })
    .join('');
}
// A cell's two marks (v1.105.0; Martin, 2026-12-30: "Add ordinal nubmers 1st 2nd 3rd etc. above sprites in caht",
// "Can we also indicate priroity bracket?", and "I like option A" to the mockup): the Pokémon's place in the order
// the turn's Pokémon acted in, in the cell's top left corner, and the priority bracket of its move in the top right
// corner when that is not 0 ("+1", "−6"). Both lie over the cell and move nothing in it. A Pokémon that has not
// acted has no number. Both marks show in every format: he said "yes" to the bracket in a VGC battle's chat too
// (2026-12-30), because the chat shows what already happened and a player at a real event knows a move's priority.
const ORDINALS = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];
const bracketWord = bracket => `${bracket > 0 ? '+' : '−'}${Math.abs(bracket)}`;
const spotMarks = spot =>
  `${spot.nth && ORDINALS[spot.nth] ? `<span class="spot-nth" aria-label="Acted ${ORDINALS[spot.nth]}">${ORDINALS[spot.nth]}</span>` : ''}${
    spot.bracket
      ? `<span class="spot-bracket" aria-label="Priority ${bracketWord(spot.bracket)}">${bracketWord(spot.bracket)}</span>`
      : ''
  }`;
const spotHtml = (spot, picked) =>
  spot.empty
    ? '<span class="chat-spot" data-empty="true" aria-hidden="true">—</span>'
    : `<button type="button" class="chat-spot" id="chat-spot-${spot.key}" tabindex="-1" data-key="${spot.key}" data-fainted="${!!spot.fainted}" aria-pressed="${picked}">${
        spot.end
          ? '<strong>End of turn</strong>'
          : `${spotMarks(spot)}<span class="spot-side">${app.arena?.spotIsTheirs(spot.key) ? 'Foe' : 'You'}</span><span class="picon" aria-hidden="true" style="${escape(app.arena?.icon(spot.species) || '')}"></span><span class="spot-name">${escape(spot.name)}</span>`
      }</button>`;
// The letters are as large as fit: 18px, and smaller only for a spot whose lines would not fit under the row.
function fitChat() {
  const turn = $('chat-turn');
  const size = chatFontSize(tried => {
    turn.style.setProperty('--chat-size', `${tried}px`);
    return turn.scrollHeight <= turn.clientHeight + 1;
  });
  turn.style.setProperty('--chat-size', `${size}px`);
  turn.dataset.size = String(size);
}
// Left and Right, a sideways swipe: the spot at the left or the right of the picked one. The ends are ends.
export function stepChatSpot(step) {
  if (!(modal.open && modal.dataset.view === 'chat')) return false;
  const next = shownSpots[shownSpots.indexOf(chatSpot) + step];
  if (!shownSpots.includes(chatSpot) || !next) return false;
  chatSpot = next;
  showChat();
  return true;
}
export function showChat(step = 0) {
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
  // Another turn, or the chat as it opens, starts on its first spot.
  if (index !== chatTurn || !(modal.open && modal.dataset.view === 'chat')) chatSpot = '';
  chatTurn = index;
  const turn = turns[index] || [];
  const title = turn[0]?.tagName === 'H2' ? turn[0].textContent : 'Battle start';
  // The turn's row, and the lines under the picked spot. The row is drawn for a turn the renderer marked; a turn with
  // lines and no mark on any of them is shown as one list.
  const pieces = turnPieces(turn.filter(node => node.tagName !== 'H2')),
    spots = turnSpots(turn),
    keys = (spots || []).filter(spot => !spot.empty).map(spot => spot.key),
    sorted = spots ? spotPieces(pieces, keys) : null,
    row = spots && (sorted || !pieces.some(piece => piece.kind !== 'gap')) ? spots : null;
  shownSpots = row ? keys : [];
  if (!shownSpots.includes(chatSpot)) chatSpot = shownSpots[0] || '';
  const battleLines = row ? piecesHtml(sorted?.get(chatSpot) || []) : piecesHtml(pieces);
  // Chat is written as plain text: every character of a name or a message is escaped. A message a player wrote
  // belongs to no Pokémon, so it shows under every spot of its turn.
  const lines =
    (battleLines || (row && pieces.length ? '<p class="small">No action taken.</p>' : '')) +
    (messages[index] || [])
      .map(message =>
        message.left
          ? `<div class="chat chat-message" data-left="true"><strong>${escape(message.name)}</strong> ${escape(message.text)}</div>`
          : `<div class="chat chat-message" data-own="${message.own}"><strong>${escape(message.name)}:</strong> ${escape(message.text)}</div>`,
      )
      .join('');
  // The turn's lines are drawn again whenever they change; the row with the text box is drawn once per opening.
  const opens = !(modal.open && modal.dataset.view === 'chat' && $('chat-form'));
  if (opens) {
    chatError = '';
    chatOwnBefore = null;
    showModal(
      title,
      `<div id="chat-spots" class="chat-spots" role="group" aria-label="The turn's Pokémon" hidden></div><div id="chat-turn" class="chat-turn"></div><p id="chat-notice" class="chat-notice" role="status"></p>
      <form id="chat-form" class="chat-form"><input id="chat-text" type="text" maxlength="${CHAT_MESSAGE_LIMIT}" aria-label="Chat message" placeholder="Tap to type a message" enterkeyhint="send" autocomplete="off">${btn('send-chat', 'Send', 'chat-send')}</form>`,
      'chat',
    );
    $('chat-form').onsubmit = event => {
      event.preventDefault();
      sendChat();
    };
    // A tap or a click on a spot picks it. The cursor stays where it is: a press that would move it is stopped.
    $('chat-spots').onmousedown = event => event.preventDefault();
    $('chat-spots').onclick = event => {
      const key = event.target.closest?.('.chat-spot[data-key]')?.dataset.key;
      if (!key || key === chatSpot) return;
      chatSpot = key;
      showChat();
    };
  } else $('modal-title').textContent = title;
  // The row is written only when it changed, so a redraw while the field plays never takes a spot from under a finger.
  const rowHtml = (row || []).map(spot => spotHtml(spot, spot.key === chatSpot)).join('');
  const strip = $('chat-spots');
  if (strip.dataset.html !== rowHtml) {
    strip.dataset.html = rowHtml;
    strip.innerHTML = rowHtml;
  }
  strip.hidden = !row;
  $('chat-turn').innerHTML = lines || '<p class="small">Nothing happened yet.</p>';
  fitChat();
  $('chat-notice').textContent = chatError || app.state.chatNotice || '';
  // Without a battle's room there is nobody to write to: the box and the button keep their places and are switched off.
  $('chat-text').disabled = $('send-chat').disabled = !canChat();
  if (opens && !$('send-chat').disabled) $('send-chat').focus({preventScroll: true});
  // With Send off the cursor has no button to stand on: it stands on the view itself (on the × for a finger).
  if ($('send-chat').disabled && [document.body, $('send-chat')].includes(document.activeElement))
    viewStart().focus({preventScroll: true});
  app.chatShown = chatStamp();
  if (chatRead.room !== (app.state.room || '')) chatRead = {room: app.state.room || '', keys: new Set()};
  for (const message of messages[index] || []) if (!message.own) chatRead.keys.add(message.key);
  updateChatUnread();
}
// New log lines while the chat is open re-render the shown turn but never move it. Showdown
// appends lines as the animation plays, after the arena callback, so the log element is watched.
let chatRefreshQueued = false;
export function refreshChat() {
  if (!modal.open || modal.dataset.view !== 'chat' || chatRefreshQueued) return;
  chatRefreshQueued = true;
  requestAnimationFrame(() => {
    chatRefreshQueued = false;
    if (modal.open && modal.dataset.view === 'chat') showChat();
  });
}
