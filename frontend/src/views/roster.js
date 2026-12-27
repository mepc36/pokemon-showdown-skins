// The two team rows (your six Pokémon and theirs) and switching between them.
import {availableChoices} from '../protocol.mjs';
import {itemIcon} from '../info-components.mjs';
import {effectName, rosterOrder} from '../information.mjs';
import {app} from '../app-state.js';
import {$, escape, nameTag, btn, modal, setHtml} from '../ui.js';
import {doublesMode, currentRequest, inferSets, ownTeam} from '../battle-state.js';
import {checkSetsData} from '../sets-watch.js';
import {focusFirstMove, setFoeMovePreview, setFoeRing} from './move-row.js';
import {choose, redraw} from './battle-screen.js';

// Nothing can be chosen while signed out, recovering, after the battle, or without a request.
export const choicesDisabled = request =>
  !app.fixture && (!app.state.authenticated || app.state.recovering || app.state.ended || !request);
// The two team rows of a random battle. redraw() calls this; a doubles battle's rows are drawn by doubles-view.js.
export function renderRoster() {
  if (!$('roster')) return;
  const focusId = document.activeElement?.id;
  const request = currentRequest();
  const disabled = choicesDisabled(request);
  const choices = availableChoices(request);
  // The Pokémon chosen to come in is shaded until the server answers.
  const chosenSwitch =
    !app.fixture && app.state.pending && app.state.chosen?.kind === 'switch' ? (app.state.chosen.index ?? null) : null;
  const foeTeraSpent = app.arena.opponents().some(slot => slot.terastallized);
  checkSetsData();
  for (const rosterSide of ['own', 'opponent']) {
    const roster = $(rosterSide === 'own' ? 'roster' : 'opponent-roster');
    const team =
      rosterSide === 'own'
        ? rosterOrder(
            ownTeam().map((p, i) => {
              const shown = app.arena.ownHealth(p);
              const itemState = app.arena.ownItemState(p);
              return {
                index: i + 1,
                serverIndex: p.serverIndex,
                name: p.details.split(',')[0],
                revealed: true,
                fainted: shown.fainted,
                active: app.arena.ownActive(p),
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
        : rosterOrder(app.arena.opponents());
    // Between battles your row keeps six empty slots so the field above never resizes.
    if (rosterSide === 'own' && !app.fixture && !team.length)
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
    const html = team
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
          ? `<span class="picon" aria-hidden="true" style="${escape(app.arena.icon(p.name))}"></span>`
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
    // A row is written only when it changed, so the cursor on one of its buttons stays there while the field animates.
    setHtml(roster, html);
    // The two rings (app-state.js), drawn like the cursor (styles.css): their ringed Pokémon's team button, or their
    // Pokémon on the field with the ring at rest; and your ringed Pokémon's button when it is not the one on the field.
    for (const button of roster.querySelectorAll('button[id]')) {
      const place = Number(button.id.match(/-(\d+)$/)?.[1]);
      button.dataset.ring = String(
        rosterSide === 'own'
          ? !!app.ownRing && place === app.ownRing
          : app.foeRing
            ? place === app.foeRing
            : button.dataset.active === 'true',
      );
    }
    // A on a roster button only switches. The Pokémon's page opens with R3 alone, so A does nothing on the active
    // Pokémon, a fainted one, or an opponent.
    for (const p of team)
      $(`${rosterSide === 'own' ? 'switch' : 'opponent'}-${p.index}`).onclick = () => {
        if (rosterSide === 'own' && p.canSwitch) choose('switch', p.serverIndex);
      };
  }
  if (!modal.open && focusId) $(focusId)?.focus({preventScroll: true});
}
// One team row shows at a time; the top bumpers (4 and 5) or the keys 1 and 2 pick one. The right stick does nothing.
// Focus always lands on the shown side's active Pokémon, wherever the cursor was.
export function showTeam(side) {
  if (doublesMode()) {
    app.doublesView.showTeam(side);
    return;
  }
  // The bumper pressed while their row already shows goes to their Pokémon on the field, and their ring with it.
  // Going back to your own row leaves both rings where they are (v1.83.0; Martin, 2026-12-26: "undo feature where
  // flipping from their side to my side resets cursors to active mons"; v1.81.0 and v1.82.0 put both back to rest
  // there). B puts them back now, one a press (restStep below; the bottom right trigger did until v1.89.0).
  const fromOtherRow = app.shownTeam !== side;
  app.shownTeam = side;
  const focused = document.activeElement?.id.match(/^(switch|opponent)-(\d+)$/);
  redraw();
  // Their active Pokémon just fainted and no replacement is in yet: nobody is active, so the cursor lands on the fainted one in the first cell.
  const justFainted =
    side === 'opponent' ? document.querySelector('#opponent-roster button:first-child[data-fainted="true"]') : null;
  // The bumper to their row lands the cursor on their ringed Pokémon, so the ring stays where it was left (v1.79.0);
  // with the ring at rest that is their Pokémon on the field, as before.
  const active =
    (side === 'opponent' && fromOtherRow && app.foeRing ? $(`opponent-${app.foeRing}`) : null) ||
    document.querySelector(`.team-row[data-side="${side}"] [data-active="true"]`) ||
    justFainted ||
    $(`${side === 'own' ? 'switch' : 'opponent'}-${focused?.[2] || 1}`);
  // Flipping to the opponent lands on their active Pokémon's roster button; the move row shows that Pokémon's moves.
  const foeIndex = Number(active?.id.match(/^opponent-(\d+)$/)?.[1]);
  if (foeIndex) {
    setFoeRing(foeIndex);
    setFoeMovePreview(foeIndex);
  }
  // Flipping back to the own side lands on the active Pokémon's first move, like B does.
  if (side === 'own' && !modal.open && document.querySelector('#choices .moves > button[id^="move-"]'))
    focusFirstMove();
  // The button is looked up again by its id: the two previews above each redraw.
  else $(active?.id || '')?.focus({preventScroll: true});
  app.arena?.resize();
}
// B on the battle view puts the view back to rest, one step a press (v1.89.0; Martin, 2026-12-27: "repetitions of B
// would reset the UI view to its resting state. resting state here means cursor on ym active mon, cursor oin their
// active mon, and no move selected"). Each press does the first of his three steps that changes something:
//   1. Their ring goes back to their active Pokémon, and the team row that shows stays. While their row shows, the
//      cursor goes to their active Pokémon's team button and the move row shows its moves again. He first wrote "move
//      from their side to mine, reset their side cursor to their active mon" for this step, saw it built as one press,
//      and changed it the same day: "the first b shoudl reset their side cursor to active mon, but still stay on
//      their side. l;eave everything else as is".
//   2. "reset my side cursor to my active mon". From their row that is one press with the way to your own row: your
//      row shows, your ring goes back, and the cursor stands on your active Pokémon's first move. The second commit
//      of v1.89.0 took two presses for it, and he said: "It should still just be 3. 1. their side, active mon 2. my
//      side, active mon 3. deselect move".
//   3. "deselect my active mon's chsoen move (and tera, if selected)". That one is in main.js, after this.
// Three presses are the most. With both rings off rest on your own side the rings take two of them, one each ("I
// think 2 right?").
// The take-back is the last step, and he chose that over taking back first: "I really think that the last thing b
// should take back is move selection. This would allow us to save time by not having to reselect move."
// Until v1.89.0 the bottom right trigger (ZR) put both rings back at once (v1.83.0), and B took a choice back first.
// This does steps 1 and 2 for a random battle and answers whether it did one; a VGC battle has its own (cancel in
// doubles-view.js). On your own row the cursor goes to your active Pokémon's first move after step 2 when it stood
// on the bench Pokémon your ring just left; otherwise it stays.
// Your active Pokémon is your Pokémon on the field whose move is being picked.
export function restStep() {
  // A ring left on a Pokémon that has since come out on the field is at rest already.
  if (app.foeRing && app.arena?.opponents()[app.foeRing - 1]?.active) app.foeRing = null;
  if (app.ownRing && ownTeam()[app.ownRing - 1]?.active) app.ownRing = null;
  if (app.foeRing) {
    app.foeRing = null;
    // Their row shows: the bumper's own way to their Pokémon on the field puts the cursor on its team button and its
    // moves in the move row. Your row shows: only the ring moves, and the cursor stays.
    if (app.shownTeam === 'opponent') showTeam('opponent');
    else redraw();
    return true;
  }
  if (app.shownTeam === 'opponent') {
    app.ownRing = null;
    showTeam('own');
    focusFirstMove();
    return true;
  }
  if (app.ownRing) {
    app.ownRing = null;
    redraw();
    if (app.previewIndex) focusFirstMove();
    return true;
  }
  return false;
}
