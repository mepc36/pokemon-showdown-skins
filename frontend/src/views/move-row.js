// The move row along the bottom: your moves, a benched Pokémon's previewed moves, their moves, and the Tera button.
import {availableChoices} from '../protocol.mjs';
import {certainMoves, knowsFourMoves} from '../possible-sets.mjs';
import {moveInformation} from '../information.mjs';
import {orderTheirMoves, stabTypes} from '../move-order.mjs';
import {app} from '../app-state.js';
import {$, escape, setHtml} from '../ui.js';
import {
  lastMovesByPokemon,
  moveRequests,
  doublesMode,
  sets,
  inferSets,
  teraSpent,
  ownTeam,
  knownMoves,
  foeLockedMove,
} from '../battle-state.js';
import {redraw} from './battle-screen.js';

// The locked move row belongs to the Pokémon that is active now. The last request with moves can belong to the one
// that just left the field: you switch, the opponent uses U-turn, and the server's wait request carries no move list.
// Then the row shows the new Pokémon's own last move list, or its move ids with PP unknown if it has none yet.
export function lockedMoves(request) {
  const active = request?.side?.pokemon?.find(p => p.active);
  const lastActive = app.lastMovesRequest.side?.pokemon?.find(p => p.active);
  const moves =
    !active || active.ident === lastActive?.ident
      ? app.lastMovesRequest.active[0].moves
      : lastMovesByPokemon.get(active.ident) ||
        (active.moves || []).map(id => ({id, move: window.BattleMovedex[id]?.name || id}));
  return availableChoices({active: [{moves}]}).moves;
}
// During a replay the move row shows your Pokémon on the field at the turn on screen, with the move list you chose
// from at that turn (v1.59.0; Martin, 2026-12-07). Before, the row showed the battle's last move list for the whole
// replay: his Zekrom ended the battle locked into Outrage, so the replay showed Outrage alone from Zekrom's first
// turn, when it had only used Bolt Strike. Now the row shows its four moves until the turn after it uses Outrage.
// A Pokémon the battle kept no list for at that turn shows its moves with PP unknown, like one that switched in
// mid-turn (lockedMoves). Returns null when there is nothing to show; the row then keeps the battle's last list.
export function replayMoves() {
  const pokemon = ownTeam().find(own => app.arena.ownActive(own));
  const moves =
    moveRequests.at(app.arena.turn, pokemon?.ident) ||
    (pokemon?.moves || []).map(id => ({id, move: window.BattleMovedex[id]?.name || id}));
  return moves.length ? availableChoices({active: [{moves}]}).moves : null;
}
export function focusFirstMove() {
  if (doublesMode()) {
    app.doublesView.focusHome();
    return;
  }
  setPreview(null);
  setFoeMovePreview(null);
  // With a move sent, the cursor lands on that move, so it always shows what B would take back (v1.95.0; Martin,
  // 2026-12-28: "yes i like this"). Otherwise the move row marks the move to land on (data-home): the one move a lock
  // leaves, or else the first one.
  (
    document.querySelector('#choices .moves > button[id^="move-"][data-chosen="true"]:not([hidden])') ||
    document.querySelector('#choices .moves > button[id^="move-"][data-home="true"]:not([hidden])') ||
    document.querySelector('#choices .moves > button[id^="move-"]:not([hidden])') ||
    document.querySelector('#choices .moves > button:not([hidden])')
  )?.focus({preventScroll: true});
}
export function setFoeMovePreview(index) {
  if (index === app.foeMoveIndex) return;
  app.foeMoveIndex = index;
  app.foeMoveOffset = 0;
  redraw();
}
// The opponent's move row: revealed moves first, then the unseen moves every remaining set has, then every other move
// the remaining sets allow, before and after the role is identified (Martin, 2026-11-30). The row has four buttons.
// When their Pokémon has more moves than that, the row shows four of them in a row and slides one move at a time
// (slideFoeMoves): `offset` is how many moves are hidden to the left, `before` and `after` count the hidden moves on
// each side. ✅ marks a move we know they have (seen, or in every remaining set); ❓ marks a possible one (`candidate`).
export function foeMoveSlots(slot, offset = 0) {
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
  // The moves they are known to have (✅: revealed, or in every remaining set) stand first and the possible ones (❓)
  // after them, each part in the order of move-order.mjs (v1.101.0; Martin, 2026-12-29: "yes, always list checkmark
  // moves first"). Before, the row read: the revealed moves in the order they were shown, then the certain ones, then
  // the possible ones.
  const types = stabTypes(slot);
  const all = [
      ...orderTheirMoves([...revealed, ...candidates.filter(move => !move.candidate)], {types}),
      ...orderTheirMoves(
        candidates.filter(move => move.candidate),
        {types},
      ),
    ],
    before = Math.max(0, Math.min(offset, all.length - 4));
  return {
    moves: all.slice(before, before + 4),
    all,
    before,
    after: Math.max(0, all.length - before - 4),
    teraType: slot?.teraType || inference?.teraType || '',
  };
}
// Left and right at the ends of their move row (Martin, 2026-11-30: "pressing d pad to right on +3 move button brings
// the others up"). Right on the fourth button slides the row one move while moves are hidden to the right, and the
// cursor stays on the fourth button, which now holds the next move. Left on the first button slides back the same way.
// At their last move, right does nothing, and at their first move, left does nothing: the cursor stops there until it
// goes back the other way (Martin, 2026-11-30: "just stop and dont go any further til they go back to left").
// Returns false when the row has nothing to slide, so the cursor moves as usual.
export function slideFoeMoves(direction) {
  if (doublesMode() || !app.foeMoveIndex || (direction !== 'left' && direction !== 'right')) return false;
  const at = Number(document.activeElement?.id?.match(/^preview-move-(\d+)$/)?.[1]);
  if (at !== (direction === 'right' ? 4 : 1)) return false;
  const foe = foeMoveSlots(app.arena?.opponents()[app.foeMoveIndex - 1], app.foeMoveOffset);
  if (foe.all.length <= 4) return false;
  if (!(direction === 'right' ? foe.after : foe.before)) return true;
  app.foeMoveOffset = foe.before + (direction === 'right' ? 1 : -1);
  redraw();
  $(`preview-move-${at}`)?.focus({preventScroll: true});
  return true;
}
// A finger's swipe on their move row (v1.61.0; Martin, 2026-12-07). `step` is 1 for the moves hidden to the right and -1
// for the ones hidden to the left. The row slides up to four moves that way and stops at its last or its first move.
// The cursor stays where it is. Answers true when the row slid, and false when it has no move hidden on that side: it
// is not their row, their Pokémon has four moves or fewer, or the row is at that end already. The swipe is then one
// that shows the other team's row (finger.js).
export function slideFoeMovesBy(step) {
  if (doublesMode() || !app.foeMoveIndex) return false;
  const foe = foeMoveSlots(app.arena?.opponents()[app.foeMoveIndex - 1], app.foeMoveOffset);
  const offset = Math.max(0, Math.min(foe.before + 4 * step, foe.all.length - 4));
  if (offset === foe.before) return false;
  app.foeMoveOffset = offset;
  redraw();
  return true;
}
// Their ring (app-state.js): the cursor on one of their team buttons puts it on that Pokémon. Their Pokémon on the
// field is the ring's place of rest, null. So is the Pokémon that just fainted on the field and stands in the first
// cell until its replacement comes in: the bumper lands the cursor there by itself, and that must not move the ring.
export function setFoeRing(index) {
  const slot = index ? app.arena?.opponents()[index - 1] : null;
  const next = slot?.revealed && !slot.active && !slot.faintedOnField ? index : null;
  if (next === app.foeRing) return;
  app.foeRing = next;
  redraw();
}
// Your ring: the cursor on one of your team buttons puts it on that Pokémon. null is your Pokémon on the field.
export function setOwnRing(index) {
  const next = index && !ownTeam()[index - 1]?.active ? index : null;
  if (next === app.ownRing) return;
  app.ownRing = next;
  redraw();
}
// Preview: which own Pokémon the move row and side panels describe. null = the active one.
export function setPreview(index) {
  const next = index && !ownTeam()[index - 1]?.active ? index : null;
  if (next === app.previewIndex) return;
  app.previewIndex = next;
  redraw();
}
// Tera button: the type name plus Showdown's Tera gem for that type, kept in the repository under public/tera. Selected and used states are drawn, not written:
// selected deepens the tint, and used (data-used) turns the button gray with the type struck through.
export function teraMarkup(type) {
  const gem =
    type && type !== 'Unknown'
      ? `<img class="tera-gem" src="./tera/Tera${encodeURIComponent(type)}.png" alt="" width="20" height="20">`
      : '';
  return `<span class="tera-type">${escape(type)}</span>${gem}`;
}
// The grayed buttons each move row holds now, as markup. They are written only when that markup changes.
const previewShown = new WeakMap();
// The part of the move row that follows the cursor: a benched Pokémon's moves, or their Pokémon's moves, in place of
// your active Pokémon's own, and the Tera button of whichever Pokémon the row describes. redraw() calls this.
// Their move row follows the battle while the cursor stays on their Pokémon (v1.52.1). The field learns of a move
// when its animation plays, which is seconds after the turn's lines arrived. Their Ninetales used Encore, the side
// panel listed Encore with ✅, and the move buttons still showed Encore with ❓ and "+2▶" until the cursor moved.
// Every step of the animation redraws, so the row reads differently as soon as the field knows. A row that reads the
// same is not written again, so a cursor on one of the four buttons stays on that button.
export function renderMovePreview() {
  const row = document.querySelector('#choices .moves');
  if (!row) return;
  // The roster button of the Pokémon whose moves the row shows: theirs under the cursor, your benched one under the
  // cursor, or your active one. The d-pad reads it to go from the move row back down to that button (controller.mjs).
  row.dataset.owner = app.foeMoveIndex
    ? `opponent-${app.foeMoveIndex}`
    : `switch-${app.previewIndex || ownTeam().findIndex(p => p.active) + 1 || 1}`;
  row.dataset.preview = String(!!app.previewIndex || !!app.foeMoveIndex);
  row.dataset.bench = String(!!app.previewIndex && !app.foeMoveIndex);
  // The Tera button follows the previewed Pokémon too, and returns to the active one's type (app.teraLabel).
  const previewed = app.previewIndex ? ownTeam()[app.previewIndex - 1] : null;
  // Once anyone on the team has Terastallized, the previewed Pokémon's Tera button is grayed out too.
  const teraUsed = teraSpent();
  let tera = app.teraLabel,
    buttons = '';
  if (app.foeMoveIndex) {
    const slot = app.arena?.opponents()[app.foeMoveIndex - 1];
    const foe = foeMoveSlots(slot, app.foeMoveOffset);
    app.foeMoveOffset = foe.before;
    // Locked into one move by its Choice item: its other moves take the darker gray of a locked row (data-out) until
    // it leaves the field. The cursor still reaches them and Y still opens their pages (Martin, 2026-12-07).
    const lock = foeLockedMove(slot);
    // The locked move itself is where the cursor lands coming up from their roster button (data-home, read by
    // navigate in controller.mjs), like the one move of yours that can be chosen on your side.
    const out = move =>
      !lock || !move ? '' : moveInformation(move.id).id === lock ? ' data-home="true"' : ' data-out="true"';
    tera = {
      html: teraMarkup(foe.teraType || 'Unknown'),
      type: foe.teraType || 'Unknown',
      disabled: true,
      used: 'false',
    };
    buttons = Array.from({length: 4}, (_, i) =>
      previewMoveButton(
        foe.moves[i],
        i,
        foe.moves[i]?.candidate ? 'Not selectable: possible move, not certain' : "Not selectable: opponent's move",
        `${foe.moves[i]?.candidate ? 'data-candidate="true"' : foe.moves[i] ? 'data-seen="true"' : ''}${out(foe.moves[i])}`,
        '',
        {before: i === 0 ? foe.before : 0, after: i === 3 ? foe.after : 0},
      ),
    ).join('');
  } else if (app.previewIndex) {
    if (previewed) {
      const type = previewed.terastallized || previewed.teraType || 'Unknown';
      tera = {
        html: teraMarkup(type),
        type,
        disabled: app.teraLabel ? app.teraLabel.disabled || teraUsed : teraUsed,
        used: String(teraUsed),
      };
    }
    // Bench preview: the focused Pokémon's four known moves, with effectiveness cues. The cursor can land on them,
    // but pressing one does nothing; only the active Pokémon's moves can be chosen.
    const moves = knownMoves('own', app.previewIndex);
    buttons = Array.from({length: 4}, (_, i) => {
      const move = moves[i];
      const pp = move?.current ? `${escape(move.current.pp ?? '—')} / ${escape(move.current.maxpp ?? '—')} PP` : '';
      return previewMoveButton(
        move,
        i,
        'Not selectable: this Pokémon is on the bench',
        move ? `data-cue="${escape(move.cue || '')}" title="${escape(move.label || '')}"` : '',
        pp,
      );
    }).join('');
  }
  if (tera) {
    setHtml($('tera'), tera.html);
    $('tera').dataset.type = tera.type;
    $('tera').disabled = tera.disabled;
    $('tera').dataset.used = tera.used;
  }
  if ((previewShown.get(row) || '') === buttons) return;
  previewShown.set(row, buttons);
  for (const el of row.querySelectorAll('.move-preview')) el.remove();
  row.insertAdjacentHTML('afterbegin', buttons);
}
// One grayed preview-move button, shared by own bench previews and foe previews.
// `hidden` is for their sliding row: the first button counts the moves hidden to its left (◀2) in front of its type, and
// the fourth counts the moves hidden to its right (+2▶) where a PP count would be.
function previewMoveButton(move, index, description, extra = '', pp = '', hidden = {before: 0, after: 0}) {
  if (!move)
    return `<button id="preview-move-${index + 1}" class="move-preview unknown-move" data-nav data-row="moves" aria-disabled="true" aria-label="Unknown move">—</button>`;
  const type = move.type || window.BattleMovedex[move.id]?.type || '';
  return `<button id="preview-move-${index + 1}" class="move-preview" data-nav data-row="moves" aria-disabled="true" data-type="${escape(type)}" ${extra} aria-description="${description}${hidden.before ? `. ${hidden.before} more to the left` : ''}${hidden.after ? `. ${hidden.after} more to the right` : ''}"><strong>${escape(move.name)}</strong><small>${hidden.before ? `<span class="more-mark" data-side="before">◀${hidden.before}</span>` : ''}<span class="move-type">${escape(type)}</span><span>${hidden.after ? `<span class="more-mark" data-side="after">+${hidden.after}▶</span>` : pp}</span></small></button>`;
}
