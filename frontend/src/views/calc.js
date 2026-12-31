// The damage calc view (v1.82.0; Martin, 2026-12-21: "can we make it so zR or zL makes a modal pop up witht he dmg
// calc for the move that the cursor is currently on against the mon that the other cursor is currently on? And show
// warnign modal saying "Move not selected" etc etc. if not possible bc cursor is not over move slot or sth.").
//
// What opens it: the bottom left trigger of the controller (ZL), and the key D. The same button closes it, and so
// does B. (v1.95.0; Martin, 2026-12-28: "Move damage calc to zl". ZL opened it in v1.83.0 to v1.88.0 too; in v1.89.0
// to v1.94.0 the bottom right trigger, ZR, did, and in v1.82.0 both triggers did.)
// What it calculates: the move under the cursor, into the Pokémon the other side's ring is on.
//   one of your moves       your Pokémon into their ringed Pokémon
//   one of their moves      their Pokémon into your ringed Pokémon (Martin, 2026-12-22: yes)
//   anything else           the view says "Move not selected." and shows no numbers; with no battle on the battle
//                           view nothing opens at all (v1.90.0, openCalc below)
// What it shows, from the top (the mockup he approved on 2026-12-22):
//   the pair        the attacker, the move, an arrow, the defender and the HP it has now
//   the result      the damage as a share of the defender's full HP, like "25.7 – 30.6%" (v1.106.0 again; v1.105.0
//                   alone showed the share of the HP that was left, which he found too confusing), and under it the
//                   knockout in the words of Showdown's own calculator ("78.1% chance to 3HKO"), counted from the HP
//                   it has now
//   two tables      one for each Pokémon, always the same shape: the six stats across, and two rows under them. In a
//                   VGC battle the rows are "Points" and "Nature" (a green "+" under the stat the nature raises, a
//                   red "−" under the one it lowers; the nature's name stands nowhere, as he asked). In a random
//                   battle they are "EVs" and "IVs". The columns of the stats this calc reads are white, the rest of
//                   the spread is gray (Martin: "we NEED abolsutely NEED to amke sure its SUPER EASY to tell what
//                   nature ivs and evs we're taking into account").
//   Showdown's line the calculator's own sentence for the calc
//   the set buttons one for each spread their Pokémon can have (damage-calc.mjs). The calc above them is the one of
//                   the button the cursor is on: it changes as the cursor lands on a button, with no press of A
//                   (Martin, 2026-12-22: yes). Left and Right move the cursor along them, and it never leaves them:
//                   the first and the last button are ends, and Up and Down do nothing. A tap on a button picks it.
// Your side is exact. Their side is what the battle has shown and, for the rest, the set of the button.
//
// The view follows the battle while it is open: redraw() in battle-screen.js calls refreshCalc(), which works the
// calc out again for the same move and the same two Pokémon.
import championsData from '../champions-moves.json';
import {app} from '../app-state.js';
import {$, escape, btn, nameTag, modal, showModal, setHtml} from '../ui.js';
import {doublesMode, ownTeam, knownMoves, sets, vgcSets, inferSets, teraSpent, ownNatures} from '../battle-state.js';
import {moveInformation, megaFormOf, isMegaForm, baseSpeciesId, baseSpeciesName} from '../information.mjs';
import {roomFormat} from '../protocol.mjs';
import {vgcRegulation} from '../formats.mjs';
import {setsFor} from '../vgc-sets.mjs';
import {foeMoveSlots} from './move-row.js';
import {reportWarning} from './errors.js';

// The calculator is a large package, so it is loaded apart from the app's own code: once, in the background, after
// the app has started (main.js), and here when the view is opened before that has finished.
let tools = null;
let loading = null;
export function loadCalc() {
  loading ||= import('../damage-calc.mjs').then(
    loaded => {
      tools = loaded;
      return loaded;
    },
    // A load that failed (the network dropped) is tried again the next time the view is opened.
    error => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

// What is on screen: the pick the view was opened for, the last answer for it, and the number of the picked button.
let pick = null,
  shown = null,
  pickedSet = 0;

// What the cursor is on in a random battle, as {attacks, own, foe, moveId}: whose move it is, the place of your
// Pokémon in your team, the number of theirs in their team, and the move. null when the cursor is on no move.
// A VGC battle answers the same question itself (calcPick in doubles-view.js).
function randomPick() {
  const id = document.activeElement?.id || '';
  const team = ownTeam();
  const onField = team.findIndex(pokemon => app.arena.ownActive(pokemon)) + 1;
  const theirs = app.foeRing || app.arena.opponents().find(slot => slot.active)?.index || 0;
  const move = app.shownMoves.find(found => found.index === Number(id.match(/^move-(\d+)$/)?.[1]));
  if (move?.id) return {attacks: 'own', own: onField, foe: theirs, moveId: move.id};
  const previewed = Number(id.match(/^preview-move-(\d+)$/)?.[1]);
  if (!previewed) return null;
  // A grayed move belongs to their previewed Pokémon, or to your previewed Pokémon on the bench.
  if (app.foeMoveIndex) {
    const foeMove = foeMoveSlots(app.arena.opponents()[app.foeMoveIndex - 1], app.foeMoveOffset).moves[previewed - 1];
    return foeMove?.id
      ? {attacks: 'foe', own: app.ownRing || onField, foe: app.foeMoveIndex, moveId: foeMove.id}
      : null;
  }
  const benchMove = app.previewIndex ? knownMoves('own', app.previewIndex)[previewed - 1] : null;
  return benchMove ? {attacks: 'own', own: app.previewIndex, foe: theirs, moveId: benchMove.id} : null;
}

// The whole calc for a pick: {note} when there is nothing to calculate, with the sentence the view says instead, or
// {attacker, defender, move, hp, buttons}.
function work(picked) {
  const format = doublesMode() ? 'vgc' : 'random';
  const entry = ownTeam()[picked.own - 1];
  let own = entry ? app.arena.calcMon('own', entry.serverIndex) : null;
  let theirs = picked.foe ? app.arena.calcMon('foe', picked.foe) : null;
  if (!own || !theirs) return {note: 'No Pokémon to compare with.'};
  // A Pokémon that has fainted attacks nobody. One that has fainted can still be attacked in the calc (v1.107.0;
  // Martin, 2026-12-31: "allow me to do dmg calcs against fainted pokemon"): it is calculated as it would stand at
  // full HP with no status, so the knockout words say what the move does to that Pokémon from a full bar. Before,
  // the view only said that the Pokémon had fainted.
  const theirsAttacks = picked.attacks === 'foe';
  const attacking = theirsAttacks ? theirs : own;
  if (attacking.fainted) return {note: `${attacking.name} has fainted.`};
  const defenderFainted = !!(theirsAttacks ? own : theirs).fainted;
  const revived = mon =>
    mon.hp.max > 0
      ? {...mon, status: '', hp: {current: mon.hp.max, max: mon.hp.max}}
      : {...mon, status: '', hp: {percent: 100}};
  if (defenderFainted) {
    if (theirsAttacks) own = revived(own);
    else theirs = revived(theirs);
  }
  if (!own.stats) return {note: `The stats of ${own.name} are not known yet.`};
  const changes = format === 'vgc' ? championsData.moves[picked.moveId] || {} : {};
  const known = moveInformation(picked.moveId, null, changes);
  const move = {
    name: known.name,
    basePower: Number(known.power) || 0,
    type: known.type,
    category: known.category,
    changes,
  };
  // Your spread, worked out from your exact stats. A VGC battle also needs your nature, which the server never
  // tells: it is the one of the team the app sent.
  const nature =
    format === 'vgc'
      ? ownNatures().find(([species]) => baseSpeciesId(species) === baseSpeciesId(own.name))?.[1] || ''
      : '';
  const spread =
    format === 'vgc'
      ? tools.championsSpread(own.species.baseStats, own.stats, nature)
      : tools.randomSpread(own.species.baseStats, own.level, own.stats);
  // The offline preview's test battle has made-up stats, so it is left out.
  if (!spread.exact && !app.fixture)
    reportWarning(
      `calc-spread-${own.name}`,
      `Damage calc: the stats of ${own.name} fit no spread, so its numbers can be off.`,
    );
  // What you have chosen for this turn counts for your Pokémon: Tera in a random battle, Mega in a VGC battle.
  if (format === 'random' && app.tera && !teraSpent() && own.onField && own.teraOption && !own.teraType)
    own = {...own, teraType: own.teraOption, types: []};
  const megaForm = name => {
    const form = app.arena.calcSpecies(name);
    return {name, species: form, types: [], megaAbility: form.ability};
  };
  if (format === 'vgc' && picked.megaSlots?.includes(entry.serverIndex) && !isMegaForm(own.name)) {
    const mega = megaFormOf(own.item, own.name);
    if (mega) {
      const form = megaForm(mega);
      own = {...own, name: form.name, species: form.species, types: [], ability: form.megaAbility || own.ability};
    }
  }
  // Their spreads: one for each role that is left in a random battle, and Smogon's sets with the two bounds in a VGC
  // battle.
  let variants;
  if (format === 'random') {
    const slot = app.arena.opponents()[picked.foe - 1];
    const inference = slot?.revealed && sets.snapshot ? inferSets(slot) : null;
    variants = tools.randomVariants(
      (inference?.sets || []).flatMap(set => set.roles),
      theirs,
    );
  } else {
    const listed = setsFor(
      vgcSets.snapshot,
      [theirs.name, baseSpeciesName(theirs.name)],
      vgcRegulation(roomFormat(app.state.room)),
    );
    // Their Pokémon that holds its Mega Stone and has not Mega Evolved is calculated as its Mega (Martin, 2026-12-22:
    // yes), unless their team's one Mega Evolution is used up. The item is the one the battle or a sheet showed,
    // and otherwise the set's.
    const megaSpent = app.arena.opponentsPlain().some(slot => slot.revealed && isMegaForm(slot.name));
    variants = tools.vgcVariants(listed, theirs).map(variant => {
      const mega = megaSpent ? '' : megaFormOf(variant.items[0], theirs.name);
      if (!mega) return variant;
      const form = megaForm(mega);
      return {
        ...variant,
        form: {name: form.name, species: form.species, types: []},
        abilities: form.megaAbility ? [form.megaAbility] : variant.abilities,
      };
    });
  }
  const answer = tools.damageCalc({
    format,
    own: {...own, spread},
    theirs,
    theirsAttacks,
    move,
    field: app.arena.calcField(own.ident, theirs.ident),
    variants,
  });
  if (answer.kind === 'status') return {note: `${move.name} is a status move. It deals no damage.`};
  const [attacker, defender] = theirsAttacks ? [theirs, own] : [own, theirs];
  const hp = defender.hp.percent ?? (defender.hp.current / defender.hp.max) * 100;
  return {
    attacker: attacker.name,
    defender: defender.name,
    move: move.name,
    hp: Math.max(1, Math.round(hp)),
    // The defender has fainted and is calculated at full HP: the top line says so.
    fainted: defenderFainted,
    // The name over each table: their Pokémon's is the form the button calculates.
    buttons: answer.buttons.map((button, at) => {
      const theirName = variants[at].form?.name || theirs.name;
      return {
        ...button,
        attackerName: theirsAttacks ? theirName : own.name,
        defenderName: theirsAttacks ? own.name : theirName,
      };
    }),
  };
}

const STAT_ORDER = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const STAT_WORDS = {hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe'};
const icon = name => `<span class="picon" aria-hidden="true" style="${escape(app.arena.icon(name))}"></span>`;
// One Pokémon's table. A stat the calc reads has data-read; a nature's cell has data-way.
const table = (name, data) =>
  `<div class="calc-side"><h4>${nameTag(name)}</h4><table class="calc-table"><thead><tr><th></th>${STAT_ORDER.map(
    stat => `<th scope="col"${data.read.includes(stat) ? ' data-read="true"' : ''}>${STAT_WORDS[stat]}</th>`,
  ).join('')}</tr></thead><tbody>${data.rows
    .map(
      row =>
        `<tr><th scope="row">${escape(row.label)}</th>${row.cells
          .map(
            (cell, at) =>
              `<td${cell.way ? ` data-way="${cell.way}" aria-label="${cell.way === 'up' ? 'raised' : 'lowered'}"` : ''}${data.read.includes(STAT_ORDER[at]) ? ' data-read="true"' : ''}>${escape(cell.text)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('')}</tbody></table></div>`;
// The calc of one button: the result, the two tables and Showdown's line.
function buttonHtml(button) {
  const range = button.low === button.high ? `${button.low}%` : `${button.low} – ${button.high}%`;
  // A role's items and abilities can give two knockouts and two lines: the lowest result and the highest.
  const both = (list, words) =>
    list.length > 1 ? list.map((text, at) => `${at ? 'Highest' : 'Lowest'}: ${text}`) : list.length ? list : words;
  return `<div class="calc-result"><strong>${escape(range)}</strong><div class="calc-kos">${both(
    button.kos,
    button.high > 0 ? [] : ['No damage'],
  )
    .map(text => `<span>${escape(text)}</span>`)
    .join('')}</div></div>
    <div class="calc-tables">${table(button.attackerName, button.attacker)}${table(button.defenderName, button.defender)}</div>
    <div class="calc-lines">${both(button.lines, [])
      .map(text => `<p class="calc-line">${escape(text)}</p>`)
      .join('')}</div>`;
}
const note = (first, second = '') =>
  `<div class="calc-note"><p>${escape(first)}</p>${second ? `<p class="small">${escape(second)}</p>` : ''}</div>`;

// Draws the view for what `shown` holds. The set buttons are written with the rest; the calc of the picked button is
// written into its own box, so the cursor moving along the buttons never writes the buttons again.
function draw() {
  listen();
  if (shown.note) {
    showModal('Damage calc', note(shown.note, shown.hint), 'calc');
    return;
  }
  pickedSet = Math.max(0, Math.min(pickedSet, shown.buttons.length - 1));
  showModal(
    'Damage calc',
    `<div class="calc" data-format="${doublesMode() ? 'vgc' : 'random'}"><div class="calc-pair"><span class="calc-mon">${icon(shown.attacker)}${nameTag(shown.attacker)}</span><span class="calc-move">${escape(shown.move)}</span><span class="calc-arrow" aria-hidden="true">→</span><span class="calc-mon">${icon(shown.defender)}${nameTag(shown.defender)}<small class="calc-hp">${shown.fainted ? 'Fainted · ' : ''}${shown.hp}% HP</small></span></div>
    <div id="calc-shown"></div>
    <div id="calc-sets" class="calc-sets" role="group" aria-label="Sets">${shown.buttons
      .map((button, at) => btn(`calc-set-${at + 1}`, escape(button.label), 'calc-sets'))
      .join('')}</div></div>`,
    'calc',
  );
  setHtml($('calc-shown'), buttonHtml(shown.buttons[pickedSet]));
  // The cursor is on the picked button, and nowhere else in this view.
  if (!document.activeElement?.id?.startsWith('calc-set-'))
    $(`calc-set-${pickedSet + 1}`)?.focus({preventScroll: true});
}
// The button the cursor or a finger is on becomes the picked one, and the calc above the buttons becomes its calc.
function pickSet(at) {
  if (!shown?.buttons?.[at]) return;
  pickedSet = at;
  setHtml($('calc-shown'), buttonHtml(shown.buttons[at]));
}
const setOf = target => Number(target?.closest?.('#calc-sets button')?.id.match(/^calc-set-(\d+)$/)?.[1] || 0) - 1;
// The dialog listens for the cursor and for a tap on a set button from the first time the view is drawn.
let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  modal.addEventListener('focusin', event => {
    if (modal.dataset.view === 'calc' && setOf(event.target) >= 0) pickSet(setOf(event.target));
  });
  // A finger's tap does not always move the cursor onto a button (the iPad), so a tap puts it there.
  modal.addEventListener('click', event => {
    if (modal.dataset.view !== 'calc' || setOf(event.target) < 0) return;
    $(`calc-set-${setOf(event.target) + 1}`).focus({preventScroll: true});
    pickSet(setOf(event.target));
  });
}
// Left and Right in the view: the cursor goes to the next set button on that side and stops at the first and the
// last one. `step` is 1 for the right and -1 for the left.
export function stepCalcSet(step) {
  if (!shown?.buttons) return;
  $(`calc-set-${pickedSet + 1 + step}`)?.focus({preventScroll: true});
}

// Opens the view for whatever the cursor is on. The cursor is read first: opening the view moves it.
// With no battle on the battle view the button does nothing, and no view opens (v1.90.0; Martin, 2026-12-27: "ignore
// dmg calc button outside of in progress battles. ie do not show no move selected modal just fail quietly"). That is
// with no battle, during a search, and at a VGC team preview, where no move row is drawn and the cursor can stand on
// no move. The offline preview is a recorded battle and counts as one under way.
// A battle that is over counts as one on the view (v1.105.0; Martin, 2026-12-30: "bug == cant run dmg calcs during
// replays"): right after it ended, while its replay plays or is paused, and a saved battle played again from the
// Replays view. The calc is then the one of the turn on screen: the field, both Pokémon's HP, boosts and status are
// read from the battlefield, which a replay puts back to that turn. v1.90.0 to v1.104.0 opened nothing there.
const battleOnView = () => app.fixture || (!!app.state.room && !app.state.request?.teamPreview);
export async function openCalc() {
  // With the option "Open the damage calc with ZL" switched off (v1.94.0) the button does nothing, as outside a battle.
  if (!app.arena || !battleOnView() || !app.options.damageCalc) return;
  const picked = doublesMode() ? app.doublesView.calcPick() : randomPick();
  pick = picked;
  pickedSet = 0;
  if (!picked) {
    shown = {note: 'Move not selected.', hint: 'Put the cursor on a move, then open the damage calc.'};
    draw();
    return;
  }
  if (!tools) await loadCalc();
  if (pick !== picked) return;
  shown = work(picked);
  draw();
}
// The battle moved on while the view is open: the same calc is worked out again from what the battle shows now.
export function refreshCalc() {
  if (!modal.open || modal.dataset.view !== 'calc' || !pick || !tools) return;
  shown = work(pick);
  draw();
}
