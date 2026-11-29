// The battle controls for a doubles (VGC) battle. main.js hands a doubles room to this file and keeps drawing a
// Gen 9 Random Battle itself, so nothing here runs during a random battle.
// The controls use the same elements as a random battle, in the same places: four cells in the move row, the cell
// where Tera sits (Mega here, Start at team preview), and one team row at a time with the two bumpers to flip it.
// What differs is what the four cells hold:
//   team preview      the Pokémon picked so far, in order; the first two lead
//   a move            the moves of the Pokémon that is choosing (left one first, marked with a ring on its roster button)
//   a target          one cell per place a move can land: foe on the left, foe on the right, your partner, the user
//   anything else     that Pokémon's moves, locked
import {escapeHtml as escape, itemIcon, regionalForm} from './info-components.mjs';
import {effectName} from './information.mjs';
import {startChoice, currentStep, slotMoves, pickMove, toggleMega, targetCells, pickTarget, pickSwitch, pickTeam, stepBack, isComplete,
  choiceLine, switchTargets, sentParts, standing} from './doubles.mjs';

const $ = id => document.getElementById(id);
const btn = (id, label, row, disabled = false, extra = '') => `<button id="${id}" data-nav data-row="${row}" ${disabled ? 'disabled' : ''} ${extra}>${label}</button>`;
const nameTag = name => { const form = regionalForm(name); return `<span class="mon-name">${escape(form.base)}</span>${form.region ? `<small class="form-tag">${escape(form.region.toUpperCase())}</small>` : ''}`; };
const isFainted = pokemon => /\bfnt\b/.test(pokemon?.condition || '');
const speciesOf = pokemon => pokemon?.details?.split(',')[0] || '';

// ctx comes from main.js: state() is the session's state, ownTeam() the own team in the order first seen (each with
// serverIndex, its place in the latest request), and showInfo opens a move or Pokémon page.
export function createDoublesView(ctx) {
  const {session, arena, modal} = ctx;
  let builder = null;        // the choice being built for the current request (doubles.mjs)
  let shownSide = 'own';     // the team row that shows
  let preview = null;        // {side, index}: the roster Pokémon under the cursor whose moves fill the move row
  let rowMoves = [];         // the moves the move row shows right now, for the move page
  let rowTargets = null;     // the target cells the move row shows right now
  let landed = '';           // the request the cursor has been placed for, so a redraw never moves it again
  const lastMoves = new Map(); // each own Pokémon's last move list from a request, by ident, with PP as of then

  const state = () => ctx.state();
  const request = () => state().request;
  const choicesOff = () => { const current = state(); return !current.authenticated || current.recovering || current.ended || !current.request; };
  function sync() {
    const current = request();
    if (!current) { builder = null; return; }
    if (builder?.request !== current) builder = startChoice(current);
    for (const [slot, active] of (current.active || []).entries()) {
      const ident = current.side?.pokemon?.[slot]?.ident;
      if (ident && active?.moves?.length) lastMoves.set(ident, active.moves);
    }
  }
  const step = () => builder && !choicesOff() && !state().pending ? currentStep(builder) : {kind: 'wait'};
  // The own Pokémon in the request's slot (0 = left, 1 = right), as the stable team entry.
  const ownAt = slot => ctx.ownTeam().find(pokemon => pokemon.serverIndex === slot + 1);
  const stableIndex = serverIndex => ctx.ownTeam().findIndex(pokemon => pokemon.serverIndex === serverIndex) + 1;
  const atPreview = () => !!request()?.teamPreview;

  // Your row: the left active Pokémon, the right one, then the bench, then the fainted. At team preview: team order.
  function ownRoster() {
    const entries = ctx.ownTeam().map((pokemon, at) => ({pokemon, index: at + 1}));
    if (atPreview()) return entries.sort((first, second) => first.pokemon.serverIndex - second.pokemon.serverIndex);
    const group = entry => entry.pokemon.active ? 0 : arena.ownHealth(entry.pokemon).fainted ? 2 : 1;
    return entries.sort((first, second) => group(first) - group(second) || (first.pokemon.active ? first.pokemon.serverIndex - second.pokemon.serverIndex : first.index - second.index));
  }
  // Their row: the foe on the left, the foe on the right, then the rest that can still come in, the fainted, and
  // last the ones that stayed home.
  function foeRoster() {
    const group = slot => slot.position === 'left' ? 0 : slot.position === 'right' ? 1 : slot.home ? 4 : slot.fainted ? 3 : 2;
    return [...arena.opponentsPlain()].sort((first, second) => group(first) - group(second) || first.index - second.index);
  }

  function rosterButton(side, slot) {
    const id = `${side === 'own' ? 'switch' : 'opponent'}-${slot.index}`;
    const icon = slot.revealed ? `<span class="picon" aria-hidden="true" style="${escape(arena.icon(slot.name))}"></span>` : '<span class="unknown-pokemon" aria-hidden="true">?</span>';
    const status = slot.revealed && !slot.fainted ? (slot.status || '').toUpperCase() : '';
    const held = slot.item ? itemIcon(slot.item, 'item-icon roster-item') : '';
    const details = slot.ability || held ? `<span class="roster-details" aria-hidden="true"><small class="roster-ability">${escape(slot.ability || '')}</small><span class="roster-held">${held}</span></span>` : '';
    const bar = slot.percent != null ? `<span class="team-hp" aria-hidden="true" data-health="${slot.percent <= 20 ? 'critical' : slot.percent <= 50 ? 'low' : 'healthy'}"><span style="width:${slot.percent}%"></span></span>` : '';
    const badge = slot.pick ? `<span class="pick-badge" aria-hidden="true">${slot.pick}</span>` : '';
    const spoken = !slot.revealed ? `Slot ${slot.index}` : slot.fainted ? 'Fainted' : `${slot.active ? 'On the field, ' : ''}${slot.health || ''}`;
    return btn(id, `${icon}<strong>${slot.revealed ? nameTag(slot.name) : '<span class="mon-name">Unknown</span>'}${status ? `<small class="status-tag">${escape(status)}</small>` : ''}</strong>${details}${bar}${badge}`, `team-${side === 'own' ? 'own' : 'opponent'}`, false,
      `data-unavailable="${!slot.usable}" data-chosen="${!!slot.chosen}" data-fainted="${!!slot.fainted}" data-active="${!!slot.active}" data-turn="${!!slot.turn}" data-home="${!!slot.home}" data-cue="" aria-label="${side === 'opponent' ? `Opponent slot ${slot.index}, ` : ''}${escape(slot.name || 'Unknown')}, ${escape(spoken)}.${slot.pick ? ` Picked ${slot.pick}.` : ''}${slot.usable ? side === 'own' && atPreview() ? ' Pick or unpick' : ' Switch Pokémon' : ''}"`);
  }
  function drawRosters() {
    if (!$('roster')) return;
    const focusId = document.activeElement?.id;
    const now = step(), current = state();
    const switchable = builder && (now.kind === 'move' || now.kind === 'switch') ? switchTargets(builder) : [];
    // The Pokémon chosen to come in is shaded until the server answers, as in a random battle.
    const sentSwitches = current.pending ? sentParts(current.sent).map(part => Number(part.match(/^switch (\d+)$/)?.[1])).filter(Boolean) : [];
    const previewing = atPreview();
    $('roster').innerHTML = ownRoster().map(({pokemon, index}) => {
      const shown = arena.ownHealth(pokemon), slot = pokemon.serverIndex - 1;
      const active = !previewing && arena.ownActive(pokemon);
      return rosterButton('own', {index, name: speciesOf(pokemon), revealed: true, fainted: shown.fainted, active,
        ability: effectName('abilities', pokemon.ability || pokemon.baseAbility) || '', item: pokemon.item || '',
        percent: shown.percent, health: shown.fainted ? 'Fainted' : shown.condition, status: shown.condition.match(/ (\w{3})$/)?.[1] || '',
        usable: now.kind === 'team' || switchable.includes(pokemon.serverIndex), chosen: sentSwitches.includes(pokemon.serverIndex),
        // The ring marks whose turn it is to choose: the slot picking a move or a target, or the slot being replaced.
        turn: (now.kind === 'move' || now.kind === 'target' || now.kind === 'switch') && now.slot === slot && !!pokemon.active,
        pick: previewing && builder ? builder.team.indexOf(pokemon.serverIndex) + 1 : 0});
    }).join('');
    $('opponent-roster').innerHTML = foeRoster().map(slot => rosterButton('opponent', {...slot, usable: false})).join('');
    for (const {pokemon, index} of ownRoster()) $(`switch-${index}`).onclick = () => pressOwn(pokemon.serverIndex);
    if (!modal.open && focusId) $(focusId)?.focus({preventScroll: true});
  }

  const moveType = id => window.BattleMovedex?.[id]?.type || '';
  const moveName = id => window.BattleMovedex?.[id]?.name || id;
  const moveButton = (move, options = {}) => btn(`move-${move.index}`, `<strong>${escape(move.move || moveName(move.id))}</strong><small><span class="move-type">${escape(moveType(move.id))}</span><span>${escape(move.pp ?? '—')} / ${escape(move.maxpp ?? '—')} PP</span></small>`, 'moves',
    !!options.disabled, `data-type="${escape(moveType(move.id))}" data-locked="${!!options.locked}" data-chosen="${!!options.chosen}" aria-description="Y or I for move information"`);
  // A grayed cell that only shows something, like a bench Pokémon's move in a random battle.
  const shownCell = (id, label, extra = '') => `<button id="${id}" class="move-preview${label ? '' : ' unknown-move'}" data-nav data-row="moves" aria-disabled="true" ${extra}>${label || '—'}</button>`;
  const previewMove = (move, at) => move ? shownCell(`preview-move-${at + 1}`, `<strong>${escape(move.move || move.name || moveName(move.id))}</strong><small><span class="move-type">${escape(moveType(move.id))}</span><span>${move.pp != null ? `${escape(move.pp)} / ${escape(move.maxpp ?? '—')} PP` : ''}</span></small>`, `data-type="${escape(moveType(move.id))}" aria-description="Not selectable"`)
    : shownCell(`preview-move-${at + 1}`, '', 'aria-label="Unknown move"');
  // The move list last known for an own Pokémon: from a request, or its move names with PP unknown.
  const knownMoves = pokemon => (lastMoves.get(pokemon?.ident) || (pokemon?.moves || []).map(id => ({id, move: moveName(id)}))).map((move, at) => ({...move, index: at + 1}));
  const fourCells = (cells, fill) => [...cells, ...Array.from({length: Math.max(0, 4 - cells.length)}, (_, at) => fill(cells.length + at))].slice(0, 4).join('');

  // Who stands where, for the target cells: {foeLeft, foeRight, partner, self}, each {name, side, index} or null.
  function field(slot) {
    // Their side is read from the battle's messages, which are ahead of the animation. It is drawn mirrored: their
    // second slot is on the left and their first on the right.
    const [first, second] = standing(arena.lines(), request()?.side?.id === 'p2' ? 'p1' : 'p2');
    const foe = stood => { if (!stood) return null; const client = arena.foeBySpecies(stood.species); return {name: stood.species, side: 'opponent', index: client ? arena.battle.farSide.pokemon.indexOf(client) + 1 : 0, client}; };
    const own = at => { const pokemon = ownAt(at); return pokemon && !isFainted(pokemon) && pokemon.active ? {name: speciesOf(pokemon), side: 'own', index: stableIndex(pokemon.serverIndex)} : null; };
    return {foeLeft: foe(second), foeRight: foe(first), partner: own(1 - slot), self: own(slot)};
  }
  const CELL_WORDS = {foeLeft: 'Foe', foeRight: 'Foe', partner: 'Partner', self: 'Itself'};
  function targetRow(now) {
    const who = field(now.slot), occupied = {foeLeft: !!who.foeLeft, foeRight: !!who.foeRight, partner: !!who.partner};
    const targets = targetCells(builder, occupied), move = slotMoves(builder, now.slot)[now.move - 1];
    const user = ownAt(now.slot);
    rowTargets = {targets, who, occupied, move};
    // A target cell is laid out like a move cell: a name on top, two small words underneath. Same size, same place.
    const label = cells => `<strong>${cells.map(cell => who[cell] ? nameTag(who[cell].name) : '<span class="mon-name">—</span>').join('<span class="target-plus" aria-hidden="true"> + </span>')}</strong>`;
    const words = cells => cells.length === 1 ? CELL_WORDS[cells[0]] : cells.length === 4 ? 'Everyone' : cells.includes('self') ? 'Your side' : cells.includes('partner') ? 'All others' : 'Both foes';
    const cellButton = (at, cells, enabled, cue = '') => `<button id="target-${at + 1}" class="target-cell" data-nav data-row="moves" ${enabled ? '' : 'disabled'} data-cue="${cue}" data-cells="${cells.join(' ')}" style="grid-column:span ${cells.length}" aria-label="${escape(move.move)} on ${escape(cells.map(cell => who[cell]?.name || 'nobody').join(' and '))}">${label(cells)}<small><span>${escape(words(cells))}</span><span>${escape(move.move)}</span></small></button>`;
    // A move that hits several places is one button over those cells; the cells it does not reach stay, switched off.
    if (targets.group) {
      const hit = targets.cells.filter(entry => entry.hit).map(entry => entry.cell), first = targets.cells.findIndex(entry => entry.hit);
      return targets.cells.flatMap((entry, at) => entry.hit ? at === first ? [cellButton(at, hit, true)] : [] : [cellButton(at, [entry.cell], false)]).join('');
    }
    // One target: each foe's cell carries the move's effectiveness against that foe.
    return targets.cells.map((entry, at) => {
      const foe = entry.cell.startsWith('foe') ? who[entry.cell] : null;
      const cue = entry.enabled && foe?.client && user ? arena.targetHint(user.serverIndex, move.id, foe.client).cue || '' : '';
      return cellButton(at, [entry.cell], entry.enabled, cue);
    }).join('');
  }

  // The move row's four cells for the state the battle is in.
  function rowCells(now) {
    rowMoves = []; rowTargets = null;
    const current = state(), team = request()?.side?.pokemon || [];
    if (preview && now.kind !== 'team' && !atPreview()) {
      const moves = preview.side === 'own' ? knownMoves(ctx.ownTeam()[preview.index - 1]) : (arena.opponentsPlain().find(slot => slot.index === preview.index)?.moves || []).map((move, at) => ({...move, index: at + 1}));
      rowMoves = moves;
      return {kind: 'preview', html: fourCells(moves.slice(0, 4).map(previewMove), at => previewMove(null, at))};
    }
    // Team preview keeps showing the picks after Start is pressed, until the battle begins.
    if (now.kind === 'team' || atPreview() && builder) {
      const picks = builder.team.map(index => team[index - 1]);
      return {kind: 'team', html: fourCells(picks.map((pokemon, at) => shownCell(`pick-${at + 1}`, `<strong>${nameTag(speciesOf(pokemon))}</strong><small><span>${at < 2 ? 'Lead' : 'Back'}</span><span>${at + 1}</span></small>`, `data-picked="true" aria-label="Pick ${at + 1}: ${escape(speciesOf(pokemon))}"`)),
        at => shownCell(`pick-${at + 1}`, '', `aria-label="Pick ${at + 1}: nobody yet"`))};
    }
    if (now.kind === 'target') return {kind: 'target', html: targetRow(now)};
    if (now.kind === 'move') {
      rowMoves = slotMoves(builder, now.slot);
      return {kind: 'move', html: fourCells(rowMoves.map(move => moveButton(move, {disabled: !move.enabled})), at => previewMove(null, at))};
    }
    // Locked: the moves of the slot being replaced, or of the first own Pokémon on the field, with the sent move shaded.
    const sent = current.pending ? sentParts(current.sent) : [];
    const slot = now.kind === 'switch' ? now.slot : Math.max(0, [0, 1].findIndex(at => team[at]?.active && !isFainted(team[at]) && /^move /.test(sent[at] || 'move ')));
    const pokemon = team[slot] || ownAt(slot) || ctx.ownTeam().find(entry => entry.active);
    rowMoves = knownMoves(pokemon);
    const chosen = Number(sent[slot]?.match(/^move (\d+)/)?.[1]) || 0;
    return {kind: 'locked', html: fourCells(rowMoves.slice(0, 4).map(move => moveButton(move, {locked: true, chosen: move.index === chosen})), at => previewMove(null, at))};
  }

  function drawRow() {
    const row = document.querySelector('#choices .moves');
    if (!row) return;
    const now = step(), cells = rowCells(now), tera = $('tera');
    const focusId = document.activeElement?.id, inRow = !!document.activeElement?.closest?.('#choices .moves');
    $('action-slots').append(tera);
    row.innerHTML = cells.html; row.dataset.step = cells.kind; row.dataset.preview = String(cells.kind === 'preview'); row.dataset.bench = 'false';
    row.append(tera);
    // The fifth cell is where Tera sits in a random battle. Here it is Mega Evolution, and Start at team preview.
    const start = now.kind === 'team' || atPreview();
    tera.hidden = false; tera.dataset.type = ''; tera.dataset.used = 'false';
    tera.innerHTML = `<span class="tera-type">${start ? 'Start' : 'Mega'}</span>`;
    tera.disabled = start ? !(now.kind === 'team' && now.complete) : !(now.kind === 'move' && now.canMega && cells.kind === 'move');
    tera.setAttribute('aria-pressed', String(!start && (now.kind === 'move' || now.kind === 'target') && !!now.mega));
    tera.title = start ? 'Start the battle with the picked Pokémon' : 'Mega Evolve with this Pokémon’s next move';
    tera.onclick = () => start ? send() : act(() => { builder = toggleMega(builder); });
    for (const move of cells.kind === 'move' ? rowMoves : []) $(`move-${move.index}`).onclick = () => act(() => { builder = pickMove(builder, move.index); }, 'row');
    if (cells.kind === 'target') for (const cell of row.querySelectorAll('.target-cell:not(:disabled)')) {
      cell.onclick = () => act(() => { builder = pickTarget(builder, cell.dataset.cells.split(' ')[0], rowTargets.occupied); }, 'row');
    }
    if (inRow && !modal.open) ($(focusId) && !$(focusId).disabled ? $(focusId) : firstInRow())?.focus({preventScroll: true});
  }
  const firstInRow = () => document.querySelector('#choices .moves > button:not(:disabled):not(.move-preview):not(#tera)') || document.querySelector('#choices .moves > button:not(:disabled):not(#tera)') || document.querySelector('#choices .moves > button:not(:disabled)');

  // One press of A on something in the row or the roster. `then` says where the cursor goes after the redraw.
  function act(change, then = '') {
    ctx.safe(() => {
      if (choicesOff() || state().pending) return;
      change();
      if (builder.kind !== 'team' && isComplete(builder)) { send(); return; }
      preview = null;
      const now = step(), goHome = () => { if (shownSide !== 'own') showTeam('own'); else focusHome(); };
      drawRow();
      // After a move, a target or a switch the cursor goes home. Home is in the move row, and the cursor moves there
      // before the team rows are drawn again: drawn first, they would put the cursor back on the roster button that
      // was just pressed, and the row would show that Pokémon's moves. When the next thing to choose is a second
      // replacement, home is the next Pokémon that can be sent in, which only the redrawn team row knows.
      if (then === 'row' && now.kind !== 'switch') goHome();
      drawRosters();
      if (then === 'row' && now.kind === 'switch') goHome();
      if (now.kind === 'team' && now.complete) $('tera').focus({preventScroll: true});
    });
  }
  function send() {
    ctx.safe(() => {
      if (!builder || !isComplete(builder)) return;
      session.chooseLine(choiceLine(builder));
      // The row now shows the sent moves, locked; the cursor waits on its first cell.
      if (!modal.open) { if (shownSide !== 'own') showTeam('own'); else firstInRow()?.focus({preventScroll: true}); }
    });
  }
  // A on one of your roster buttons: pick it at team preview, otherwise send it in for the slot that is choosing.
  function pressOwn(serverIndex) {
    const now = step();
    if (now.kind === 'team') act(() => { builder = pickTeam(builder, serverIndex); });
    else if ((now.kind === 'move' || now.kind === 'switch') && switchTargets(builder).includes(serverIndex)) act(() => { builder = pickSwitch(builder, serverIndex); }, 'row');
  }

  function showTeam(side) {
    shownSide = side;
    for (const row of document.querySelectorAll('.team-row')) row.hidden = row.dataset.side !== side;
    if (side === 'own' && !modal.open) focusHome();
    else (document.querySelector('#opponent-roster [data-active="true"]') || document.querySelector('#opponent-roster button'))?.focus({preventScroll: true});
    arena.resize();
  }
  // Home is the first thing that can be pressed in the move row; at team preview it is your first Pokémon.
  function focusHome() {
    if (preview) { preview = null; drawRow(); }
    const now = step();
    (now.kind === 'team' ? now.complete ? $('tera') : document.querySelector('#roster button')
      : now.kind === 'switch' ? document.querySelector('#roster button[data-unavailable="false"]') || firstInRow() : firstInRow())?.focus({preventScroll: true});
  }
  // B. A sent choice is taken back. Otherwise, with the cursor in the move row, one step is undone: the picked move,
  // then the left Pokémon's choice, and at team preview the last Pokémon picked. From a team row B only goes home.
  function cancel() {
    const current = state();
    if (current.pending) { ctx.safe(() => { session.undo(); builder = request() ? startChoice(request()) : null; }); draw(); }
    else if (builder && !choicesOff() && (document.activeElement?.closest?.('#choices .moves') || atPreview())) { builder = stepBack(builder); preview = null; drawRow(); drawRosters(); }
    if (shownSide !== 'own') showTeam('own'); else focusHome();
  }
  // Y. The page of the move or Pokémon under the cursor. On a target cell it is that Pokémon's page.
  function info() {
    const id = document.activeElement?.id || '';
    const slot = id.match(/^(switch|opponent)-(\d+)$/);
    if (slot) { ctx.showInfo({kind: 'pokemon', side: slot[1] === 'switch' ? 'own' : 'opponent', index: Number(slot[2])}); return; }
    const moveAt = Number(id.match(/^(?:preview-)?move-(\d+)$/)?.[1]);
    const move = rowMoves[moveAt - 1];
    if (move?.id) { ctx.showInfo({kind: 'move', id: move.id, moves: rowMoves.filter(shown => shown.id).map(shown => shown.id)}); return; }
    if (/^target-\d$/.test(id) && rowTargets) {
      const cells = document.activeElement.dataset.cells.split(' '), who = rowTargets.who[cells[0]];
      if (cells.length === 1 && who?.index) ctx.showInfo({kind: 'pokemon', side: who.side, index: who.index});
      else ctx.showInfo({kind: 'move', id: rowTargets.move.id, moves: [rowTargets.move.id]});
      return;
    }
    const pick = Number(id.match(/^pick-(\d)$/)?.[1]);
    const picked = pick && builder?.kind === 'team' ? builder.team[pick - 1] : 0;
    if (picked) ctx.showInfo({kind: 'pokemon', side: 'own', index: stableIndex(picked)});
  }
  // The request's own entry for a move of an active own Pokémon, for the PP on the move page.
  const moveEntry = id => (request()?.active || []).flatMap(active => active?.moves || []).find(move => move.id === id);

  // The cursor on a roster button shows that Pokémon's moves in the move row, as in a random battle. The Pokémon
  // that is choosing right now keeps its real, selectable moves.
  document.addEventListener('focusin', event => {
    if (!ctx.active() || modal.open) return;
    const id = event.target.id || '', slot = id.match(/^(switch|opponent)-(\d+)$/);
    let next = preview;
    if (slot) {
      const side = slot[1] === 'switch' ? 'own' : 'opponent', index = Number(slot[2]), now = step();
      const choosing = side === 'own' && (now.kind === 'move' || now.kind === 'target') && ownAt(now.slot) && stableIndex(now.slot + 1) === index;
      next = choosing || now.kind === 'team' ? null : {side, index};
    } else if (event.target.closest('#choices .moves') && !event.target.classList.contains('move-preview')) next = null;
    if (JSON.stringify(next) === JSON.stringify(preview)) return;
    preview = next; drawRow();
  });

  // The whole control panel. main.js calls this from render() whenever the room is a doubles battle.
  function draw(focusId = '') {
    sync();
    const current = state(), now = step();
    const disabled = choicesOff();
    $('choices').dataset.pending = String(!!current.pending);
    $('choices').dataset.waiting = String(!disabled && !!current.request?.wait);
    $('undo').hidden = true;
    $('undo').disabled = !(current.pending && current.request && !current.request.noCancel && current.authenticated && !current.recovering && !current.ended);
    $('undo').onclick = () => cancel();
    $('action-slots').append($('tera'), $('undo'));
    const endControls = current.ended ? ctx.replayRow() : '';
    $('choices').innerHTML = `${endControls}<div class="moves" data-doubles="true" role="group" aria-label="Moves"></div>
    <div class="team-row" data-side="own" ${shownSide === 'own' ? '' : 'hidden'}><span class="team-label">You</span><div id="roster" class="team" role="group" aria-label="Your Pokémon"></div></div>
    <div class="team-row" data-side="opponent" ${shownSide === 'opponent' ? '' : 'hidden'}><span class="team-label">Foe</span><div id="opponent-roster" class="team" role="group" aria-label="Opponent’s Pokémon"></div></div>`;
    drawRow(); drawRosters();
    if (endControls) ctx.wireReplayRow();
    // A new request puts the cursor on the first thing to press, once, unless a view is open or the cursor sits on a
    // team row by choice (looking at the opponent while the turn starts).
    const key = `${current.room}|${current.request?.rqid}`;
    if (key !== landed && !modal.open && ['team', 'move', 'switch'].includes(now.kind)) {
      const first = !landed.startsWith(`${current.room}|`);
      landed = key;
      if (first || !/^(switch|opponent)-\d+$/.test(focusId)) { if (shownSide !== 'own') showTeam('own'); else focusHome(); }
    }
  }
  // The renderer plays a turn's messages over a few seconds. The team rows follow it (HP bars, who is on the field),
  // and so do the target cells, which name who stands where.
  function refresh() {
    if (!$('roster')) return;
    drawRosters();
    if (document.querySelector('#choices .moves')?.dataset.step === 'target') drawRow();
  }
  function reset() { builder = null; preview = null; shownSide = 'own'; landed = ''; lastMoves.clear(); }
  return {draw, refresh, reset, showTeam, focusHome, cancel, info, moveEntry};
}
