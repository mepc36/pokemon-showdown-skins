// The battle controls for a doubles (VGC) battle. The views hand a doubles room to this file and keep drawing a
// Gen 9 Random Battle themselves, so nothing here runs during a random battle.
// The controls use the same elements as a random battle, in the same places: four cells in the move row, the cell
// where Tera sits (Mega here), and one team row at a time with the two bumpers to flip it.
// What differs is what the four cells hold:
//   team preview      nothing: the move row is not drawn, and Start is the last cell of your team row
//   a move            the moves of the Pokémon that is choosing (left one first; its roster button has the pressed look)
//   a target          the move row and the team row make room for the target buttons: their two Pokémon in a row on
//                     top, your two in a row underneath, and only the ones the move can land on
//   anything else     that Pokémon's moves, locked
import {escapeHtml as escape, itemIcon, regionalForm} from './info-components.mjs';
import {effectName} from './information.mjs';
import championsData from './champions-moves.json';
import {orderTheirMoves, stabTypes} from './move-order.mjs';
import {holds, setHtml} from './ui.js';
import {
  startChoice,
  currentStep,
  slotMoves,
  pickMove,
  toggleMega,
  targetCells,
  pickTarget,
  pickSwitch,
  pickTeam,
  stepBack,
  isComplete,
  choiceLine,
  switchTargets,
  sentParts,
  standing,
  megaState,
  lockedChoices,
} from './doubles.mjs';

const $ = id => document.getElementById(id);
const btn = (id, label, row, disabled = false, extra = '') =>
  `<button id="${id}" data-nav data-row="${row}" ${disabled ? 'disabled' : ''} ${extra}>${label}</button>`;
const nameTag = name => {
  const form = regionalForm(name);
  return `<span class="mon-name">${escape(form.base)}</span>${form.region ? `<small class="form-tag">${escape(form.region.toUpperCase())}</small>` : ''}`;
};
const isFainted = pokemon => /\bfnt\b/.test(pokemon?.condition || '');
const speciesOf = pokemon => pokemon?.details?.split(',')[0] || '';

// ctx comes from main.js: state() is the session's state, ownTeam() the own team in the order first seen (each with
// serverIndex, its place in the latest request), showInfo opens a move or Pokémon page, and redraw() is the one
// function that draws the battle view (views/battle-screen.js).
//
// How a button changes what the view shows (v1.70.1; Martin, 2026-12-18): it changes what this file knows (the choice
// being built, the team row that shows, the previewed Pokémon), says where the cursor goes (`wish`), and calls
// ctx.redraw(). redraw() calls draw() below, which is the only caller of drawRow() and drawRosters() and the only
// place that moves the cursor for a button. test/redraw.test.mjs fails when another function here draws a part.
// Before, a button called drawRow(), drawRosters() and the side panels' function itself, in an order that placed the
// cursor; draw() keeps that order.
export function createDoublesView(ctx) {
  const {session, arena, modal} = ctx;
  let builder = null; // the choice being built for the current request (doubles.mjs)
  let shownSide = 'own'; // the team row that shows
  let preview = null; // {side, index}: the roster Pokémon under the cursor whose moves fill the move row
  // The two rings (v1.78.0; Martin, 2026-12-21: "is there a way we can have two cursors? one for my own side, one for
  // their side, to really make comparisons easier?"). The side panels compare your ringed Pokémon with their ringed
  // Pokémon, and nothing else decides the pair (matchup). The d-pad moves one ring at a time: the cursor on a button
  // of your team row puts your ring there, and the cursor on a button of their team row, or on one of their
  // Pokémon among a move's targets, puts their ring there. Each ring stays where it was left when the other team's
  // row shows.
  //   ownRing   the place in your team (1 to 6) of your ringed Pokémon; 0 is the Pokémon that is choosing, or your
  //             first Pokémon on the field when nobody is choosing. It goes back to 0 when the Pokémon that is
  //             choosing changes: after a move, a target or a switch is picked, and when a new turn asks for a choice.
  //   foeRing   the number of their ringed Pokémon among their six; 0 is their left Pokémon, or their right one
  //             when the left place is empty. It stays across turns until the cursor moves it. A new turn takes it
  //             off a Pokémon that has fainted or that they did not bring (restRings).
  // The bottom right trigger (ZR) puts both rings back to 0 (rest) at once (v1.95.0, as in v1.83.0 to v1.88.0; rest
  // below). In v1.89.0 to v1.94.0 B did that, one ring a press, and in v1.81.0 and v1.82.0 going back to your own row
  // did.
  // At team preview both rings work the same way (v1.79.0); at rest they are on the first Pokémon of each team.
  // A random battle has the same two rings (app.ownRing and app.foeRing in app-state.js).
  let ownRing = 0,
    foeRing = 0;
  let rowMoves = []; // the moves the move row shows right now, for the move page
  let rowOwner = null; // {side, index}: whose moves those are when the row previews a roster Pokémon, for the PP on the move page
  let rowSlot = -1; // the request's slot (0 = left, 1 = right) of your Pokémon whose moves the row shows; -1 for a previewed Pokémon
  let rowTargets = null; // the target cells the move row shows right now
  let aimedId = ''; // the target button the cursor was last on, for the side panels while a view is open over it
  // Where the cursor goes at the next draw, as a button asked: 'home' (see placeHome), 'foe' (their Pokémon on the
  // field, in their team row), or '' to leave it where it is. draw() reads it once.
  let wish = '';
  let landed = ''; // the request the cursor has been placed for, so a redraw never moves it again
  let landedAtPreview = false; // that request was team preview
  const lastMoves = new Map(); // each own Pokémon's last move list from a request, by ident, with PP as of then

  const state = () => ctx.state();
  const request = () => state().request;
  const choicesOff = () => {
    const current = state();
    return !current.authenticated || current.recovering || current.ended || !current.request;
  };
  function sync() {
    const current = request();
    if (!current) {
      builder = null;
      return;
    }
    if (builder?.request !== current) {
      restRings(!!builder?.request?.teamPreview && !current.teamPreview);
      builder = startChoice(current);
    }
    note(current);
  }
  // Keeps each of your Pokémon's move list from one request. sync() calls it with the request in force, and a saved
  // battle that is played again hands it every request the battle had (saved-battle.js).
  function note(current) {
    for (const [slot, active] of (current?.active || []).entries()) {
      const ident = current.side?.pokemon?.[slot]?.ident;
      if (ident && active?.moves?.length) lastMoves.set(ident, active.moves);
    }
  }
  const step = () => (builder && !choicesOff() && !state().pending ? currentStep(builder) : {kind: 'wait'});
  // The own Pokémon in the request's slot (0 = left, 1 = right), as the stable team entry.
  const ownAt = slot => ctx.ownTeam().find(pokemon => pokemon.serverIndex === slot + 1);
  // Their team row is shown while a move's target is being picked (v1.75.0; Martin, 2026-12-21: "when i flip from
  // target selection to their side and back, we should still show target selection. right now when doing so it
  // resets to move selection"). The target buttons lie over both team rows, so they are put away while their row
  // shows. The picked move stays picked, and the bumper back, or B, shows the target buttons again with the cursor on
  // the target it was on. Before, the bumper to their row took the picked move back.
  const lookingAway = now => now.kind === 'target' && shownSide === 'opponent';
  const stableIndex = serverIndex => ctx.ownTeam().findIndex(pokemon => pokemon.serverIndex === serverIndex) + 1;
  const atPreview = () => !!request()?.teamPreview;

  // Your row: the left active Pokémon, the right one, then the bench, then the fainted. At team preview: team order.
  function ownRoster() {
    const entries = ctx.ownTeam().map((pokemon, at) => ({pokemon, index: at + 1}));
    if (atPreview()) return entries.sort((first, second) => first.pokemon.serverIndex - second.pokemon.serverIndex);
    const group = entry => (entry.pokemon.active ? 0 : arena.ownHealth(entry.pokemon).fainted ? 2 : 1);
    return entries.sort(
      (first, second) =>
        group(first) - group(second) ||
        (first.pokemon.active ? first.pokemon.serverIndex - second.pokemon.serverIndex : first.index - second.index),
    );
  }
  // Their row: the foe on the left, the foe on the right, then the rest that can still come in, then the fainted.
  // One that stayed home has no button (v1.91.0; Martin, 2026-12-27: "as soon. as we know all 4 get rid of the roster
  // btns for the 2 mons they didnt bring"). Who stayed home is known once all they brought have been seen
  // (opponentsPlain in renderer.js), so until then every one of their six has its button. Before, the ones that
  // stayed home stood last in the row, gray.
  function foeRoster() {
    const group = slot => (slot.position === 'left' ? 0 : slot.position === 'right' ? 1 : slot.fainted ? 3 : 2);
    return arena
      .opponentsPlain()
      .filter(slot => !slot.home)
      .sort((first, second) => group(first) - group(second) || first.index - second.index);
  }

  function rosterButton(side, slot) {
    const id = `${side === 'own' ? 'switch' : 'opponent'}-${slot.index}`;
    const icon = slot.revealed
      ? `<span class="picon" aria-hidden="true" style="${escape(arena.icon(slot.name))}"></span>`
      : '<span class="unknown-pokemon" aria-hidden="true">?</span>';
    const status = slot.revealed && !slot.fainted ? (slot.status || '').toUpperCase() : '';
    const held = slot.item ? itemIcon(slot.item, 'item-icon roster-item') : '';
    const details =
      slot.ability || held
        ? `<span class="roster-details" aria-hidden="true"><small class="roster-ability">${escape(slot.ability || '')}</small><span class="roster-held">${held}</span></span>`
        : '';
    const bar =
      slot.percent != null
        ? `<span class="team-hp" aria-hidden="true" data-health="${slot.percent <= 20 ? 'critical' : slot.percent <= 50 ? 'low' : 'healthy'}"><span style="width:${slot.percent}%"></span></span>`
        : '';
    const badge = slot.pick ? `<span class="pick-badge" aria-hidden="true">${slot.pick}</span>` : '';
    const spoken = !slot.revealed
      ? `Slot ${slot.index}`
      : slot.fainted
        ? 'Fainted'
        : `${slot.active ? 'On the field, ' : ''}${slot.health || ''}`;
    return btn(
      id,
      `${icon}<strong>${slot.revealed ? nameTag(slot.name) : '<span class="mon-name">Unknown</span>'}${status ? `<small class="status-tag">${escape(status)}</small>` : ''}</strong>${details}${bar}${badge}`,
      `team-${side === 'own' ? 'own' : 'opponent'}`,
      false,
      `data-unavailable="${!slot.usable}" data-chosen="${!!slot.chosen}" data-fainted="${!!slot.fainted}" data-active="${!!slot.active}" data-turn="${!!slot.turn}" data-cue="" aria-label="${side === 'opponent' ? `Opponent slot ${slot.index}, ` : ''}${escape(slot.name || 'Unknown')}, ${escape(spoken)}.${slot.pick ? ` Picked ${slot.pick}.` : ''}${slot.usable ? (side === 'own' && atPreview() ? ' Pick or unpick' : ' Switch Pokémon') : ''}"`,
    );
  }
  function drawRosters() {
    if (!$('roster')) return;
    const focusId = document.activeElement?.id;
    const now = step(),
      current = state();
    const switchable = builder && (now.kind === 'move' || now.kind === 'switch') ? switchTargets(builder) : [];
    // The Pokémon chosen to come in is shaded until the server answers, as in a random battle.
    const sentSwitches = current.pending
      ? sentParts(current.sent)
          .map(part => Number(part.match(/^switch (\d+)$/)?.[1]))
          .filter(Boolean)
      : [];
    const previewing = atPreview();
    const own = ownRoster()
      .map(({pokemon, index}) => {
        const shown = arena.ownHealth(pokemon),
          slot = pokemon.serverIndex - 1;
        const active = !previewing && arena.ownActive(pokemon);
        return rosterButton('own', {
          index,
          name: speciesOf(pokemon),
          revealed: true,
          fainted: shown.fainted,
          active,
          ability: effectName('abilities', pokemon.ability || pokemon.baseAbility) || '',
          item: pokemon.item || '',
          percent: shown.percent,
          health: shown.fainted ? 'Fainted' : shown.condition,
          status: shown.condition.match(/ (\w{3})$/)?.[1] || '',
          usable: now.kind === 'team' || switchable.includes(pokemon.serverIndex),
          chosen: sentSwitches.includes(pokemon.serverIndex),
          // The pressed look marks whose turn it is to choose: the slot picking a move or a target, or the slot being replaced.
          turn:
            (now.kind === 'move' || now.kind === 'target' || now.kind === 'switch') &&
            now.slot === slot &&
            !!pokemon.active,
          pick: previewing && builder ? builder.team.indexOf(pokemon.serverIndex) + 1 : 0,
        });
      })
      .join('');
    // Team preview: Start is the last cell of your row, after your Pokémon. It can be pressed once enough are picked.
    const start = previewing
      ? btn(
          'preview-start',
          'Start',
          'team-own',
          !(now.kind === 'team' && now.complete),
          'class="start-cell" title="Start the battle with the picked Pokémon"',
        )
      : '';
    // A row is written only when it changed (setHtml), as in a random battle: the cursor on one of its buttons stays
    // there, and a finger's tap on one is not lost when the cursor landing on it draws the view again.
    setHtml($('roster'), own + start);
    // Fewer than six Pokémon sit in the middle of the row's six cells (styles.css), in cells a random battle also has.
    $('roster').dataset.count = previewing ? '' : String(ownRoster().length);
    // At team preview the team buttons of both rows carry no color: nobody is on the field or on the bench yet.
    $('roster').dataset.preview = String(previewing);
    $('opponent-roster').dataset.preview = String(previewing);
    const theirs = foeRoster();
    setHtml($('opponent-roster'), theirs.map(slot => rosterButton('opponent', {...slot, usable: false})).join(''));
    // Fewer than six of theirs sit in the middle of the row's six cells, like your own (styles.css).
    $('opponent-roster').dataset.count = String(theirs.length);
    for (const {pokemon, index} of ownRoster()) $(`switch-${index}`).onclick = () => pressOwn(pokemon.serverIndex);
    if (previewing) $('preview-start').onclick = () => send();
    // The two rings, on the team button each one sits on (styles.css draws them like the cursor).
    const ringed = rings();
    for (const button of document.querySelectorAll('#roster button[id^="switch-"]'))
      button.dataset.ring = String(!!ringed.own && button.id === `switch-${ringed.own}`);
    for (const button of document.querySelectorAll('#opponent-roster button[id^="opponent-"]'))
      button.dataset.ring = String(!!ringed.foe && button.id === `opponent-${ringed.foe}`);
    if (!modal.open && focusId) $(focusId)?.focus({preventScroll: true});
  }

  // A VGC battle is played with Pokémon Champions' data, which changes the type of a few moves.
  const moveType = id => championsData.moves[id]?.type || window.BattleMovedex?.[id]?.type || '';
  const moveName = id => window.BattleMovedex?.[id]?.name || id;
  const moveButton = (move, options = {}) =>
    btn(
      `move-${move.index}`,
      `<strong>${escape(move.move || moveName(move.id))}</strong><small><span class="move-type">${escape(moveType(move.id))}</span><span>${escape(move.pp ?? '—')} / ${escape(move.maxpp ?? '—')} PP</span></small>`,
      'moves',
      !!options.disabled,
      `data-type="${escape(moveType(move.id))}" data-locked="${!!options.locked}" data-chosen="${!!options.chosen}" aria-description="Y or I for move information"`,
    );
  // A grayed cell that only shows something, like a bench Pokémon's move in a random battle.
  const shownCell = (id, label, extra = '') =>
    `<button id="${id}" class="move-preview${label ? '' : ' unknown-move'}" data-nav data-row="moves" aria-disabled="true" ${extra}>${label || '—'}</button>`;
  const previewMove = (move, at) =>
    move
      ? shownCell(
          `preview-move-${at + 1}`,
          `<strong>${escape(move.move || move.name || moveName(move.id))}</strong><small><span class="move-type">${escape(moveType(move.id))}</span><span>${move.pp != null ? `${escape(move.pp)} / ${escape(move.maxpp ?? '—')} PP` : ''}</span></small>`,
          `data-type="${escape(moveType(move.id))}" aria-description="Not selectable"`,
        )
      : shownCell(`preview-move-${at + 1}`, '', 'aria-label="Unknown move"');
  // The move list last known for an own Pokémon: from a request, or its move names with PP unknown.
  const knownMoves = pokemon =>
    (lastMoves.get(pokemon?.ident) || (pokemon?.moves || []).map(id => ({id, move: moveName(id)}))).map((move, at) => ({
      ...move,
      index: at + 1,
    }));
  const fourCells = (cells, fill) =>
    [...cells, ...Array.from({length: Math.max(0, 4 - cells.length)}, (_, at) => fill(cells.length + at))]
      .slice(0, 4)
      .join('');

  // Who stands where, for the target cells: {foeLeft, foeRight, partner, self}, each {name, side, index} or null.
  function field(slot) {
    // Their side is read from the battle's messages, which are ahead of the animation. It is drawn mirrored: their
    // second slot is on the left and their first on the right.
    const [first, second] = standing(arena.lines(), request()?.side?.id === 'p2' ? 'p1' : 'p2');
    const foe = stood => {
      if (!stood) return null;
      const client = arena.foeBySpecies(stood.species);
      return {
        name: stood.species,
        side: 'opponent',
        index: client ? arena.battle.farSide.pokemon.indexOf(client) + 1 : 0,
        client,
      };
    };
    const own = at => {
      const pokemon = ownAt(at);
      return pokemon && !isFainted(pokemon) && pokemon.active
        ? {name: speciesOf(pokemon), side: 'own', index: stableIndex(pokemon.serverIndex)}
        : null;
    };
    return {foeLeft: foe(second), foeRight: foe(first), partner: own(1 - slot), self: own(slot)};
  }
  const CELL_WORDS = {foeLeft: 'Foe', foeRight: 'Foe', partner: 'Partner', self: 'Itself'};
  // The target buttons are laid out like the field: their two Pokémon in a row on top, your two in a row underneath,
  // each under or over the Pokémon it faces on the screen. Only a Pokémon the move can land on gets a button; the
  // other places stay empty, so a button never changes its place. They are drawn over the move row and the team
  // row, which keep their room underneath (drawRow).
  // v1.64.0 (Martin, 2026-12-07): each button shows its Pokémon's icon, and every Pokémon has a button of its own, also
  // for a move that hits several ("even if a move will hit more than 1 target, still render 4 separate buttons. Just
  // select more of them with the cursor"). Surf rings the three others, Perish Song all four, Hyper Voice their two.
  // Before, such a move had one wide button that named its Pokémon with a "+" between them.
  function targetButtons(now) {
    const who = field(now.slot),
      occupied = {foeLeft: !!who.foeLeft, foeRight: !!who.foeRight, partner: !!who.partner};
    const targets = targetCells(builder, occupied),
      move = slotMoves(builder, now.slot)[now.move - 1];
    rowTargets = {targets, who, occupied, move};
    const picture = cell =>
      who[cell]
        ? `<span class="picon" aria-hidden="true" style="${escape(arena.icon(who[cell].name))}"></span>`
        : '<span class="picon" aria-hidden="true"></span>';
    const label = cell =>
      `${picture(cell)}<strong>${who[cell] ? nameTag(who[cell].name) : '<span class="mon-name">—</span>'}</strong>`;
    // One button for the Pokémon in `place`, a position 0 to 3 (top left, top right, bottom left, bottom right).
    // `all` names every Pokémon a press on it sends the move at. `linked` marks a button of a move that hits several
    // Pokémon other than the first one: the cursor stands on the first and never lands on a linked one, which shows
    // the cursor's ring together with the first (styles.css). A press on any of them sends the move.
    const button = (place, all, linked = false) => {
      const cell = targets.cells[place].cell;
      return `<button id="target-${linked ? 'linked-' : ''}${place + 1}" class="target-cell${linked ? ' target-linked' : ''}" ${linked ? 'tabindex="-1" aria-hidden="true"' : `data-nav data-row="targets-${place < 2 ? 'top' : 'bottom'}"`} data-foe="${all.some(hit => hit.startsWith('foe'))}" data-user="${cell === 'self'}" data-cells="${cell}" style="grid-row:${place < 2 ? '1' : '2'};grid-column:${(place % 2) + 1}" aria-label="${escape(move.move)} on ${escape(all.map(hit => who[hit]?.name || 'nobody').join(' and '))}">${label(cell)}<small><span>${escape(CELL_WORDS[cell])}</span><span>${escape(move.move)}</span></small></button>`;
    };
    // A move that hits several Pokémon: a button for each of them, and the cursor's ring round them all.
    if (targets.group) {
      const hit = targets.cells.flatMap((entry, place) => (entry.hit ? [place] : [])),
        all = hit.map(place => targets.cells[place].cell);
      return hit.map((place, at) => button(place, all, at > 0)).join('') + userCell(hit);
    }
    // One target: a plain button for each Pokémon the move can land on. How well the move hits is in the side panels.
    const enabled = targets.cells.flatMap((entry, place) => (entry.enabled ? [place] : []));
    return enabled.map(place => button(place, [targets.cells[place].cell])).join('') + userCell(enabled);
    // The Pokémon that is choosing has its place in the grid, under itself on the field. When no button covers that
    // place, a cell with the pressed look stands there: its name and the picked move. It cannot be selected, and the
    // cursor never lands on it. When the move can be used on the Pokémon itself, its own button has the pressed look.
    function userCell(covered) {
      const place = targets.cells.findIndex(entry => entry.cell === 'self');
      if (place < 0 || covered.includes(place) || !who.self) return '';
      return `<button id="target-user" class="target-cell target-user" disabled tabindex="-1" data-user="true" aria-label="${escape(who.self.name)} is using ${escape(move.move)}" style="grid-row:${place < 2 ? '1' : '2'};grid-column:${(place % 2) + 1}">${label('self')}<small><span>Using</span><span>${escape(move.move)}</span></small></button>`;
    }
  }
  // Their ringed Pokémon, as a target of the side panels: {name, side, index, client}. null when they have nobody
  // to compare with. With the ring at rest that is their left Pokémon, or their right one when the left place is
  // empty; at team preview, where nobody is on the field yet, it is the first of their six (v1.79.0).
  // The cursor can put the ring on any of their six, a fainted one too. A new turn takes it off a Pokémon that has
  // fainted or that they did not bring (restRings).
  function ringedFoe() {
    const asTarget = slot => ({
      name: slot.name,
      side: 'opponent',
      index: slot.index,
      client: arena.battle.farSide.pokemon[slot.index - 1],
    });
    const slot = foeRing ? arena.opponentsPlain().find(found => found.index === foeRing) : null;
    if (slot?.revealed) return asTarget(slot);
    foeRing = 0;
    if (atPreview()) {
      const first = arena.opponentsPlain().find(found => found.revealed);
      return first ? asTarget(first) : null;
    }
    const who = field(0);
    return who.foeLeft || who.foeRight;
  }
  // A new turn: your ring goes back to the Pokémon that is choosing, and their ring leaves a Pokémon that has fainted
  // or that they did not bring. The battle's first turn also takes their ring off whatever it was on at team preview.
  function restRings(afterPreview) {
    ownRing = 0;
    const slot = foeRing ? arena.opponentsPlain().find(found => found.index === foeRing) : null;
    if (afterPreview || !slot || slot.fainted || slot.home) foeRing = 0;
  }
  // Your ringed Pokémon, as the entry of your team.
  function ringedOwn() {
    const now = step();
    const onField = slot => {
      const pokemon = ownAt(slot);
      return pokemon && pokemon.active && !isFainted(pokemon) ? pokemon : null;
    };
    return (
      (ownRing && ctx.ownTeam()[ownRing - 1]) ||
      ((now.kind === 'move' || now.kind === 'target') && ownAt(now.slot)) ||
      onField(0) ||
      onField(1) ||
      // Team preview: nobody is choosing a move and nobody is on the field, so the ring rests on your first Pokémon.
      (atPreview() ? ctx.ownTeam()[0] : null) ||
      null
    );
  }
  // Where the two rings are, for what draws them: the place in your team of your ringed Pokémon when it is not the
  // one that is choosing (that one has the pressed look already), and the number of their ringed Pokémon. At team
  // preview nobody is choosing, so your ring is drawn wherever it is, on your first Pokémon when it is at rest.
  function rings() {
    if (!arena.battle) return {own: 0, foe: 0, ownIdent: ''};
    return {own: ownRing || (atPreview() ? 1 : 0), foe: ringedFoe()?.index || 0, ownIdent: ringedOwn()?.ident || ''};
  }
  // The target button of their ringed Pokémon, when the picked move can land on it: the cursor starts there among
  // a move's targets, so opening the targets changes nothing in the side panels.
  const ringTarget = () =>
    [...document.querySelectorAll('#targets .target-cell[data-nav][data-foe="true"]')].find(
      cell => foeRing && rowTargets?.who[cell.dataset.cells]?.index === foeRing,
    ) || null;
  // What the side panels compare: {user, move, cells, targets}. null when there is nothing to compare.
  //   a target is picked   the Pokémon that is choosing, the picked move, and the Pokémon under the cursor's ring
  //                        (one, or every Pokémon a move that hits several lands on). The cursor on one of their
  //                        Pokémon there has put their ring on it.
  //   any other time       your ringed Pokémon and their ringed Pokémon (the two rings above). v1.74.0 and v1.75.0
  //                        read the pair from where the cursor was and from who was choosing; since v1.78.0 the rings
  //                        alone decide it. Team preview is such a time too since v1.79.0 (Martin, 2026-12-21: "i
  //                        should be able to review both their and my own pokemon's moves items etc. info in the side
  //                        panels during team preview too"); until then both panels held dashes there.
  // On the move row the comparison does not follow the cursor: the panels list all of the Pokémon's moves, so they
  // read the same on every move, and nothing changes when A opens the targets of a move with one target.
  function matchup() {
    const now = step();
    if (now.kind !== 'target' || lookingAway(now)) {
      const mine = ringedOwn(),
        theirs = ringedFoe();
      const first = mine?.moves?.[0];
      return mine && theirs && first ? {user: mine, move: {id: first}, cells: ['foe'], targets: [theirs]} : null;
    }
    const user = ownAt(now.slot);
    if (!user || !rowTargets) return null;
    const focused = document.activeElement?.matches?.('#targets .target-cell[data-nav]')
      ? document.activeElement
      : $(aimedId) || ringTarget() || firstTarget();
    if (!focused) return null;
    // The cursor on a move that hits several Pokémon stands for every Pokémon the move hits.
    const named = rowTargets.targets.group
      ? rowTargets.targets.cells.filter(entry => entry.hit).map(entry => entry.cell)
      : focused.dataset.cells.split(' ');
    const cells = named.filter(cell => rowTargets.who[cell]);
    return cells.length ? {user, move: rowTargets.move, cells, targets: cells.map(cell => rowTargets.who[cell])} : null;
  }

  // The move row's four cells for the state the battle is in.
  function rowCells(now) {
    rowMoves = [];
    rowTargets = null;
    rowOwner = null;
    rowSlot = -1;
    const current = state(),
      team = request()?.side?.pokemon || [];
    if (preview && now.kind !== 'team' && !atPreview()) {
      rowOwner = {side: preview.side, index: preview.index};
      const moves =
        preview.side === 'own'
          ? knownMoves(ctx.ownTeam()[preview.index - 1])
          : // Their moves stand in the order of move-order.mjs (v1.101.0; Martin, 2026-12-29).
            (slot =>
              orderTheirMoves(slot?.moves || [], {types: stabTypes(slot), changes: championsData.moves}).map(
                (move, at) => ({...move, index: at + 1}),
              ))(arena.opponentsPlain().find(slot => slot.index === preview.index));
      rowMoves = moves;
      return {kind: 'preview', html: fourCells(moves.slice(0, 4).map(previewMove), at => previewMove(null, at))};
    }
    // Team preview: there is no move to choose, so the move row is not drawn (styles.css hides it and keeps its room).
    // The picks are the numbers on the team buttons, and Start is the last cell of your team row. It stays that way
    // after Start is pressed, until the battle begins.
    if (now.kind === 'team' || (atPreview() && builder))
      return {
        kind: 'team',
        html: fourCells([], () => '<button class="move-preview unknown-move" disabled aria-hidden="true">—</button>'),
      };
    // Their team row while a target is being picked: the move row shows the moves of the Pokémon that is choosing,
    // locked, with the picked move shaded like a sent one. With the cursor on one of their Pokémon the row shows that
    // Pokémon's moves instead (the preview above).
    if (lookingAway(now)) {
      rowMoves = slotMoves(builder, now.slot);
      rowSlot = now.slot;
      return {
        kind: 'locked',
        slot: now.slot,
        away: true,
        html: fourCells(
          rowMoves.map(move => moveButton(move, {locked: true, chosen: move.index === now.move})),
          at => previewMove(null, at),
        ),
      };
    }
    // Targets: the buttons are drawn over the two rows (drawRow), and the move row underneath holds nothing.
    if (now.kind === 'target')
      return {
        kind: 'target',
        targets: targetButtons(now),
        html: fourCells([], () => '<button class="move-preview unknown-move" disabled aria-hidden="true">—</button>'),
      };
    if (now.kind === 'move') {
      rowMoves = slotMoves(builder, now.slot);
      rowSlot = now.slot;
      return {
        kind: 'move',
        html: fourCells(
          rowMoves.map(move => moveButton(move, {disabled: !move.enabled})),
          at => previewMove(null, at),
        ),
      };
    }
    // Locked: the moves of the slot being replaced, or of the first own Pokémon on the field, with the sent move shaded.
    const sent = current.pending ? sentParts(current.sent) : [];
    const slot =
      now.kind === 'switch'
        ? now.slot
        : Math.max(
            0,
            [0, 1].findIndex(at => team[at]?.active && !isFainted(team[at]) && /^move /.test(sent[at] || 'move ')),
          );
    const pokemon = team[slot] || ownAt(slot) || ctx.ownTeam().find(entry => entry.active);
    rowMoves = knownMoves(pokemon);
    rowSlot = slot;
    const chosen = Number(sent[slot]?.match(/^move (\d+)/)?.[1]) || 0;
    return {
      kind: 'locked',
      slot,
      html: fourCells(
        rowMoves.slice(0, 4).map(move => moveButton(move, {locked: true, chosen: move.index === chosen})),
        at => previewMove(null, at),
      ),
    };
  }

  function drawRow() {
    const row = document.querySelector('#choices .moves');
    if (!row) return;
    const now = step(),
      cells = rowCells(now),
      tera = $('tera');
    const focusId = document.activeElement?.id,
      inRow = !!document.activeElement?.closest?.('#choices .moves, #targets');
    // The row is written only when it changed. Mega keeps its node through a write, as Tera does in a random battle.
    if (!holds(row, cells.html)) {
      $('action-slots').append(tera);
      setHtml(row, cells.html);
    }
    row.dataset.step = cells.kind;
    row.dataset.preview = String(cells.kind === 'preview');
    row.dataset.bench = 'false';
    if (tera.parentElement !== row) row.append(tera);
    // The fifth cell is where Tera sits in a random battle. Here it is Mega Evolution. It shows only beside the moves
    // of one of your Pokémon on the field, and only when that Pokémon has a Mega: never beside targets, and never for
    // a Pokémon without one. Its room is kept either way, so the other cells do not move.
    const megaSlot = cells.kind === 'move' ? now.slot : cells.kind === 'locked' ? cells.slot : -1;
    const sent = state().pending ? sentParts(state().sent) : [],
      parts = cells.kind === 'move' || cells.away ? builder.parts : sent;
    const mega = megaSlot >= 0 ? megaState(request(), megaSlot, parts) : '';
    tera.hidden = !mega;
    tera.dataset.type = '';
    tera.dataset.mega = mega;
    tera.dataset.used = String(mega === 'spent');
    tera.innerHTML = '<span class="tera-type">Mega</span>';
    tera.disabled = !(mega === 'ready' && cells.kind === 'move' && now.canMega);
    tera.setAttribute(
      'aria-pressed',
      String(
        mega === 'ready' && (cells.kind === 'move' || cells.away ? !!now.mega : / mega$/.test(sent[megaSlot] || '')),
      ),
    );
    tera.title =
      mega === 'used'
        ? 'This Pokémon is Mega Evolved'
        : mega === 'spent'
          ? 'Your team has used its Mega Evolution'
          : 'Mega Evolve with this Pokémon’s next move';
    tera.onclick = () =>
      act(() => {
        builder = toggleMega(builder);
      });
    for (const move of cells.kind === 'move' ? rowMoves : [])
      $(`move-${move.index}`).onclick = () =>
        act(() => {
          builder = pickMove(builder, move.index);
        }, 'row');
    // While a target is picked, the target buttons lie over the move row and the team rows. Those rows keep their
    // room, so nothing around them moves; they are marked inert, which hides them and keeps the cursor out of them.
    const targeting = cells.kind === 'target';
    $('choices').dataset.targeting = String(targeting);
    for (const under of document.querySelectorAll('#choices .moves, #choices .team-row'))
      under.toggleAttribute('inert', targeting);
    if (!targeting) $('targets')?.remove();
    else {
      if (!$('targets'))
        $('choices').insertAdjacentHTML(
          'beforeend',
          '<div id="targets" role="group" aria-label="Targets"><div class="target-grid"></div></div>',
        );
      // The target buttons are written only when they changed, so the cursor landing on one leaves it in place.
      setHtml($('targets').firstElementChild, cells.targets);
      for (const cell of document.querySelectorAll('#targets .target-cell[data-cells]'))
        cell.onclick = () =>
          act(() => {
            builder = pickTarget(builder, cell.dataset.cells, rowTargets.occupied);
          }, 'row');
    }
    if (inRow && !modal.open)
      ($(focusId) && !$(focusId).disabled
        ? $(focusId)
        : targeting
          ? ringTarget() || firstTarget()
          : firstInRow()
      )?.focus({
        preventScroll: true,
      });
    if (!targeting && !lookingAway(now)) aimedId = '';
  }
  // Among targets the cursor starts on a foe the move can hit, so a second press of A never lands an attack on your
  // own partner by accident: on their ringed Pokémon (ringTarget), otherwise on the first foe.
  const firstTarget = () =>
    document.querySelector('#targets .target-cell[data-nav][data-foe="true"]') ||
    document.querySelector('#targets .target-cell[data-nav]');
  const firstInRow = () =>
    document.querySelector('#choices .moves > button:not(:disabled):not(.move-preview):not(#tera)') ||
    document.querySelector('#choices .moves > button:not(:disabled):not(#tera)') ||
    document.querySelector('#choices .moves > button:not(:disabled)');

  // One press of A on something in the row or the roster. `then` says where the cursor goes: 'row' sends it home, and
  // '' leaves it on the button that was pressed.
  function act(change, then = '') {
    ctx.safe(() => {
      if (choicesOff() || state().pending) return;
      change();
      ownRing = 0;
      if (builder.kind !== 'team' && isComplete(builder)) {
        send();
        return;
      }
      preview = null;
      const now = step();
      // After a move, a target or a switch the cursor goes home, in your own team's row. At team preview the cursor
      // stays on the Pokémon that was picked, until enough are picked: then it goes to Start, which is home there.
      if (then === 'row') {
        shownSide = 'own';
        wish = 'home';
      } else if (now.kind === 'team' && now.complete) wish = 'home';
      ctx.redraw();
    });
  }
  function send() {
    ctx.safe(() => {
      if (!builder || !isComplete(builder)) return;
      session.chooseLine(choiceLine(builder));
      // The row now shows the sent moves, locked; the cursor waits on its first cell. At team preview there is no
      // move row, and the cursor waits on your first Pokémon.
      if (!modal.open) {
        if (shownSide !== 'own') showTeam('own');
        else (firstInRow() || document.querySelector('#roster button'))?.focus({preventScroll: true});
      }
    });
  }
  // A on one of your roster buttons: pick it at team preview, otherwise send it in for the slot that is choosing.
  function pressOwn(serverIndex) {
    const now = step();
    if (now.kind === 'team')
      act(() => {
        builder = pickTeam(builder, serverIndex);
      });
    else if ((now.kind === 'move' || now.kind === 'switch') && switchTargets(builder).includes(serverIndex))
      act(() => {
        builder = pickSwitch(builder, serverIndex);
      }, 'row');
  }

  // A bumper: the other team's row shows, and the cursor goes to it.
  function showTeam(side) {
    // The team rows lie under the target buttons. A bumper to their row while a target is being picked puts the
    // target buttons away and keeps the picked move (lookingAway); the bumper back shows the target buttons again.
    // The bumper pressed while their row already shows goes to their first Pokémon on the field, and their ring
    // with it, as in a random battle.
    const fromOtherRow = shownSide !== side;
    shownSide = side;
    if (side === 'opponent') wish = fromOtherRow ? 'foe' : 'foeOnField';
    else if (!modal.open) {
      preview = null;
      wish = 'home';
    }
    ctx.redraw();
  }
  // Home is the first thing that can be pressed in the move row; at team preview it is your first Pokémon, or Start
  // once enough are picked; while a fainted Pokémon is replaced it is the first Pokémon that can come in; among
  // targets it is the first foe the move can hit. This only moves the cursor.
  function placeHome() {
    const now = step();
    (atPreview()
      ? now.kind === 'team' && now.complete
        ? $('preview-start')
        : document.querySelector('#roster button')
      : now.kind === 'switch'
        ? document.querySelector('#roster button[data-unavailable="false"]') || firstInRow()
        : now.kind === 'target'
          ? $(aimedId) || ringTarget() || firstTarget()
          : // With a move picked or sent, the cursor lands on that move (v1.95.0), so it shows what B takes back.
            document.querySelector('#choices .moves > button[data-chosen="true"]:not(:disabled)') || firstInRow()
    )?.focus({preventScroll: true});
  }
  // Home is in a team row at team preview and while a fainted Pokémon is replaced; otherwise it is in the move row or
  // among the targets. draw() needs to know, because it draws the move row before the team rows.
  const homeInTeamRow = () => atPreview() || step().kind === 'switch';
  // The cursor goes home. The move row stops showing a previewed Pokémon's moves first, which takes a redraw.
  function focusHome() {
    if (preview) {
      preview = null;
      wish = 'home';
      ctx.redraw();
    } else placeHome();
  }
  // One button, one job (v1.95.0; restRings and takeBackChoice in views/roster.js have Martin's words of 2026-12-28).
  // The bottom right trigger (ZR): both rings go back to rest, yours on the Pokémon that is choosing and theirs on
  // their left Pokémon; at team preview, on each team's first listed Pokémon. The team row that shows stays. The
  // cursor moves only when it stands on what a ring just left: from a Pokémon of your bench it goes home, from one of
  // theirs to their left Pokémon's team button, and among a move's targets to the first one the move can hit.
  // v1.83.0 to v1.88.0 had the same; in v1.89.0 to v1.94.0 B put the rings back, one a press.
  // v1.96.0: with the cursor in your own move row (Mega too) while a move is picked or a turn is sent, it goes home:
  // onto the picked or sent move, or else onto the first move (restRings in views/roster.js has Martin's words).
  function rest() {
    const cursor = document.activeElement,
      ownWas = ownRing;
    ownRing = 0;
    foeRing = 0;
    const atRest = ringedFoe()?.index || 0;
    let toFirstOwn = false;
    if (shownSide === 'opponent') {
      if (preview?.side === 'opponent' && preview.index !== atRest) wish = 'foeOnField';
    } else if (cursor?.matches?.('#targets .target-cell[data-nav][data-foe="true"]')) {
      if (rowTargets?.who[cursor.dataset.cells]?.index !== atRest) {
        aimedId = '';
        wish = 'home';
      }
    } else if (cursor?.closest?.('#choices .moves') && !atPreview() && ['move', 'wait'].includes(step().kind)) {
      preview = null;
      wish = 'home';
    } else if (ownWas && /^switch-\d+$/.test(cursor?.id || '')) {
      // At team preview home can be the Start button, so the cursor goes to your first Pokémon there instead.
      if (atPreview()) toFirstOwn = true;
      else {
        preview = null;
        wish = 'home';
      }
    }
    ctx.redraw();
    if (toFirstOwn) document.querySelector('#roster button')?.focus({preventScroll: true});
    // The cursor still on one of their Pokémon among the targets: their ring is on that Pokémon, as always.
    const target = document.activeElement?.matches?.('#targets .target-cell[data-nav][data-foe="true"]')
      ? rowTargets?.who[document.activeElement.dataset.cells]
      : null;
    if (target?.index && foeRing !== target.index) {
      aimedId = document.activeElement.id;
      foeRing = target.index;
      ctx.redraw();
    }
  }
  // B takes back, and does nothing else. It works only while your own team row shows and the cursor stands where
  // you choose: in your move row, among a move's targets, or on the Pokémon button you picked for a switch. At team
  // preview and while a fainted Pokémon is replaced your whole team row counts, and so does the Start button of the
  // team preview. A sent choice is taken back; otherwise one step is undone: the picked move, then the other
  // Pokémon's choice, or the last Pokémon picked. Each further press takes back one more, and with nothing left B
  // does nothing.
  // Everywhere else B does nothing: on a Pokémon of your bench that you only look at, and on their side, also while
  // their team row shows over a picked move (the top bumper goes back among the targets).
  function cancel() {
    if (shownSide === 'opponent') return;
    const current = state(),
      cursor = document.activeElement;
    const inMoveRow = !!cursor?.closest?.('#choices .moves, #targets'),
      inOwnTeamRow = !!cursor?.closest?.('#roster') || cursor?.id === 'preview-start',
      onPickedSwitch = !!cursor?.matches?.('#roster button[data-chosen="true"]');
    if (!inMoveRow && !(inOwnTeamRow && (homeInTeamRow() || onPickedSwitch))) return;
    if (current.pending) {
      ctx.safe(() => {
        session.undo();
        builder = request() ? startChoice(request()) : null;
      });
    } else if (builder && !choicesOff()) builder = stepBack(builder);
    else return;
    preview = null;
    wish = 'home';
    ctx.redraw();
  }
  // Y. The page of the move or Pokémon under the cursor. On a target cell it is that Pokémon's page.
  function info() {
    const id = document.activeElement?.id || '';
    const slot = id.match(/^(switch|opponent)-(\d+)$/);
    if (slot) {
      ctx.showInfo({kind: 'pokemon', side: slot[1] === 'switch' ? 'own' : 'opponent', index: Number(slot[2])});
      return;
    }
    const moveAt = Number(id.match(/^(?:preview-)?move-(\d+)$/)?.[1]);
    const move = rowMoves[moveAt - 1];
    if (move?.id) {
      ctx.showInfo({
        kind: 'move',
        id: move.id,
        ...(rowOwner ? {owner: rowOwner} : {}),
      });
      return;
    }
    if (/^target-\d$/.test(id) && rowTargets) {
      // Y on one Pokémon's button opens that Pokémon's page; on a move that hits several, the move's page.
      const who = rowTargets.who[document.activeElement.dataset.cells];
      if (!rowTargets.targets.group && who?.index) ctx.showInfo({kind: 'pokemon', side: who.side, index: who.index});
      else ctx.showInfo({kind: 'move', id: rowTargets.move.id});
      return;
    }
  }
  // The damage calc (views/calc.js; v1.82.0). What the cursor is on, as the calc reads it:
  //   {attacks, own, foe, moveId, megaSlots}
  //   attacks     'own' when the move is one of yours, 'foe' when it is one of theirs
  //   own, foe    the place in your team of your Pokémon in the calc, and the number of theirs among their six
  //   megaSlots   the places in the request of your Pokémon that Mega Evolve this turn, as chosen so far
  // null when the cursor is on no move. The pair follows the two rings, as the side panels do:
  //   one of your moves in the move row     that Pokémon into their ringed Pokémon
  //   one of their moves in the move row    their Pokémon into your ringed Pokémon
  //   a target button                       the picked move into the Pokémon under the cursor when that is one of
  //                                         theirs. A move that hits several Pokémon, and the button of your own
  //                                         Pokémon or its partner, is calculated into their ringed Pokémon alone
  //                                         (Martin, 2026-12-22: yes to "Should a spread move calc against their
  //                                         ringed Pokémon only, with the spread cut applied?").
  function calcPick() {
    const id = document.activeElement?.id || '',
      now = step();
    const place = pokemon => (pokemon ? ctx.ownTeam().findIndex(found => found.ident === pokemon.ident) + 1 : 0);
    const parts = state().pending ? sentParts(state().sent) : builder?.parts || [];
    const megaSlots = [0, 1]
      .filter(
        slot =>
          / mega$/.test(parts[slot] || '') ||
          ((now.kind === 'move' || now.kind === 'target') && now.slot === slot && !!now.mega),
      )
      .map(slot => slot + 1);
    const moveAt = Number(id.match(/^(?:preview-)?move-(\d+)$/)?.[1]);
    const move = rowMoves[moveAt - 1];
    if (move?.id) {
      if (rowOwner?.side === 'opponent')
        return {attacks: 'foe', own: place(ringedOwn()), foe: rowOwner.index, moveId: move.id, megaSlots};
      const user = rowOwner ? ctx.ownTeam()[rowOwner.index - 1] : rowSlot >= 0 ? ownAt(rowSlot) : null;
      return user ? {attacks: 'own', own: place(user), foe: ringedFoe()?.index || 0, moveId: move.id, megaSlots} : null;
    }
    if (/^target-\d$/.test(id) && rowTargets && now.kind === 'target') {
      const who = rowTargets.targets.group ? null : rowTargets.who[document.activeElement.dataset.cells];
      return {
        attacks: 'own',
        own: place(ownAt(now.slot)),
        foe: (who?.side === 'opponent' && who.index) || ringedFoe()?.index || 0,
        moveId: rowTargets.move.id,
        megaSlots,
      };
    }
    return null;
  }
  // The request's own entry for a move of an active own Pokémon, for the PP on the move page.
  const moveEntry = id => (request()?.active || []).flatMap(active => active?.moves || []).find(move => move.id === id);

  // The cursor on a roster button shows that Pokémon's moves in the move row, as in a random battle. The Pokémon
  // that is choosing right now keeps its real, selectable moves.
  document.addEventListener('focusin', event => {
    if (!ctx.active() || modal.open) return;
    const id = event.target.id || '',
      slot = id.match(/^(switch|opponent)-(\d+)$/);
    // The cursor on a target button: the side panels compare with that Pokémon. On one of their Pokémon it puts
    // their ring there, so the ring stays on it once the target is picked.
    if (event.target.matches?.('#targets .target-cell[data-nav]')) {
      if (aimedId === id) return;
      aimedId = id;
      const aimed = event.target.dataset.foe === 'true' ? rowTargets?.who[event.target.dataset.cells] : null;
      if (aimed?.index) foeRing = aimed.index;
      ctx.redraw();
      return;
    }
    let next = preview;
    const ringsBefore = `${ownRing},${foeRing}`;
    if (slot) {
      const side = slot[1] === 'switch' ? 'own' : 'opponent',
        index = Number(slot[2]),
        now = step();
      const choosing =
        side === 'own' &&
        (now.kind === 'move' || now.kind === 'target') &&
        ownAt(now.slot) &&
        stableIndex(now.slot + 1) === index;
      next = choosing || now.kind === 'team' ? null : {side, index};
      // The cursor on a team button puts that side's ring on its Pokémon, at team preview too.
      if (side === 'own') ownRing = choosing ? 0 : index;
      else foeRing = index;
    } else if (event.target.closest('#choices .moves') && !event.target.classList.contains('move-preview')) next = null;
    if (JSON.stringify(next) === JSON.stringify(preview) && ringsBefore === `${ownRing},${foeRing}`) return;
    preview = next;
    ctx.redraw();
  });

  // Your locked-in choices, printed on the field (v1.107.0; Martin, 2026-12-31: "I need to make it easier to see what
  // moves and mega selections I have locked in after turmn selections. since the menu of the first mon that chooses
  // goes away when we check 2nd moon, and since cursors can go to non acitve mons, its ahrd to tell", then "yes" to
  // one row where the battle's messages print, with a message lying over it until it fades, and "make sure that we
  // print AS each move is selected, not only once both mvoes for both my mons have been selected").
  // One row of two cells at the bottom of the field. The left cell is your left Pokémon's and the right cell your
  // right Pokémon's, each in its own fixed half, so one cell never moves the other. A cell shows from the moment
  // its Pokémon's choice is complete: the move and, where one is picked, its target; or the Pokémon that comes in.
  // It reads the Pokémon's name, "MEGA" when it Mega Evolves, the move in its type's box, and an arrow with the
  // target's name. A move whose targets are not picked (Protect, Earthquake) has no arrow. B takes a choice back
  // and its cell goes with it. Both cells stay while the sent turn waits, whatever the cursor is on and whichever
  // team row shows, and they go when the next turn's choices are asked for. Nothing shows at team preview or once
  // the battle is over. The row's box and its place in the field are in renderer.js (choiceRow) and styles.css.
  function drawLocked() {
    const box = arena.choiceRow();
    if (!box) return;
    const current = state(),
      asked = request();
    const parts =
      !asked || current.ended || atPreview()
        ? []
        : current.pending
          ? sentParts(current.sent)
          : builder && builder.kind !== 'team'
            ? builder.parts
            : [];
    const target = text => `<span class="locked-target"><span aria-hidden="true">→</span> ${text}</span>`;
    const cells = lockedChoices(parts).map((choice, slot) => {
      const user = asked?.side?.pokemon?.[slot];
      if (!choice || !user) return `<div class="locked-cell" data-slot="${slot}" data-empty="true"></div>`;
      let body;
      if (choice.kind === 'switch') {
        const next = asked.side.pokemon[choice.to - 1];
        body = `<span class="locked-switch">Switch</span>${next ? target(nameTag(speciesOf(next))) : ''}`;
      } else {
        const move = asked.active?.[slot]?.moves?.[choice.move - 1];
        const stood = field(slot);
        const aimed =
          choice.loc === 2
            ? stood.foeLeft
            : choice.loc === 1
              ? stood.foeRight
              : choice.loc < 0
                ? (pokemon => (pokemon ? {name: speciesOf(pokemon)} : null))(ownAt(-choice.loc - 1))
                : null;
        body = `${choice.mega ? '<span class="locked-mega">MEGA</span>' : ''}<span class="move-chip locked-move" data-type="${escape(move ? moveType(move.id) : '')}">${escape(move ? move.move || moveName(move.id) : `Move ${choice.move}`)}</span>${aimed ? target(nameTag(aimed.name)) : ''}`;
      }
      return `<div class="locked-cell" data-slot="${slot}" data-empty="false"><b class="locked-user">${nameTag(speciesOf(user))}</b>${body}</div>`;
    });
    setHtml(box, cells.join(''));
  }

  // The whole control panel. views/battle-screen.js calls this from redraw() whenever the room is a doubles battle,
  // which is after every message from the server, every step of the field's animation, and every button of this file:
  // the team rows follow the animation (HP bars, who is on the field), and so do the target cells, which name who
  // stands where. It is the only function that calls drawRow() and drawRosters().
  function draw(focusId = '') {
    sync();
    const current = state(),
      now = step();
    const disabled = choicesOff();
    // Where a button asked the cursor to go. It is read once, so a redraw that starts inside this one leaves it alone.
    let want = wish;
    wish = '';
    // A new request puts the cursor on the first thing to press, once, unless a view is open or the cursor sits on a
    // team row by choice (looking at the opponent while the turn starts).
    const key = `${current.room}|${current.request?.rqid}`;
    if (key !== landed && !modal.open && ['team', 'move', 'switch'].includes(now.kind)) {
      const first = !landed.startsWith(`${current.room}|`),
        fromPreview = landedAtPreview;
      landed = key;
      landedAtPreview = atPreview();
      // After team preview the cursor always goes home: it sat on a team button only because preview has no move row.
      if (first || fromPreview || !/^(switch|opponent)-\d+$/.test(focusId)) {
        shownSide = 'own';
        preview = null;
        want = 'home';
      }
    }
    $('choices').dataset.pending = String(!!current.pending);
    $('choices').dataset.waiting = String(!disabled && !!current.request?.wait);
    $('undo').hidden = true;
    $('undo').disabled = !(
      current.pending &&
      current.request &&
      !current.request.noCancel &&
      current.authenticated &&
      !current.recovering &&
      !current.ended
    );
    $('undo').onclick = () => cancel();
    const endControls = current.ended ? ctx.replayRow() : '';
    const shell = `${endControls}<div class="moves" data-doubles="true" role="group" aria-label="Moves"></div>
    <div class="team-row" data-side="own"><span class="team-label">You</span><div id="roster" class="team" role="group" aria-label="Your Pokémon"></div></div>
    <div class="team-row" data-side="opponent"><span class="team-label">Foe</span><div id="opponent-roster" class="team" role="group" aria-label="Opponent’s Pokémon"></div></div>`;
    // The rows' frame is written only when it changed (the replay row appearing), so a redraw during the field's
    // animation leaves the cursor in its row. Tera and Cancel keep their nodes through a write, as in a random battle.
    if (!holds($('choices'), shell)) {
      $('action-slots').append($('tera'), $('undo'));
      setHtml($('choices'), shell);
    }
    for (const row of document.querySelectorAll('.team-row')) row.hidden = row.dataset.side !== shownSide;
    // The order places the cursor. The move row is drawn first. When home is in the move row or among the targets,
    // the cursor goes there before the team rows are drawn: drawn first, they would put the cursor back on the team
    // button that was just pressed, and the move row would show that Pokémon's moves. When home is in a team row
    // (team preview, replacing a fainted Pokémon), only the drawn team row knows which button it is.
    const inTeamRow = homeInTeamRow();
    drawRow();
    if (want === 'home' && !inTeamRow) placeHome();
    drawRosters();
    if (want === 'home' && inTeamRow) placeHome();
    // The bumper to their row: the cursor lands on their ringed Pokémon, so the ring stays where it was left. Before
    // v1.78.0 it landed on their first Pokémon on the field.
    if (want === 'foe' || want === 'foeOnField')
      (
        (want === 'foe' ? $(`opponent-${rings().foe}`) : null) ||
        document.querySelector('#opponent-roster [data-active="true"]') ||
        document.querySelector('#opponent-roster button')
      )?.focus({preventScroll: true});
    if (endControls) ctx.wireReplayRow();
    drawLocked();
  }
  function reset() {
    builder = null;
    preview = null;
    shownSide = 'own';
    landed = '';
    landedAtPreview = false;
    wish = '';
    aimedId = '';
    ownRing = 0;
    foeRing = 0;
    lastMoves.clear();
  }
  return {draw, reset, note, showTeam, focusHome, cancel, rest, info, moveEntry, matchup, rings, calcPick};
}
