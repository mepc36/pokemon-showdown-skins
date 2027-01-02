// Drawing the battle view: `redraw` draws the move row, the team rows, the side panels and the overlays over the field
// from what the app knows now. This file also holds the timer, the replay row, and sending a choice.
import {availableChoices, hasTotalClock} from '../protocol.mjs';
import {timerToneDue} from '../music.js';
import {demoRequest} from '../demo.mjs';
import {FOE_SIX_WORDS, OWN_SIX_WORDS, foeSixState, ownSixState, sixPlaces} from '../information.mjs';
import {app} from '../app-state.js';
import {$, escape, btn, modal, closeModal, holds, setHtml} from '../ui.js';
import {lockedCell} from '../info-components.mjs';
import {
  noteRequest,
  doublesMode,
  currentRequest,
  music,
  teraSpent,
  refreshMoveHints,
  updateMusic,
  battleUser,
} from '../battle-state.js';
import {safe} from './errors.js';
import {chatStamp, updateChatUnread, showChat} from './chat.js';
import {refreshCalc} from './calc.js';
import {showMenu} from './select-menu.js';
import {
  incomingChallenger,
  restoreAfterChallenge,
  drawChallenge,
  showBattleMenu,
  showFormatMenu,
  showForfeitChoice,
  showFormats,
  showChallenge,
} from './start-menu.js';
import {showTeams, showTeamDetail} from './vgc-teams.js';
import {drawSeries, restoreAfterReady, nameLines} from './series.js';
import {showInfo} from './pages.js';
import {lockedMoves, replayMoves, focusFirstMove, teraMarkup, renderMovePreview} from './move-row.js';
import {renderMatchup} from './side-panels.js';
import {choicesDisabled, renderRoster, showTeam} from './roster.js';

let selectedRequest;
let autoTimerRoom = '';
// Your clock as last drawn during a live battle, so a tone sounds once as it passes 60, 30, 20, 15, 10 and 5 seconds.
let ownClock = null;
export function updateTimer() {
  const on = app.fixture || app.state.timerOn;
  // One reading of the time for both of your clocks, so the two never disagree by a second.
  const now = Date.now();
  const seconds = app.session?.timerRemaining(now);
  const counting = !app.fixture && app.state.timerOn && !app.state.ended && seconds != null ? seconds : null;
  if (timerToneDue(ownClock, counting)) music.tone();
  ownClock = counting;
  const clock = value => `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
  // v1.108.0 (Martin, 2027-01-01: "in vgc we are showing only one timer, the timer per turn. not the overall timer",
  // then "No i want them on different rows" and "only show 2 rows for random battle"): in a battle of a format whose
  // turn clock is shorter than the total (totalClock in formats.mjs, every VGC format) the box has three rows, "Turn:",
  // "Total:" and "Them:". A random battle keeps its two, "You:" and "Them:", because there both clocks read the same.
  // The room decides, so the box keeps one height for a whole battle. The stylesheet's rules for data-total-clock
  // make room for the third row.
  const withTotal = !app.fixture && hasTotalClock(app.state.room);
  const total = withTotal ? app.session?.timerTotalRemaining(now) : null;
  if ($('arena-wrap').dataset.totalClock !== String(withTotal)) $('arena-wrap').dataset.totalClock = String(withTotal);
  $('timer-who').textContent = withTotal ? 'Turn:' : 'You:';
  $('total-timer-row').hidden = !withTotal;
  $('total-timer-value').textContent = on && total != null ? clock(total) : '—';
  $('total-timer-row').dataset.low = String(!!on && total != null && total <= 30);
  $('timer-value').textContent = !on ? 'Timer off' : seconds == null ? 'Timer on' : clock(seconds);
  // The words are wider than a clock, so they are drawn smaller and stay inside the timer's box (v1.96.0; the
  // stylesheet's rule for data-words).
  $('timer-value').dataset.words = String(!on || seconds == null);
  // The opponent's clock is only known from server warnings; it shows the last warned value, not a countdown.
  $('foe-timer-value').textContent = on && app.state.foeTimerSeconds != null ? clock(app.state.foeTimerSeconds) : '—';
  // A clock at or under 30 seconds turns red. Both rows follow the same rule; only the color changes, so nothing resizes.
  $('timer-value').parentElement.dataset.low = String(!!on && seconds != null && seconds <= 30);
  $('foe-timer-value').parentElement.dataset.low = String(
    !!on && app.state.foeTimerSeconds != null && app.state.foeTimerSeconds <= 30,
  );
}
export function choose(kind, index) {
  if (app.fixture) {
    const name =
      kind === 'move'
        ? demoRequest.active[0].moves[index - 1].move
        : demoRequest.side.pokemon[index - 1].details.split(',')[0];
    app.localNotice = `${name}${app.tera && kind === 'move' ? ' + Tera' : ''} selected. Offline preview; nothing was sent.`;
    redraw();
    return;
  }
  safe(() => {
    app.localNotice = '';
    app.session.choose(kind, index, kind === 'move' && app.tera);
  });
}
// The overlays on the field that every battle format shares: an incoming challenge, a sent one, the server's last
// answer about a challenge, the search, the unread-chat mark, and their name in their side panel.
function drawOverlays() {
  // Searching shows as an overlay on the field, so nothing below it moves.
  // An incoming challenge, a sent challenge that waits for its answer, and the server's last answer about a challenge
  // show the same way. The incoming challenge covers the other two while it waits.
  const challenger = incomingChallenger();
  drawChallenge();
  // Between two games of a best-of-three series: the last game's result and the Ready button (views/series.js).
  drawSeries(!!challenger);
  const waitingFor = !app.fixture && app.state.challengeSent ? app.state.challengeTo : '';
  // The server's last answer about a challenge shows between battles only; it never covers a battle in progress.
  const challengeStatus = waitingFor
    ? `Waiting for ${waitingFor}`
    : (!app.fixture && !app.state.challengeTo && !(app.state.room && !app.state.ended) && app.state.challengeNotice) ||
      '';
  $('challenge-status').textContent = challengeStatus;
  $('challenge-overlay').dataset.waiting = String(!!waitingFor);
  $('challenge-overlay').hidden = !challengeStatus || !!challenger;
  $('search-overlay').hidden = app.fixture || !app.state.searching || !!challenger;
  updateChatUnread();
  // The two names stand at the bottom of their side panel on three lines: your own, "vs.", theirs (Martin, 2026-12-05:
  // names can help him tell whether the opponent is a bot). The panel always keeps the room for them, so they move
  // nothing (styles.css).
  // While a saved battle is played again, your name is the name of the account that played it (v1.104.0).
  const own = battleUser(),
    name = (own && app.arena?.foeName(own)) || '',
    mark = $('foe-name');
  setHtml(mark, name ? nameLines(own, name) : '');
  mark.setAttribute('aria-label', name ? `${own} against ${name}` : '');
  mark.hidden = !name;
  // VGC (v1.64.0; Martin, 2026-12-07): their six Pokémon from the team preview stand in their side panel, in three
  // columns of two, right above the names. Each shows by its look whether it is on the field, seen, fainted, not seen
  // yet or not brought (foeSixState in information.mjs). The place is fixed, so they also show while a target is
  // picked. v1.102.0 (Martin, 2026-12-29): the ones on the field stand in the left column and the ones in the back
  // after them; one they did not bring has no cell, so once all four they brought are known only four show (sixPlaces
  // in information.mjs). A cell is two of the grid's six tracks wide: three columns start at tracks 1, 3 and 5, and
  // two columns stand in the panel's middle, at tracks 2 and 4, each cell as wide as among six.
  const track = slot => (slot.columns === 2 ? 2 * slot.column : 2 * slot.column - 1);
  const cell = (slot, words, ringed) =>
    `<span class="six-cell" data-state="${slot.state}" data-ring="${ringed}" style="grid-column:${track(slot)} / span 2;grid-row:${slot.row}" role="img" aria-label="${escape(slot.name)}, ${words[slot.state]}"><span class="picon" aria-hidden="true" style="${escape(app.arena.icon(slot.name))}"></span></span>`;
  const theirs = doublesMode() && app.arena ? app.arena.opponentsPlain().filter(slot => slot.revealed) : [];
  const six = sixPlaces(
    theirs.map(slot => ({...slot, state: foeSixState(slot), order: slot.position === 'right' ? 1 : 0})),
  );
  // Their ring (v1.78.0): the one of their six that the side panels compare with has the cursor's ring round it, so
  // it shows while the cursor is on your own side (doubles-view.js, the two rings).
  const ringed = six.length ? app.doublesView?.rings().foe || 0 : 0;
  setHtml($('foe-six'), six.map(slot => cell(slot, FOE_SIX_WORDS, slot.index === ringed)).join(''));
  $('foe-six').hidden = !six.length;
  // VGC (v1.92.0; Martin, 2026-12-27: "render my 6 mons underneath my moves in vgc doubles format"): your own six
  // stand in your side panel, under the move list, by the rule their six follow and with the same looks (ownSixState
  // and sixPlaces in information.mjs). v1.102.0 (Martin, 2026-12-29): the two you left behind have no cell, and your
  // side is the mirror of theirs, with the ones on the field in the right column and the ones in the back in the
  // left one. At team preview all six still show, in the team's order. Your ring is drawn
  // round the one your side panel is about. Once the battle is over they are not shown: the replay's row takes 50px
  // from the panel, and four moves at their full size, the six and the row of Select, Start and Chat do not fit in
  // what is left (he said yes to that on 2026-12-27).
  const over = !app.fixture && !!app.state.ended;
  const atPreview = !!currentRequest()?.teamPreview;
  const mine = sixPlaces(
    doublesMode() && app.arena && !over
      ? app.arena.ownSix().map(slot => ({...slot, state: ownSixState(slot, atPreview)}))
      : [],
    {mirror: true},
  );
  const ringedIdent = mine.length ? app.doublesView?.rings().ownIdent || '' : '';
  setHtml(
    $('own-six'),
    mine.map(slot => cell(slot, OWN_SIX_WORDS, !!ringedIdent && slot.ident === ringedIdent)).join(''),
  );
  $('own-six').hidden = !mine.length;
}
// After a battle the replay controls get their own row above the move row, in every format.
export const replayRowHtml = () =>
  `<div class="replay-row" role="group" aria-label="Replay">${[btn('replay', '🔁 Replay battle', 'replay'), btn('first-turn', '⏮️ First turn', 'replay'), btn('prev-turn', '◀️ Prev turn', 'replay'), btn('play', '⏯️ Play', 'replay'), btn('next-turn', '▶️ Next turn', 'replay'), btn('end-turn', '⏭️ Last turn', 'replay'), btn('open-replay', '🔗 Open replay', 'replay', !app.state.replayUrl)].map(html => html.replace('<button ', '<button class="end-control" ')).join('')}</div>`;
export function wireReplayRow() {
  $('replay').onclick = () => {
    app.arena.replay();
    app.replayMusic = true;
    music.rewind();
    updateMusic();
  };
  $('first-turn').onclick = () => app.arena.seekTurn(1);
  $('prev-turn').onclick = () => app.arena.seekTurn(app.arena.turn - 1);
  // Play begins a replay when none is running, so the tune starts from its beginning; a running replay keeps its music as it is.
  $('play').onclick = () => {
    app.arena.play();
    if (!app.replayMusic && !app.arena.atEnd) {
      app.replayMusic = true;
      music.rewind();
    }
    updateMusic();
  };
  $('next-turn').onclick = () => app.arena.seekTurn(app.arena.turn + 1);
  $('end-turn').onclick = () => app.arena.seekTurn(Infinity);
  // Disabled until the saved replay's upload finishes and the server reports its link.
  $('open-replay').onclick = () => {
    if (app.state.replayUrl) window.open(app.state.replayUrl, '_blank', 'noopener');
  };
}
// A random battle's locked-in choice, printed on the field (v1.107.0; Martin, 2026-12-31: "YES" to a random battle
// printing the locked move in the same row a VGC battle has). The row has the same two halves in the same place
// (Arena.choiceRow in renderer.js); a random battle fills the left one alone, so the cell stands where a VGC
// battle's left cell stands. It shows while the sent choice waits for the server: your Pokémon's name, "TERA" when
// it Terastallizes with the move, and the move in its type's box; or "Switch" and the Pokémon that comes in. B takes
// the choice back and the cell goes. It stays whatever the cursor is on and whichever team row shows. Nothing shows
// in the offline preview, where nothing is sent, or once the battle is over.
function drawLockedChoice() {
  const box = app.arena?.choiceRow();
  if (!box) return;
  const request = app.state.request,
    chosen = !app.fixture && app.state.pending && !app.state.ended ? app.state.chosen : null,
    user = request?.side?.pokemon?.find(pokemon => pokemon.active);
  const nameOf = pokemon => String(pokemon?.details || '').split(',')[0];
  let choice = null;
  if (chosen && user) {
    if (chosen.kind === 'switch')
      choice = {user: nameOf(user), switch: true, target: nameOf(request.side.pokemon[chosen.index - 1])};
    else {
      // After a reconnect the server names the sent move by its id and not by its number (session.mjs).
      const move = (request.active?.[0]?.moves || []).find(
        (found, at) => at + 1 === chosen.index || (chosen.id && found.id === chosen.id),
      );
      const tera = app.tera || /^move .*\bterastallize\b/.test(app.state.sent || '');
      if (move)
        choice = {
          user: nameOf(user),
          mark: tera ? 'TERA' : '',
          move: move.move,
          type: window.BattleMovedex?.[move.id]?.type || '',
        };
    }
  }
  setHtml(box, lockedCell(0, choice) + lockedCell(1, null));
}
// The end of every redraw, in every format: the timer, the field's size, the open view, and the cursor.
function finishRedraw(focusId) {
  // The timer starts itself once per battle; there is no Timer button.
  if (
    !app.fixture &&
    app.state.room &&
    !app.state.ended &&
    app.state.authenticated &&
    !app.state.recovering &&
    !app.state.timerOn &&
    !app.state.timerPending &&
    autoTimerRoom !== app.state.room
  ) {
    autoTimerRoom = app.state.room;
    safe(() => app.session.toggleTimer());
  }
  updateTimer();
  app.arena?.resize();
  if (modal.open && app.infoPage) showInfo(app.infoPage);
  if (modal.open && modal.dataset.view === 'menu') showMenu();
  if (modal.open && modal.dataset.view === 'battle') showBattleMenu();
  if (modal.open && modal.dataset.view === 'formatmenu') showFormatMenu();
  if (modal.open && modal.dataset.view === 'forfeit') showForfeitChoice();
  if (modal.open && modal.dataset.view === 'teams') showTeams(false);
  if (modal.open && modal.dataset.view === 'teamdetail') showTeamDetail();
  if (modal.open && modal.dataset.view === 'formats') showFormats();
  // The challenge view closes once the server confirms the challenge; the field then shows who is being waited for.
  if (modal.open && modal.dataset.view === 'challenge') {
    if (app.state.challengeSent) closeModal();
    else showChallenge();
  }
  // A chat message that arrives while the chat is open joins the shown turn; the shown turn never moves.
  if (modal.open && modal.dataset.view === 'chat' && app.chatShown !== chatStamp()) showChat();
  // The damage calc follows the battle while it is open.
  if (modal.open && modal.dataset.view === 'calc') refreshCalc();
  if (app.landOnFirstMove && !modal.open && document.querySelector('#choices .moves > button[id^="move-"]')) {
    app.landOnFirstMove = false;
    if (app.shownTeam !== 'own') showTeam('own');
    else focusFirstMove();
    // Redrawing drops the cursor; put it back where it was. A redraw nested inside this one (the automatic timer
    // request answers at once) may already have placed the cursor, and that placement stands.
  } else if (focusId && !modal.open && (!document.activeElement || document.activeElement === document.body)) {
    const target = $(focusId);
    if (target && !target.disabled) target.focus({preventScroll: true});
  }
  restoreAfterChallenge();
  restoreAfterReady();
}
// A doubles battle: the shared parts of redraw() around the controls doubles-view.js draws.
function redrawDoubles(focusId) {
  const request = app.state.request;
  if (request?.side) app.lastRequest = request;
  $('arena-wrap').dataset.room = app.state.room || '';
  drawOverlays();
  $('notice').textContent = '';
  $('notice').parentElement.hidden = true;
  // The controls first: the side panels compare with the target under the cursor, which the controls draw and place.
  app.doublesView.draw(focusId || '');
  renderMatchup();
  finishRedraw(focusId);
}
// How many redraws have started. A redraw can start inside another one: putting the cursor back on a button tells the
// app the cursor moved (`focusin` in main.js), and that redraws when it changes which Pokémon is previewed. The inner
// redraw is the newer one and draws everything, so the outer one stops where it is.
let redraws = 0;
// The one function that draws the battle view. Whatever changes what the battle view shows calls it and nothing else:
// a message from the server, a step of the field's animation, the cursor moving to another Pokémon, a button, newer
// sets data. It draws every part from what the app knows now, so no caller picks parts and no part is left showing
// old information. A part whose markup has not changed is not written again (setHtml in ui.js), so the cursor stays
// on its button and calling this often costs little.
// The parts' own functions (renderRoster, renderMatchup, renderMovePreview, refreshMoveHints) are called from here
// only; test/redraw.test.mjs fails when another file calls one.
export function redraw() {
  // Before the app has finished starting there is nothing to draw from. `init` in main.js redraws once it has.
  if (!app.doublesView) return;
  const mine = ++redraws;
  const focusId = document.activeElement?.id;
  if (app.menuAfterLogin && !app.fixture && (app.state.authenticated || app.state.status === 'Sign in required')) {
    app.menuAfterLogin = false;
    if (app.state.authenticated && !app.state.room && !modal.open) showBattleMenu();
  }
  // An incoming challenge must be answered first, so whatever view is open closes. The error view stays: it is
  // read and closed with B, and the challenge is there once it closes.
  if (incomingChallenger() && modal.open && modal.dataset.view !== 'error') closeModal();
  if (mine !== redraws) return;
  if (doublesMode()) {
    redrawDoubles(focusId);
    return;
  }
  const request = app.fixture ? demoRequest : app.state.request;
  noteRequest(request, app.session.turn);
  if (request !== selectedRequest) {
    selectedRequest = request;
    app.tera = false;
  }
  const choices = availableChoices(request);
  // While the opponent picks a replacement, and after the battle, keep showing the active Pokémon's four moves, locked.
  if (!app.fixture && (request?.wait || request?.forceSwitch || app.state.ended) && app.lastMovesRequest)
    choices.moves = lockedMoves(request);
  // While a replay is behind the battle's end, the row shows the moves as they were at the turn on screen.
  if (!app.fixture && app.state.ended && app.arena?.replaying) choices.moves = replayMoves() || choices.moves;
  app.shownMoves = choices.moves;
  const disabled = choicesDisabled(request);
  // While a choice is pending or the opponent is moving, moves stay focusable for review but cannot be chosen.
  const waiting = !app.fixture && !disabled && (app.state.pending || !!request.wait || !!request.forceSwitch);
  const activePokemon =
    request?.side?.pokemon?.find(p => p.active) || app.lastRequest?.side?.pokemon?.find(p => p.active);
  const teraType = request?.active?.[0]?.canTerastallize || activePokemon?.teraType || 'Unknown';
  $('tera').hidden = !activePokemon;
  // What the Tera button says for the active Pokémon. renderMovePreview writes it, or the previewed Pokémon's in its place.
  app.teraLabel = {
    html: teraMarkup(teraType),
    type: teraType,
    disabled: !!(disabled || waiting || !choices.tera),
    used: String(teraSpent()),
  };
  // A selected Tera looks pressed in, like the move chosen this turn (v1.51.0), and stays so while the choice waits.
  // After a page reload the server repeats the sent choice ("move 2 terastallize"), so the button is marked from that too.
  const sentTera = !app.fixture && !!app.state.pending && /^move .*\bterastallize\b/.test(app.state.sent || '');
  $('tera').setAttribute('aria-pressed', String(app.tera || sentTera));
  $('tera').title = choices.tera
    ? 'Toggle Terastallize for your next move'
    : 'This Pokémon’s Tera type; Terastallize is unavailable right now.';
  const canCancel =
    !app.fixture &&
    app.state.pending &&
    request &&
    !request.noCancel &&
    app.state.authenticated &&
    !app.state.recovering &&
    !app.state.ended;
  // No Cancel button in the row: B is cancel. The node stays in #action-slots so B can trigger it.
  $('undo').hidden = true;
  $('undo').disabled = !canCancel;
  $('arena-wrap').dataset.room = app.state.room || '';
  // A sent choice (move or switch) grays the move row and the active Pokémon until the server answers.
  $('choices').dataset.pending = String(!app.fixture && !!app.state.pending);
  // A wait request (the opponent is choosing, for example their switch-in after Volt Switch) locks the active
  // Pokémon's moves; a benched Pokémon's previewed moves take the same locked look.
  $('choices').dataset.waiting = String(!app.fixture && !disabled && !!request.wait);
  // The move chosen this turn is shaded until the server answers.
  const chosenMove = !app.fixture && app.state.pending && app.state.chosen?.kind === 'move' ? app.state.chosen : null;
  // The heading row is gone; the few states worth words share the notice strip.
  const prompt =
    app.fixture || app.state.ended
      ? ''
      : app.state.recovering
        ? 'Restoring your battle…'
        : app.state.pending || request?.wait
          ? ''
          : request?.forceSwitch
            ? 'Choose a Pokémon'
            : '';
  drawOverlays();
  if (mine !== redraws) return;
  const redundantNotice =
    (app.state.ended && /won the battle\.$|ended in a tie\.$/.test(app.state.notice || '')) ||
    app.state.notice === 'Choice sent. Waiting for the server.';
  $('notice').textContent =
    app.localNotice ||
    (!redundantNotice && app.state.notice) ||
    (!app.fixture && !app.state.authenticated ? app.state.status : prompt);
  $('notice').parentElement.hidden = true; // the top strip never shows; it would resize the field
  // After the battle the replay controls get their own row above the move slots. The panel grows once,
  // when the battle ends; both team sides keep their move slots, so flipping teams never resizes it.
  const endControls = !app.fixture && app.state.ended ? replayRowHtml() : '';
  // After the battle the own moves stay as locked slots: the cursor can land on them, nothing can be chosen.
  const reviewOnly = !app.fixture && app.state.ended;
  // The move the cursor lands on when it comes to the move row (focusFirstMove in move-row.js, navigate in
  // controller.mjs): the first move that can be chosen. A Pokémon locked into one move by a Choice item or Encore has
  // only that move, so the cursor lands there. With no move to choose it is the first move, as before.
  const homeMove = choices.moves.find(move => move.enabled) || choices.moves[0];
  const shell = `${endControls}<div class="moves" role="group" aria-label="Moves">${choices.moves
    .map(move => {
      const type = window.BattleMovedex[move.id]?.type || '';
      // A move that cannot be chosen while you choose (the three a Choice item locks out, a disabled move, one with no
      // PP) is off: it looks like a button that is off and a press does nothing, but the cursor reaches it and Y
      // opens its page (v1.59.0; Martin, 2026-12-07). Before, it was a disabled button, which the cursor skips.
      const off = !reviewOnly && !disabled && !waiting && !move.enabled;
      return btn(
        `move-${move.index}`,
        `<strong>${escape(move.move)}</strong><small><span class="move-type">${escape(type)}</span><span>${escape(move.pp ?? '—')} / ${escape(move.maxpp ?? '—')} PP</span></small>`,
        'moves',
        !reviewOnly && disabled,
        `${off ? 'aria-disabled="true" ' : ''}data-off="${off}" data-type="${escape(type)}" data-locked="${reviewOnly || waiting || !move.enabled}" data-chosen="${!!chosenMove && (move.index === chosenMove.index || move.id === chosenMove.id)}" data-home="${move === homeMove}" aria-description="Y or I for move information"`,
      );
    })
    .join('')}</div>
    <div class="team-row" data-side="own"><span class="team-label">You</span><div id="roster" class="team" role="group" aria-label="Your six Pokémon"></div></div>
    <div class="team-row" data-side="opponent"><span class="team-label">Foe</span><div id="opponent-roster" class="team" role="group" aria-label="Opponent’s six Pokémon"></div></div>`;
  // The move row and the two team rows are written only when their markup changed. Tera and Cancel keep their nodes
  // and handlers through that: they wait in #action-slots while it is written, and Tera then sits at the end of the
  // move row.
  if (!holds($('choices'), shell)) {
    $('action-slots').append($('tera'), $('undo'));
    setHtml($('choices'), shell);
    $('choices').querySelector('.moves').append($('tera'));
  }
  // One team row shows at a time (showTeam in roster.js).
  for (const row of document.querySelectorAll('.team-row')) row.hidden = row.dataset.side !== app.shownTeam;
  renderRoster();
  if (mine !== redraws) return;
  renderMatchup();
  refreshMoveHints();
  renderMovePreview();
  for (const move of choices.moves)
    $(`move-${move.index}`).onclick = () => {
      if (!reviewOnly && !waiting && move.enabled) choose('move', move.index);
    };
  if (endControls) wireReplayRow();
  $('tera').onclick = () => {
    app.tera = !app.tera;
    redraw();
  };
  $('undo').onclick = () =>
    safe(() => {
      app.localNotice = '';
      app.tera = false;
      app.session.undo();
      const previous =
        choices.moves.find(move => move.id === app.selectedMoveId && move.enabled) ||
        choices.moves.find(move => move.enabled);
      if (previous) $(`move-${previous.index}`)?.focus({preventScroll: true});
    });
  drawLockedChoice();
  finishRedraw(focusId);
}
