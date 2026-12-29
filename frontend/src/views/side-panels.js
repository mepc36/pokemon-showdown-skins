// The two side panels beside the field: your Pokémon on the left and theirs on the right. Each panel is about its own
// Pokémon (v1.85.0; Martin, 2026-12-26): from the top its name, its item, its Tera type (a random battle), its ability,
// its nature (a VGC battle), its Speed row, and at the bottom its moves into the other panel's Pokémon.
import championsData from '../champions-moves.json';
import {narrowSets, certainMoves, knowsFourMoves} from '../possible-sets.mjs';
import {itemIcon} from '../info-components.mjs';
import {moveGroup} from '../move-groups.mjs';
import {panelRows, factorLabel, hitsEachTarget} from '../immunity.mjs';
import {orderTheirMoves, stabTypes} from '../move-order.mjs';
import {
  moveInformation,
  effectName,
  speciesInformation,
  natureEffect,
  championsStatRange,
  statMarks,
  baseSpeciesId,
} from '../information.mjs';
import {sentNatures} from '../teams.mjs';
import {app} from '../app-state.js';
import {$, escape, nameTag} from '../ui.js';
import {doublesMode, sets, inferSets, teraSpent, ownTeam, knownMoves, foeLockedMove} from '../battle-state.js';

// The parts both kinds of battle build their side panels from. They only turn values into markup.
// range: the value is a range like "101–133", which is drawn smaller so both numbers fit the box.
// mark: ⚔️ or 🛡️ before the label, in a random battle's stat rows (statMarks in information.mjs).
const box = (label, value, estimate = false, cue = '', range = false, mark = '') =>
  `<div class="stat-box" data-stat="${cue}"${range ? ' data-range="true"' : ''}${mark ? ' data-mark="true"' : ''}><small>${mark ? `<span class="stat-mark" aria-hidden="true">${mark}</span>` : ''}${escape(label)}</small><strong>${value == null ? '—' : `${estimate ? '~' : ''}${escape(value)}`}</strong></div>`;
// A panel is about one Pokémon, and its name alone stands at the top: yours on your panel, theirs on their panel
// (v1.85.0; Martin, 2026-12-26: "Hide the name of attacker or defender on side panels. Only show either my Mon info
// or their Mon info"). Before, both names stood there, the attacker's over ⚔️ and the defender's over 🛡️.
const nameLine = name => `<h4 class="matchup-names"><span>${nameTag(name, 'form-tag panel-form-tag')}</span></h4>`;
// The ability's row (v1.85.0; Martin, 2026-12-26: "Add Pokemon's ability to side panel"): the ability's name on one
// line. While theirs is not known, every ability it can still have stands there, with " / " between two; a line too
// wide for the panel steps its letters down (fitAbility). The row keeps its room while nothing is known.
// The row has no word before the name; the team buttons print abilities the same way.
const abilityLine = (abilities = []) =>
  `<div class="matchup-ability" data-known="${abilities.length === 1}"${abilities.length ? ` role="img" aria-label="${abilities.length === 1 ? 'Ability' : 'Possible abilities'}: ${escape(abilities.join(', '))}"` : ''}><span>${abilities.map(escape).join(' / ')}</span></div>`;
const abilityNames = list => [...new Set(list.filter(Boolean).map(name => effectName('abilities', name) || name))];
// Feature flag (v1.70.0; Martin, 2026-12-18: "get rid of the roles at the top of each side panel, like role unknown or
// bulky attacker"; 2026-12-17: "Dont delete them just hide and show them. Use a feature flag to do so. Hide them for
// now. ... Im doing this bc i might want them back."). false: neither side panel has a role line, and the rows under
// it start 16px higher. Set it to true to show the role line again; nothing else has to change.
const SHOW_ROLE_LINE = false;
// Feature flag (v1.71.0; Martin, 2026-12-21: "hide the atk def spa and spd squares. dont delete just hide"; he asked
// for the flag on 2026-12-17: "Im doing this bc i might want them back. For now though Im trying to free up space to
// make these side panels more readable."). false: the side panels have no Atk and Def row and no SpA and SpD row, in a
// random battle and, since v1.72.0, in a VGC battle. true: both rows show, right above the Speed row; nothing else
// has to change.
// v1.79.0 (Martin, 2026-12-21: "put the 2 atk and def and sp atk and sp def panels back in on both sides", "right
// above the speed, same colorizing for low/hiogh stats"): the flag is true again, in both formats.
// v1.81.0 (Martin, the same evening: "make the move names in side panels bigger. hide the attack sp atk and def sp
// def rows if necessary. Probably it is ... The mvoes are most important thing so they should be biggest and easiest
// to read"): false again, in both formats. Claude first kept the rows and hid a VGC battle's Speed row instead,
// because both rows fitted at the smaller box size; he answered "no, I rather have kept speed row and lost the
// atk/def and sp atk/spdef ones. This is why u have to ask me before u make calls like that on your own". So the two
// rows are hidden and every format has its Speed row. Do not turn this back on without asking him.
// v1.96.0 (Martin, 2026-12-28: "add the rows for atk and sp atk and def and sp def back in. on both sides. above
// speed ... mkl them look like speed does now"): true again, for a random battle. Each panel shows its own Pokémon's
// four stats now (before v1.81.0 a panel showed the other Pokémon's Def and SpD), in white boxes with two marks and
// one colored box (statMarks in information.mjs has his words and the rule).
const SHOW_ATTACK_ROWS = true;
// Feature flags for a VGC battle's stat boxes. Both are false since v1.96.0, so a VGC battle's side panels show no
// stat at all (Martin, 2026-12-28: "In general we want VGC formats to simulate as much as poossible real life
// circumstances"; about the boxes of Atk, Def, SpA, SpD and Speed: "do not show those either. Dont show a speed one
// Either. If its showing now, get rid of it. again we want to simulate real life abttle conditions"). A player at a
// real VGC event sees no stat of either Pokémon. Do not turn either back on without asking him.
//   SHOW_DOUBLES_ATTACK_ROWS  the rows of Atk and Def and of SpA and SpD, colored as they were in v1.79.0.
//   SHOW_DOUBLES_SPEED        the Speed row: your exact Speed, and theirs as the range an open sheet's nature allows.
//                             It was true from v1.81.0 to v1.95.0.
const SHOW_DOUBLES_ATTACK_ROWS = false;
const SHOW_DOUBLES_SPEED = false;
const attackRows = (first, second, shown = SHOW_ATTACK_ROWS) =>
  !shown ? '' : `<div class="stat-pair">${first}</div><div class="stat-pair">${second}</div>`;
// The colors of a pair of stat boxes: the higher of the two green and the lower red; a tie turns both yellow. A value
// that is not known gets no color, and neither does its partner.
const higher = (a, b) =>
  a == null || b == null ? ['', ''] : a === b ? ['tie', 'tie'] : a > b ? ['high', 'low'] : ['low', 'high'];
// Their label starts with a mark that shows at a glance whether the role is known: ❓ until it is, ✅ once it is.
const role = (present, inference, marked = false) =>
  !SHOW_ROLE_LINE
    ? ''
    : `<p class="matchup-role${present && marked && inference?.identified ? ' identified' : ''}">${!present ? '' : `${marked ? `${inference?.identified ? '✅' : '❓'} ` : ''}${inference?.identified ? escape(inference.role) : 'Role Unknown'}`}</p>`;
// Your moves against their Pokémon; every move their remaining sets allow against your Pokémon.
// A damaging move is a row of three parts: the multiplier in a small box (green or red), the move in a box of its
// type's color, then the marks: ✅ for a move they are known to have (seen, or in every remaining set), ❓ for the type
// of a move they may have. Possible moves with the same multiplier and type share one row, and a row with both kinds
// of move shows the ✅ alone (panelRows in immunity.mjs). A "?" after the multiplier means their ability is not
// revealed and the abilities they can still have disagree.
// Among the rows of one multiplier, a move they are known to have (✅) stands above a row of possible moves (❓)
// (v1.97.0; Martin, 2026-12-28), as the known status moves already stand above the possible ones.
// A status move has the status moves' icon 🌀 where the multiplier would be. When the target is immune to the move,
// or the move fails against it, "0x" stands there instead, colored like the 0x of a damaging row.
// A status row carries the mark of its move after the name, by the same rule as a damaging move's type (Martin,
// 2026-11-30); a name too wide for the row with its mark steps its own font down (fitMoveGroups).
//
// A move's box (v1.85.0; Martin, 2026-12-26: "Change move names to be outlined like the type pngs are. Then make the
// color of the box surrounding them match their type"): the move's name in white letters with a dark edge, in a box
// of the type's own color with the type's dark edge, the look of Showdown's type pictures (styles.css has each
// type's two colors, read off those pictures). Every move that is known has a row of its own with its name, in both
// formats: all of your own moves, and theirs that they have shown, that a sheet lists or that every remaining set
// has (✅). A status move's name stands in the same kind of box.
// The multiplier keeps its small box at the left. He first asked for colored letters and no multipliers ("get rid of
// multipliers like 2x etc at start of row"), saw that mocked up, and took it back: "lets just go back to what we do
// today -- marking it in a small box to left of move with 4x, 2x, etc."
// What stood here before: v1.79.0 to v1.84.0 printed a known move's name in plain black text ("Keep all the move names
// black"), and a row of possible moves showed Showdown's type picture from public/types.
// `centered` is kept for the callers; since v1.85.0 every list is as wide as its panel, so the boxes line up.
const moveName = row =>
  `<span class="panel-move move-chip" data-type="${escape(row.type)}" title="${escape(row.type)}">${escape(row.name)}</span>`;
// A row of possible moves (❓, a random battle's sets data) has no name to print, because nobody knows which of the
// possible moves they have: its box holds the type's name in capitals, drawn like a move's box.
const typeChip = row =>
  `<span class="move-chip type-chip" data-type="${escape(row.type)}" role="img" aria-label="${escape(row.type)}">${escape(row.type)}</span>`;
const KNOWN_MOVES = entry => entry.cue !== '❓';
// `ordered` keeps the rows in the order the moves came in (their panel in a VGC battle; panelRows has the reason).
const groups = (entries, ally = false, centered = false, ordered = false) =>
  `<div class="matchup-moves${centered ? ' centered' : ''}">${panelRows(entries, {named: KNOWN_MOVES, ordered})
    .map(row =>
      row.kind === 'type'
        ? `<p class="move-line type-row${row.name ? ' name-row' : ''}"${ally ? ' data-ally="true"' : ''} data-factor="${row.label}" data-uncertain="${row.uncertain}" data-type="${escape(row.type)}" data-out="${row.out}"><b class="factor">${row.label}${row.uncertain ? '?' : ''}</b>${row.name ? moveName(row) : typeChip(row)}<span class="row-cues">${row.cues.join('')}</span></p>`
        : `<p class="move-line status-row"${ally ? ' data-ally="true"' : ''} data-blocked="${row.blocked}"${row.blocked ? ' data-factor="0x"' : ''} data-move="${escape(row.id)}" data-out="${row.out}"><b class="factor">${row.blocked ? '0x' : '<span class="status-icon" aria-hidden="true">🌀</span>'}</b><span class="status-name move-chip" data-type="${escape(row.type || '')}">${escape(row.name)}</span>${row.cue ? `<span class="row-cues">${row.cue}</span>` : ''}</p>`,
    )
    .join('')}</div>`;
// The Tera type, for the panel's attacker. In a random battle it stands in a row of its own under the item's row
// (teraLine, v1.76.0; in v1.71.0 to v1.75.0 it stood right after the item in one shared row). open: nobody on that side has Terastallized, so the gem shows in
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
// The item, for the panel's attacker. In a random battle it stands in a row of its own under the moves (heldRow;
// in v1.71.0 to v1.75.0 the Tera type stood after it in the same row). It shows icons only,
// never an item's name (Martin, 2026-11-30: "dont print names of items, just the item icon"); the name is the icon's title.
// It carries no ✅ and no ❓: one icon alone says the item is known, several icons say it is not.
//   held      the item's icon: yours, or theirs once it is known, because the battle showed it or because their remaining
//             sets allow only one
//   lost      🚫 and the lost item's icon in gray: the Pokémon holds nothing now (Knock Off, a berry it ate)
//   possible  the icon of every item their remaining sets allow, side by side, until the item is known
//   none      nothing
const itemRow = ({held = '', lost = '', possible = []} = {}) =>
  held
    ? `<div class="matchup-item" data-state="held" role="img" aria-label="Item: ${escape(effectName('items', held) || held)}">${itemIcon(held, 'item-icon panel-item')}</div>`
    : lost
      ? `<div class="matchup-item" data-state="lost" role="img" aria-label="Lost ${escape(effectName('items', lost) || lost)}"><span class="item-lost" aria-hidden="true">🚫</span>${itemIcon(lost, 'item-icon panel-item')}</div>`
      : possible.length
        ? `<div class="matchup-item" data-state="possible" role="img" aria-label="Possible items: ${escape(possible.join(', '))}"><span class="item-icons">${possible.map(name => itemIcon(name, 'item-icon panel-item')).join('')}</span></div>`
        : '<div class="matchup-item" data-state="none"></div>';
// A VGC battle's nature (v1.72.0; Martin, 2026-12-21: "yes" to the nature as the two stats it changes, like
// "+Spe −SpA"). It stands in a row of its own under the item's row (natureLine, v1.80.0), where a random battle has
// the Tera type's row; in v1.72.0 to v1.79.0 it stood beside the item. The stat it raises stands in a green box and
// the stat it lowers in a red one. A nature that changes no stat reads "Neutral" in a plain box, so a known nature
// never looks like an unknown one. '' when the nature is not known.
// The row starts with the word "Nature:" (v1.81.0; Martin, 2026-12-21: "add Nature: label to start of nature row
// (i.e., +def -spe in this one)"). A nature that is not known shows nothing, the word neither.
const STAT_WORDS = {atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe'};
const NATURE_LABEL = '<span class="nature-label" aria-hidden="true">Nature:</span>';
const natureMarks = name => {
  const nature = natureEffect(name);
  if (!nature) return '';
  return nature.plus && nature.minus
    ? `<span class="matchup-nature" role="img" aria-label="${escape(nature.name)} nature: more ${STAT_WORDS[nature.plus]}, less ${STAT_WORDS[nature.minus]}">${NATURE_LABEL}<b data-way="up">+${STAT_WORDS[nature.plus]}</b><b data-way="down">−${STAT_WORDS[nature.minus]}</b></span>`
    : `<span class="matchup-nature" role="img" aria-label="${escape(nature.name)} nature: no stat changed">${NATURE_LABEL}<b data-way="none">Neutral</b></span>`;
};
// The item's row, in the middle of the panel. It is always 40px tall and its pictures are 34px, up from 24px and 22px
// (v1.71.0; Martin, 2026-12-21: "Can we mk item sprite and tera sprite larger?"). The item stands alone in it.
// His rule since v1.80.0: separate elements of a side panel stand on separate rows ("separate elements on side panels
// should always be on separate rows"). So what once stood beside the item has a row of its own, right under the
// item's row and of the same kind, 40px tall, in the middle of the panel:
//   teraLine     a random battle's Tera type (v1.76.0: "put tera types on new row underneath items row but above the
//                speed row"; in v1.71.0 to v1.75.0 it shared the item's row)
//   natureLine   a VGC battle's nature (v1.80.0: "nature is on row after item, not on same row"; in v1.72.0 to v1.79.0
//                it shared the item's row). Pokémon Champions has no Tera types, so this row stands where a random
//                battle's Tera row stands. The row keeps its room while the nature is not known.
const heldRow = item => `<div class="matchup-held"><span class="held-icons">${item}</span></div>`;
const teraLine = tera => `<div class="matchup-held tera-line"><span class="held-icons">${tera}</span></div>`;
const natureLine = nature => `<div class="matchup-held nature-line"><span class="held-icons">${nature}</span></div>`;
// A row never grows or spills. When their item or Tera type is not known and the pictures of every possible one are
// wider than the row, they are drawn smaller together, on one line. (Until v1.80.0 a row could hold two things and
// put them on two lines; no row holds two things any more.)
function fitHeldRows(panel) {
  for (const row of panel?.querySelectorAll('.matchup-held') || []) fitHeldRow(row);
}
// The ability's line never spills: a line wider than its row steps its letters down a pixel at a time, to 9px at the
// lowest (their possible abilities, or one long name). Below that the stylesheet cuts it with dots.
function fitAbility(panel) {
  const row = panel?.querySelector('.matchup-ability'),
    line = row?.firstElementChild;
  if (!line) return;
  line.style.fontSize = '';
  for (
    let size = Math.floor(parseFloat(getComputedStyle(line).fontSize)) - 1;
    size >= 9 && line.scrollWidth > row.clientWidth;
    size--
  )
    line.style.fontSize = `${size}px`;
}
function fitHeldRow(row) {
  const icons = row.querySelector('.held-icons');
  if (!icons) return;
  icons.style.zoom = '';
  const room = row.clientWidth,
    wide = icons.getBoundingClientRect().width;
  if (room && wide > room) icons.style.zoom = String(Math.floor((room / wide) * 100) / 100);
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
    fitHeldRows(panel);
    fitAbility(panel);
    fitMoveGroups(panel.querySelector('.matchup-moves'));
  }
}
// Side panels: left is the shown own Pokémon attacking their active one, right is
// their active one attacking it. ⚔️ marks the attacking column, 🛡️ the defending one.
// The panels stay in place even with no opponent on the field, so the battlefield never resizes.
export function renderMatchup() {
  const left = $('matchup-own'),
    right = $('matchup-foe');
  if (!left || !right || !app.arena) return;
  // A doubles battle fills the panels while a move or a target is being picked (renderDoublesMatchup).
  if (doublesMode()) {
    renderDoublesMatchup();
    return;
  }
  const team = ownTeam();
  // After the battle the left panel follows the replay: your Pokémon on the field at the point the screen shows.
  // The pair is your ringed Pokémon against their ringed Pokémon (app-state.js; v1.79.0). With a ring at rest that
  // is the side's Pokémon on the field. Until then the pair followed the cursor's previews.
  const index = app.ownRing || team.findIndex(p => app.arena.ownActive(p)) + 1;
  const pokemon = team[index - 1];
  const data = pokemon ? app.arena.matchup(pokemon.serverIndex, sets.snapshot, app.foeRing) : null;
  const own = data?.own || app.arena.ownStats?.(pokemon?.serverIndex) || {};
  const foe = data?.foe || {};
  // Each panel's four stats are its own Pokémon's (v1.96.0), with ⚔️ in its higher attacking stat, 🛡️ in its higher
  // defending stat, and the ⚔️ box green or red by the other Pokémon's 🛡️ (statMarks in information.mjs).
  const ownMarks = statMarks(own, foe),
    foeMarks = statMarks(foe, own);
  const statRows = (stats, marks, estimate) =>
    attackRows(
      `${box('Atk', stats.atk, estimate, marks.atk.cue, false, marks.atk.mark)}${box('Def', stats.def, estimate, '', false, marks.def.mark)}`,
      `${box('SpA', stats.spa, estimate, marks.spa.cue, false, marks.spa.mark)}${box('SpD', stats.spd, estimate, '', false, marks.spd.mark)}`,
    );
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
    ? app.foeRing
      ? app.arena.opponents()[app.foeRing - 1]
      : app.arena.opponents().find(slot => slot.active)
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
  const ownTeraNow = app.arena.ownTeraNow(pokemon, teraSpent());
  const ownTera = teraRow(
    !!pokemon,
    pokemon?.terastallized || pokemon?.teraType || '',
    ownTeraNow.used,
    ownTeraNow.spent,
  );
  // Their Tera row. Once the type is known (it has Terastallized, or the battle has shown it), the row is drawn like
  // yours. Until then it holds the gems of every type the Pokémon's remaining sets allow, side by side with no words:
  // in color while their side can still Terastallize, gray once another of their Pokémon has. The gems stay gray
  // after the Pokémon that Terastallized has fainted, as yours do (v1.96.0; theirTeraUsed in renderer.js).
  const foeSpent = app.arena.theirTeraUsed();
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
  // Locked into one move by its Choice item: every other move is `out`, and a row of only such moves is grayed out
  // until their Pokémon leaves the field (v1.59.0; Martin, 2026-12-07).
  const foeLock = foeLockedMove(foeSlot);
  // Their moves arrive in the order of move-order.mjs (v1.101.0; Martin, 2026-12-29). The panel's rows still run from
  // the highest multiplier down, with a known move above a possible one (panelRows), so that order shows among the
  // rows of one multiplier and of one mark, and among the status rows of one mark.
  const foeMoves = foeSlot
    ? orderTheirMoves(
        [
          ...(foeSlot.moves || []).map(move => ({id: move.id, name: move.name, cue: '✅'})),
          ...[
            ...new Map(
              candidates
                .filter(move => !seen.has(move.id))
                .map(move => [
                  move.id,
                  {id: move.id, name: move.name, cue: certainFoeMoves.has(move.id) ? '✅' : '❓'},
                ]),
            ).values(),
          ],
        ],
        {types: stabTypes(foeSlot)},
      ).map(move => ({...move, out: !!foeLock && moveInformation(move.id).id !== foeLock}))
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
      : app.arena.panelEntries('own', pokemon.serverIndex, foeAt, ownMoves, foeAbilities) ||
        chartEntries(ownMoves, foeSlot.types);
  const foeEntries =
    !pokemon || !foeSlot
      ? []
      : app.arena.panelEntries('foe', pokemon.serverIndex, foeAt, foeMoves, foeAbilities) ||
        chartEntries(foeMoves, app.arena.ownTypes(pokemon));
  // The item rows. Yours: what the request says you hold, or the item the battle saw you lose. Theirs: the item once the
  // battle has shown it; the item it lost; otherwise every item its remaining sets allow. When they allow only one, the
  // item is known, so the row shows that icon alone. No ✅ and no ❓: one icon says the item is known, several say it is
  // not (Martin, 2026-11-30).
  const ownItemNow = pokemon ? app.arena.ownItemNow(pokemon) : null;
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
  // The order from the top (v1.85.0; Martin, 2026-12-26: "Rearrange side panel info so top to bottom it goes -- name,
  // item, Tera (if random battles), ability, nature, etc., but most important thing is to put moves at bottom"): the
  // panel's own Pokémon's name, the item's row, the Tera type's row, the ability's row, the Speed row, and the moves
  // right under the Speed row. Every row above the moves has a fixed height, so the moves always start at the same
  // place and only the list's end moves when the list changes. (v1.71.0 to v1.84.0: the moves stood right under the
  // names, and the rows under them moved with the list's length.)
  // Their ability: the revealed one, or every ability their remaining sets allow, as the calculation above tries.
  const ownAbility = abilityLine(abilityNames([pokemon?.ability || pokemon?.baseAbility]));
  const foeAbility = abilityLine(abilityNames(foeAbilities));
  const panels = {
    own: `${role(!!pokemon, ownInference)}${nameLine(name)}${heldRow(ownItem)}${teraLine(ownTera)}${ownAbility}${statRows(own, ownMarks, false)}
    <div class="stat-pair">${box('Spe', own.spe)}${data ? badge('own') : box('Spe', null)}</div>${groups(ownEntries, false, true)}`,
    foe: `${role(!!foeSlot, foeInference, true)}${nameLine(foeName)}${heldRow(foeItem)}${teraLine(foeTera)}${foeAbility}${statRows(foe, foeMarks, true)}
    <div class="stat-pair">${box('Spe', foe.spe, true)}${data ? badge('foe') : box('Spe', null)}</div>${groups(foeEntries, false, true)}`,
  };
  drawPanels(panels);
}
// Side panels in a doubles (VGC) battle. They show both panels at the size a random battle gives them. `matchup` in
// doubles-view.js says what they compare; at team preview that is nothing, and both panels hold dashes.
// Since v1.74.0 the panels are filled outside the target buttons too, in the first shape below. Since v1.78.0 the
// pair is your ringed Pokémon against their ringed Pokémon (the two rings in doubles-view.js).
// While a target is being picked, the cursor's target button decides what they compare (Martin, 2026-11-30):
//   one of their Pokémon   left: all of your Pokémon's moves into it; right: every move of it the battle knows into
//                          your Pokémon
//   your partner           left: all of your Pokémon's moves into your partner; right: dashes
//   your Pokémon itself    left: the picked move's own row; right: dashes
//   a button for several   left: one row per Pokémon the move hits, the multiplier and then the name; right: dashes
// Since v1.72.0 (Martin, 2026-12-21: "ok now update side panels for VGC") a panel has a random battle's order: the
// names, the moves, the item and the nature in one row, and the Speed row. Your item and Speed are exact, and your
// nature is the one of the team the app sent. Theirs come from their open team sheet, when both players accepted
// (the Start menu's Sheets button; session.mjs): all four moves, the item and the nature, and their Speed as the
// range the nature allows. With closed sheets their panel shows the moves they have used and an item the battle has
// shown, and no nature and no Speed.
// A row that hits your own partner has its colors turned round: 2x into your partner is red, 0x is green.
function renderDoublesMatchup() {
  const aim = app.doublesView.matchup();
  const speedRow = speed => `<div class="stat-pair" data-single="true">${speed || box('Spe', null)}</div>`;
  // One stat of a panel: {text, sort, range}. `sort` is the number its color is decided by.
  //   yours    the exact number from the server's request
  //   theirs   the range their nature allows, from none of the 32 stat points to all of them, as for their Speed
  //            (championsStatRange in information.mjs); sorted by its lower end. null when no sheet told the nature.
  const exact = value => (Number.isFinite(value) ? {text: value, sort: value, range: false} : null);
  const ranged = (client, nature, key) => {
    const range = client ? championsStatRange(client.getSpecies?.().baseStats?.[key], nature, key) : null;
    return range
      ? {
          text: range[0] === range[1] ? range[0] : `${range[0]}–${range[1]}`,
          sort: range[0],
          range: range[0] !== range[1],
        }
      : null;
  };
  const statBox = (label, stat, cue) => box(label, stat ? stat.text : null, false, cue, !!stat?.range);
  // One panel, in a random battle's order (v1.85.0): the panel's own Pokémon's name, the item's row, the ability's
  // row, the nature's row, the rows of Atk, Def, SpA and SpD when their flag shows them (hidden since v1.81.0), the
  // Speed row when its flag shows it (it does), and the list of moves at the bottom. The Speed row holds one box,
  // the panel's own Pokémon's Speed ("Only show either my Mon info or their Mon info"). The attacker's Atk and SpA are one colored pair and the defender's Def and SpD the other, as
  // in a random battle (v1.79.0).
  const panel = ({
    attacker = '—',
    list = groups([], false, true),
    item = heldRow(itemRow()),
    ability = abilityLine(),
    nature = natureLine(''),
    stats = {},
    speed = '',
  }) => {
    const [atk, spa] = higher(stats.atk?.sort ?? null, stats.spa?.sort ?? null),
      [def, spd] = higher(stats.def?.sort ?? null, stats.spd?.sort ?? null);
    return `${role(false)}${nameLine(attacker)}${item}${ability}${nature}${attackRows(
      `${statBox('Atk', stats.atk, atk)}${statBox('Def', stats.def, def)}`,
      `${statBox('SpA', stats.spa, spa)}${statBox('SpD', stats.spd, spd)}`,
      SHOW_DOUBLES_ATTACK_ROWS,
    )}${SHOW_DOUBLES_SPEED ? speedRow(speed) : ''}${list}`;
  };
  if (!aim) {
    drawPanels({own: panel({}), foe: panel({})});
    return;
  }
  const user = aim.user,
    userName = user.details.split(',')[0],
    own = app.arena.ownStats(user.serverIndex) || {};
  // The four stats of one of yours, and of one of theirs, for the two stat rows.
  const yours = stats => ({
    atk: exact(stats?.atk),
    def: exact(stats?.def),
    spa: exact(stats?.spa),
    spd: exact(stats?.spd),
  });
  const theirs = (client, nature) =>
    Object.fromEntries(['atk', 'def', 'spa', 'spd'].map(key => [key, ranged(client, nature, key)]));
  const typeOf = id => championsData.moves[id]?.type || '';
  const picked = [{id: aim.move.id, name: moveInformation(aim.move.id).name}];
  // Every move of the Pokémon that is choosing (v1.72.0; Martin, 2026-12-21: "dont forget to render all my moves").
  const every = knownMoves('own', ownTeam().findIndex(found => found.ident === user.ident) + 1).map(move => ({
    id: move.id,
    name: move.name,
  }));
  const nameOf = pokemon => pokemon.details.split(',')[0];
  // While their ability is not revealed, every ability of the species is tried, as a random battle does without sets data.
  const abilitiesOf = client =>
    client.ability || client.baseAbility ? [] : speciesInformation(client.getSpeciesForme()).abilities;
  // Your item and your nature. The nature is the one the team had when the app sent it (teams.mjs); the server's
  // request never tells it.
  const ownItemNow = app.arena.ownItemNow(user);
  const ownNature =
    sentNatures(localStorage).find(([species]) => baseSpeciesId(species) === baseSpeciesId(userName))?.[1] || '';
  const ownHeld = {
    item: heldRow(ownItemNow.item ? itemRow({held: ownItemNow.item}) : itemRow({lost: ownItemNow.previous})),
    ability: abilityLine(abilityNames([user.ability || user.baseAbility])),
    nature: natureLine(natureMarks(ownNature)),
  };
  const ownSpeed = box('Spe', own.spe);
  // One Pokémon the picked move can hit: {entry, name, ally}. entry is null when the calculation has nothing to read.
  const against = target => {
    if (target.side === 'opponent')
      return target.client
        ? {
            name: target.name,
            ally: false,
            entry:
              app.arena.panelEntries('own', user.serverIndex, null, picked, abilitiesOf(target.client), {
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
          entry: app.arena.allyEntries(user.serverIndex, partner.serverIndex, picked, typeOf)?.[0] || null,
        }
      : null;
  };
  if (aim.targets.length === 1) {
    const target = aim.targets[0],
      self = aim.cells[0] === 'self',
      hit = self ? null : against(target);
    const partner = hit?.ally ? ownTeam()[target.index - 1] : null;
    const client = hit && !hit.ally ? target.client : null;
    // Your panel lists all of your Pokémon's moves into the Pokémon under the cursor, their Pokémon or your partner.
    // A move the Pokémon uses on itself (Protect) has nobody to compare with: only its own row shows, and the
    // defender's name stays a dash.
    const ownList = self
      ? app.arena.allyEntries(user.serverIndex, user.serverIndex, picked, typeOf)
      : client
        ? app.arena.panelEntries('own', user.serverIndex, null, every, abilitiesOf(client), {foe: client, typeOf})
        : partner
          ? app.arena.allyEntries(user.serverIndex, partner.serverIndex, every, typeOf)
          : null;
    const slot = client ? app.arena.opponentsPlain().find(found => found.index === target.index) : null;
    const ownPanel = panel({
      attacker: userName,
      list: groups(ownList || [], !!hit?.ally, true),
      ...ownHeld,
      stats: yours(own),
      speed: ownSpeed,
    });
    // Their panel: every move of theirs the battle knows into your Pokémon. With open team sheets that is all four
    // from the first turn (Showdown's client code puts a sheet's moves, item, ability and nature on their Pokémon);
    // with closed sheets it is the moves they have used. Then their item, held or lost, and their nature when a
    // sheet told it.
    // The moves carry no ✅ and no ❓ (v1.80.0; Martin, 2026-12-21: "we dont need question marka nd checkmark emojis
    // gor moves in open sheet formats right? rm those"). A VGC battle has no sets data, so it never lists a move that
    // is only possible: every move here is one they have, with a sheet or without, and a ✅ on each said nothing. A
    // random battle keeps its marks, where ✅ and ❓ tell a known move from a possible one.
    // They stand in the order of move-order.mjs and in no other (v1.101.0; Martin, 2026-12-29): a VGC battle's panel
    // does not sort their moves by multiplier, so Fake Out and Follow Me are first and Protect is last.
    const used = orderTheirMoves(
      (slot?.moves || []).map(move => ({id: move.id, name: move.name})),
      {types: stabTypes(slot), changes: championsData.moves},
    );
    // Their Speed. A sheet tells the nature and never the stat points, so their Speed is a range: none of the 32
    // stat points to all of them (championsStatRange in information.mjs). Boosts, items and the field are not in it.
    // With closed sheets the nature is not known and the box stays a dash.
    const speed = ranged(client, slot?.nature, 'spe');
    const foePanel = client
      ? panel({
          attacker: hit.name,
          list: groups(
            app.arena.panelEntries('foe', user.serverIndex, null, used, abilitiesOf(client), {foe: client, typeOf}) ||
              [],
            false,
            true,
            true,
          ),
          item: heldRow(
            slot?.item
              ? itemRow({held: slot.item})
              : slot?.previousItem
                ? itemRow({lost: slot.previousItem})
                : itemRow(),
          ),
          ability: abilityLine(
            abilityNames(
              client.ability || client.baseAbility
                ? [client.ability || client.baseAbility]
                : speciesInformation(client.getSpeciesForme()).abilities,
            ),
          ),
          nature: natureLine(natureMarks(slot?.nature)),
          stats: theirs(client, slot?.nature),
          speed: speed ? statBox('Spe', speed, '') : '',
        })
      : panel({});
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
    : groups(app.arena.allyEntries(user.serverIndex, user.serverIndex, picked, typeOf) || [], false, true);
  drawPanels({
    own: panel({attacker: userName, list, ...ownHeld, stats: yours(own), speed: ownSpeed}),
    foe: panel({}),
  });
}
// The rows of a move that hits several Pokémon: the multiplier, then the Pokémon's name where a type label would be.
// A status move has 🌀 for the multiplier, or 0x when that Pokémon is immune to it.
const targetRows = hits =>
  `<div class="matchup-moves centered">${hits
    .map(({name, ally, entry}) => {
      const status = entry?.category === 'Status';
      const label = !entry ? '' : status ? (entry.blocked ? '0x' : '') : `${factorLabel(entry.factor)}`;
      return `<p class="move-line target-row"${label ? ` data-factor="${label}"` : ''}${ally ? ' data-ally="true"' : ''}><b class="factor">${!entry ? '—' : status && !entry.blocked ? '<span class="status-icon" aria-hidden="true">🌀</span>' : `${label}${entry.uncertain ? '?' : ''}`}</b><span class="status-name move-chip" data-type="${escape(entry?.type || '')}">${nameTag(name, 'form-tag panel-form-tag')}</span></p>`;
    })
    .join('')}</div>`;
// A move list is never cut off. It starts at the size the stylesheet gives it (18px since v1.81.0; 14px before) and
// steps down a pixel at a time to 10px until it fits its box, which never changes size. A list that still does not
// fit goes compact: its moves share lines, separated by commas, under their label, and the font steps down again
// from the full size, to 8px at the lowest.
const shownPanels = {own: '', foe: ''};
function fitMoveGroups(list) {
  if (!list) return;
  // Every name starts at the list's own size. A name that an earlier fit shrank would make its row shorter, and the
  // same list would then come out at another size than the first time it was fitted (v1.79.0: seen at 1024 by 650,
  // where the first fit gave 13px and the next one 14px).
  const names = [...list.querySelectorAll('.status-name, .panel-move, .type-chip')];
  for (const name of names) {
    name.style.fontSize = '';
    name.style.lineHeight = '';
  }
  list.style.fontSize = '';
  const full = Math.floor(parseFloat(getComputedStyle(list).fontSize));
  const step = lowest => {
    list.style.fontSize = '';
    for (let size = full - 1; size >= lowest && list.scrollHeight > list.clientHeight; size--)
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
  // A name stands in a box (v1.85.0). Its line keeps the height the list's own letters give it, so a box with smaller
  // letters is as tall as every other box of the list.
  for (const name of names) {
    const line = getComputedStyle(name).lineHeight;
    for (
      let size = Math.floor(parseFloat(getComputedStyle(name).fontSize)) - 1;
      size >= 9 && name.scrollWidth > name.clientWidth;
      size--
    ) {
      name.style.fontSize = `${size}px`;
      name.style.lineHeight = line;
    }
  }
}
// A panel changes size with the window and when the battlefield is laid out, without its content changing, so each
// panel's list is fitted again whenever the panel's own size changes.
export const panelSizes = new ResizeObserver(entries => {
  for (const entry of entries) {
    fitHeldRows(entry.target);
    fitAbility(entry.target);
    fitMoveGroups(entry.target.querySelector('.matchup-moves'));
  }
});
