// The move row along the bottom: your moves, a benched Pokémon's previewed moves, their moves, and the Tera button.
import {availableChoices} from '../protocol.mjs';
import {certainMoves, knowsFourMoves} from '../possible-sets.mjs';
import {moveInformation} from '../information.mjs';
import {app} from '../app-state.js';
import {$, escape} from '../ui.js';
import {lastMovesByPokemon, doublesMode, sets, inferSets, teraSpent, ownTeam, knownMoves} from '../battle-state.js';
import {renderMatchup} from './side-panels.js';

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
export function focusFirstMove() {
  if (doublesMode()) {
    app.doublesView.focusHome();
    return;
  }
  setPreview(null);
  setFoeMovePreview(null);
  (
    document.querySelector('#choices .moves > button[id^="move-"]:not([hidden])') ||
    document.querySelector('#choices .moves > button:not([hidden])')
  )?.focus({preventScroll: true});
}
export function setFoeMovePreview(index) {
  if (index === app.foeMoveIndex) return;
  app.foeMoveIndex = index;
  app.foeMoveOffset = 0;
  renderMovePreview();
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
  renderMovePreview();
  $(`preview-move-${at}`)?.focus({preventScroll: true});
  return true;
}
export function setFoePreview(index) {
  const slot = index ? app.arena?.opponents()[index - 1] : null;
  const next = slot?.revealed && !slot.active ? index : null;
  if (next === app.foePreviewIndex) return;
  app.foePreviewIndex = next;
  renderMatchup();
}
// Preview: which own Pokémon the move row and side panels describe. null = the active one.
export function setPreview(index) {
  const next = index && !ownTeam()[index - 1]?.active ? index : null;
  if (next === app.previewIndex) return;
  app.previewIndex = next;
  renderMovePreview();
  renderMatchup();
}
// Bench preview: the focused Pokémon's four known moves, with effectiveness cues. The cursor can
// land on them, but pressing one does nothing; only the active Pokémon's moves can be chosen.
// Tera button: the type name plus Showdown's Tera gem for that type, kept in the repository under public/tera. Selected and used states are drawn, not written:
// selected deepens the tint, and used (data-used) turns the button gray with the type struck through.
export function teraMarkup(type) {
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
export function refreshFoeMoveRow() {
  if (doublesMode() || !app.foeMoveIndex || !document.querySelector('#choices .moves')) return;
  if (foeRowStamp(foeMoveSlots(app.arena?.opponents()[app.foeMoveIndex - 1], app.foeMoveOffset)) === foeRowShown)
    return;
  const focused = /^preview-move-\d$/.test(document.activeElement?.id || '') ? document.activeElement.id : '';
  renderMovePreview();
  if (focused) $(focused)?.focus({preventScroll: true});
}
export function renderMovePreview() {
  const row = document.querySelector('#choices .moves');
  if (!row) return;
  foeRowShown = '';
  for (const el of row.querySelectorAll('.move-preview')) el.remove();
  // The roster button of the Pokémon whose moves the row shows: theirs under the cursor, your benched one under the
  // cursor, or your active one. The d-pad reads it to go from the move row back down to that button (controller.mjs).
  row.dataset.owner = app.foeMoveIndex
    ? `opponent-${app.foeMoveIndex}`
    : `switch-${app.previewIndex || ownTeam().findIndex(p => p.active) + 1 || 1}`;
  row.dataset.preview = String(!!app.previewIndex);
  row.dataset.bench = String(!!app.previewIndex && !app.foeMoveIndex);
  // The Tera button follows the previewed Pokémon too, and returns to the active one's type.
  const previewed = app.previewIndex ? ownTeam()[app.previewIndex - 1] : null;
  // Once anyone on the team has Terastallized, the previewed Pokémon's Tera button is grayed out too.
  const teraUsed = teraSpent();
  if (app.foeMoveIndex) {
    const slot = app.arena?.opponents()[app.foeMoveIndex - 1];
    const foe = foeMoveSlots(slot, app.foeMoveOffset);
    app.foeMoveOffset = foe.before;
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
    $('tera').disabled = app.teraLabel ? app.teraLabel.disabled || teraUsed : teraUsed;
    $('tera').dataset.used = String(teraUsed);
  } else if (app.teraLabel) {
    $('tera').innerHTML = app.teraLabel.html;
    $('tera').dataset.type = app.teraLabel.type;
    $('tera').disabled = app.teraLabel.disabled;
    $('tera').dataset.used = app.teraLabel.used;
  }
  if (!app.previewIndex) return;
  const moves = knownMoves('own', app.previewIndex);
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
// One grayed preview-move button, shared by own bench previews and foe previews.
// `hidden` is for their sliding row: the first button counts the moves hidden to its left (◀2) in front of its type, and
// the fourth counts the moves hidden to its right (+2▶) where a PP count would be.
function previewMoveButton(move, index, description, extra = '', pp = '', hidden = {before: 0, after: 0}) {
  if (!move)
    return `<button id="preview-move-${index + 1}" class="move-preview unknown-move" data-nav data-row="moves" aria-disabled="true" aria-label="Unknown move">—</button>`;
  const type = move.type || window.BattleMovedex[move.id]?.type || '';
  return `<button id="preview-move-${index + 1}" class="move-preview" data-nav data-row="moves" aria-disabled="true" data-type="${escape(type)}" ${extra} aria-description="${description}${hidden.before ? `. ${hidden.before} more to the left` : ''}${hidden.after ? `. ${hidden.after} more to the right` : ''}"><strong>${escape(move.name)}</strong><small>${hidden.before ? `<span class="more-mark" data-side="before">◀${hidden.before}</span>` : ''}<span class="move-type">${escape(type)}</span><span>${hidden.after ? `<span class="more-mark" data-side="after">+${hidden.after}▶</span>` : pp}</span></small></button>`;
}
