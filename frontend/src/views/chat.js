// The chat view (X on the controller, C on the keyboard): one turn of the battle log at a time, the two players'
// messages, the unread mark over the field, and sending a message.
import {CHAT_MESSAGE_LIMIT} from '../session.mjs';
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal} from '../ui.js';
import {chatLeavesOut, chatBlocks, identOf, lineFact, paintNames, percentText} from '../chat-lines.mjs';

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
// typed in by tapping it, which brings up the iPad's own keyboard; the cursor never goes to it. The keyboard's Enter key
// and the Send button both send. Left and Right move the cursor between the view's × and Send; Up and Down still turn
// the turns. The line over the row holds the reason a message was not sent: the app's own (a message that starts with
// "/" or "!" would be a command to the server), or the server's (muted, moderated chat, typing too quickly). The line
// and the row always keep their place and size.
// The row is drawn once and then left alone, like the text box of Challenge a user: redrawing it while it is being
// typed in would close the keyboard.
let chatError = '';
let chatOwnBefore = null;
const canChat = () => !app.fixture && !!app.session?.canChat();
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
// The lines of one piece of Showdown's log that the chat view keeps (v1.63.0): every line but the ones that say how
// effective a hit was or that a stat went up or down (chat-lines.mjs). A piece can hold several lines with a line
// break after each, such as an ability's name and then the stat it changed.
let leavesOut = null;
function keptLines(node) {
  const all = node.innerHTML.split(/<br\s*\/?>/i).filter(line => line.trim());
  // Showdown's text is on the page once the battlefield has loaded, which is before any log exists.
  leavesOut ||= window.BattleText?.en ? chatLeavesOut(window.BattleText.en) : null;
  if (!leavesOut) return all;
  const words = html => Object.assign(document.createElement('div'), {innerHTML: html}).textContent;
  return all.filter(line => !leavesOut(words(line)));
}
// One turn's pieces as the chat view's short lines (v1.64.0; chat-lines.mjs says what they look like and why). A
// move, a health change, a miss, a critical hit and a fainted Pokémon are written from the battle line the renderer
// noted on the piece (`data-line`). Every other piece keeps Showdown's words, without "the opposing", and with each
// Pokémon's name in its side's color behind its icon.
function turnLines(nodes) {
  const mons = new Map();
  const mon = who => {
    const known = mons.get(who?.ident ?? who) || (who?.name ? who : {own: false, name: identOf(who)?.name || ''});
    const icon = known.icon ? `<span class="picon" aria-hidden="true" style="${escape(known.icon)}"></span>` : '';
    return `<span class="chat-mon" data-own="${!!known.own}">${icon}${escape(known.name)}</span>`;
  };
  // "[Whimsicott's Prankster]" reads "Whimsicott's Prankster triggered".
  const worded = line => line.replace(/^\[(.+)'s ([^\]]+)\]$/, "$1's <strong>$2</strong> triggered");
  const items = nodes.map(node => {
    if (node.matches?.('.spacer')) return {gap: true};
    if (!node.matches?.('.battle-history')) return {html: node.outerHTML, whole: true};
    const line = node.dataset.line ? JSON.parse(node.dataset.line) : null;
    for (const named of line?.mons || []) mons.set(named.ident, named);
    const html = keptLines(node)
      .map(kept => paintNames(worded(kept.trim()), line?.mons || [], mon))
      .join('<br>');
    return {fact: line ? lineFact(line.args, line.kwArgs, line.change) : null, html, part: line?.part};
  });
  const order = number => `<span class="chat-order">${number === null ? '' : `${number}.`}</span>`;
  return chatBlocks(items)
    .map(block => {
      if (block.kind === 'gap') return '<div class="spacer battle-history"><br></div>';
      if (block.kind === 'move')
        return `<div class="battle-history chat-move">${order(block.order)}${mon(block.who)} <span class="chat-used">used</span> <strong>${escape(block.move)}</strong></div>`;
      if (block.kind === 'cant')
        return `<div class="battle-history chat-move">${order(block.order)}${block.html}</div>`;
      if (block.kind === 'row') {
        const kind = block.change === null ? '' : block.change < 0 ? 'loss' : block.change > 0 ? 'gain' : 'none';
        const chip = kind
          ? `<b class="chat-chip" data-kind="${kind}">${percentText(block.change)}</b>`
          : '<span></span>';
        return `<div class="battle-history chat-row" data-under="${block.under}">${mon(block.who)}${chip}<span class="chat-note">${escape(block.notes.join(', '))}</span></div>`;
      }
      return block.whole
        ? block.html
        : `<div class="battle-history chat-text" data-under="${block.under}">${block.html}</div>`;
    })
    .join('');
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
  chatTurn = index;
  const turn = turns[index] || [];
  const title = turn[0]?.tagName === 'H2' ? turn[0].textContent : 'Battle start';
  // Chat is written as plain text: every character of a name or a message is escaped.
  const lines =
    turnLines(turn.filter(node => node.tagName !== 'H2')) +
    (messages[index] || [])
      .map(message =>
        message.left
          ? `<div class="chat chat-message" data-left="true"><strong>${escape(message.name)}</strong> ${escape(message.text)}</div>`
          : `<div class="chat chat-message" data-own="${message.own}"><strong>${escape(message.name)}:</strong> ${escape(message.text)}</div>`,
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
  $('chat-notice').textContent = chatError || app.state.chatNotice || '';
  // Without a battle's room there is nobody to write to: the box and the button keep their places and are switched off.
  $('chat-text').disabled = $('send-chat').disabled = !canChat();
  if ($('send-chat').disabled && document.activeElement === document.body)
    $('modal-close').focus({preventScroll: true});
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
