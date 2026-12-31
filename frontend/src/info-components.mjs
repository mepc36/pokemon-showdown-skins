import {moveInformation} from './information.mjs';
import {possibleSets, knowsFourMoves} from './possible-sets.mjs';
import {orderTheirMoves} from './move-order.mjs';
import {Dex} from '@pkmn/dex';
import uiData from './showdown-ui-data.json' with {type: 'json'};

// Regional forms: "Ninetales-Alola" shows as Ninetales with an ALOLA tag so the region never gets clipped.
export function regionalForm(name) {
  const match = String(name || '').match(/^(.+?)-(Alola|Galar|Hisui|Paldea)(?:-(.+))?$/);
  if (!match) return {base: name || '', region: ''};
  return {base: match[3] ? `${match[1]}-${match[3]}` : match[1], region: match[2]};
}
export const escapeHtml = text =>
  String(text ?? '').replace(
    /[&<>"']/g,
    char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char],
  );
const escape = escapeHtml;
export function itemIcon(name, className = 'item-icon') {
  const item = Dex.items.get(name);
  // Sprite indices extracted from data/items.ts at our pinned Showdown server
  // revision 5b01be81011ec12efa25dcfff49ea279a6029d6f (MIT; vendor/SERVER-LICENSE).
  const num = uiData.itemIcons[item.id];
  return item.exists && Number.isInteger(num)
    ? `<span class="${className}" aria-hidden="true" title="${escape(item.name)}" style="background-position:-${(num % 16) * 24}px -${Math.floor(num / 16) * 24}px"></span>`
    : '';
}
export function itemLabel(name) {
  return `<span class="item-label">${itemIcon(name)}<span>${escape(name)}</span></span>`;
}
export const facts = entries =>
  `<dl class="info-facts">${entries
    .map(([label, value, meta = {}]) => {
      if (typeof meta === 'string') meta = {type: meta};
      return `<div${meta.type ? ` data-type="${escape(meta.type)}"` : ''}${meta.list ? ' data-list="true"' : ''}${meta.cue ? ` data-cue="${escape(meta.cue)}" title="${escape(meta.hint || {green: 'Highest stat', yellow: 'Next-highest stat', red: 'Lowest stat'}[meta.cue])}"` : ''}><dt>${escape(label)}</dt><dd>${meta.item ? itemLabel(value) : escape(value)}</dd></div>`;
    })
    .join('')}</dl>`;
export const typeBadges = types =>
  types.map(type => `<span class="type-badge" data-type="${escape(type)}">${escape(type)}</span>`).join('');

// These are deliberately static entries, never controls that open child menus.
export function moveList(moves, placeholders = 0) {
  const entries = moves.map(m => {
    const move = moveInformation(m.id);
    const type = m.type || move.type;
    return `<li class="compact-move" data-move="${escape(move.id)}" data-type="${escape(type)}" data-cue="${escape(m.cue || '')}" data-revealed="${!!m.revealed}" data-certain="${!!m.certain}" data-candidate="${!!m.candidate}" title="${escape(m.label || (m.revealed ? 'Revealed in battle' : m.certain ? 'Every remaining set has this move' : m.candidate ? 'Possible move, not certain' : ''))}"><strong><span class="move-name">${escape(move.name)}${m.copied ? ' *' : ''}</span></strong>${typeBadges([type])}</li>`;
  });
  while (entries.length < placeholders) entries.push('<li class="compact-move unknown-move">Not revealed</li>');
  // Four to a row, like the battle screen's move row. A longer list wraps onto further rows; the last row may end early.
  return `<ul class="compact-moves">${entries.join('')}</ul>`;
}

// Pages have bounded row counts. New/expanded datasets get sibling continuation
// pages instead of unbounded cards or a second menu level.
// Opponent pages use the same layout as the own-Pokémon page: three fact cards, a stats block, a
// move list. known: what the battle has revealed ({ability, item, previousItem, teraType, inferredTera}); a card
// shows the revealed fact, otherwise the remaining roles' possibilities.
// The moves sit in two sections, each move once (Martin, 2026-12-03; before v1.52.0 every role had its own list, so a
// move that three roles share was printed three times):
//   ✅ Definitely has   the moves we know it has: seen in battle (revealed), or in every remaining set (certain).
//                       The heading read "Always has" until v1.59.0 (Martin, 2026-12-07): that was wrong for a seen
//                       move that only some sets carry.
//   ❓ Could have   every other move the remaining roles allow; the moves that the most roles share come first
// His example: a Dragonite that always has Roost, Dragon Dance and Outrage, and either Iron Head or Dragon Pulse as its
// fourth move, shows the first three under "Definitely has" and the last two under "Could have".
// A Pokémon has four moves, so once four are known nothing is left for the second section (knowsFourMoves).
// Both headings are on every Pokémon's page (Martin, 2026-12-04): a section with no move prints "None" under its
// heading, so neither section moves from one Pokémon's page to the next.
// revealed: ids of the moves seen in battle, without copied ones. certain: ids of unseen moves every remaining set has
// (certainMoves). The boxes carry no mark on this page: the heading says which kind a move is (Martin, 2026-12-05).
// Everything is on one page, for every Pokémon (v1.54.0; styles.css sizes the rows for it): the fact cards, the
// stats and both sections. The ability page is the page after it.
// The title names the role once it is identified. `titleLead` and `roleLabel` are its two parts, so the page can draw
// the identified role in color.
export function rolePages(
  store,
  name,
  level,
  statsInfo = '',
  inference,
  {known = {}, revealed = new Set(), certain = new Set(), types = []} = {},
) {
  if (!store.snapshot)
    return [
      {
        key: 'sets-status',
        label: 'Possible sets',
        content:
          store.status === 'error'
            ? '<p>Possible sets could not load.</p><button id="retry-sets" data-nav data-row="retry-sets">Retry set data</button>'
            : '<p>Loading possible sets…</p>',
        note: 'Known and revealed information still works.',
      },
    ];
  const sets = inference?.sets || possibleSets(store.snapshot, name, level);
  if (!sets.length)
    return [
      {
        key: 'sets-missing',
        label: 'Possible sets',
        content: '<p>No matching set data.</p>',
        note: 'This species or form is absent from the snapshot.',
      },
    ];
  const identified = !!inference?.identified;
  const roles = sets.flatMap(set => set.roles.map(role => ({set, role})));
  const union = field => [...new Set(roles.flatMap(({role}) => Object.keys(role[field] || {})))];
  const abilities = union('abilities'),
    items = roles.some(({role}) => role.items) ? union('items') : ['No item'],
    tera = union('teraTypes');
  const cards = [
    known.ability ? ['Ability', known.ability] : ['Ability', abilities.join(' / ') || 'Unknown', {list: true}],
    known.item
      ? ['Item', known.item, {item: true}]
      : known.previousItem
        ? ['Item', `Lost ${known.previousItem}`]
        : ['Item', items.join(' / '), {list: true}],
    known.teraType
      ? ['Tera', known.teraType, known.teraType]
      : known.inferredTera
        ? [
            'Tera',
            known.inferredTera,
            {type: known.inferredTera, cue: 'green', hint: 'All remaining set definitions have this Tera type'},
          ]
        : ['Tera', tera.join(' / ') || 'Unknown', {list: true}],
  ];
  // How many of the remaining roles allow each move.
  const roleCount = new Map();
  for (const {role} of roles)
    for (const name of Object.keys(role.moves)) {
      const id = moveInformation(name).id;
      roleCount.set(id, (roleCount.get(id) || 0) + 1);
    }
  const seenIds = [...revealed],
    sureIds = [...certain].filter(id => !revealed.has(id)).sort((a, b) => a.localeCompare(b));
  // Both sections stand in the order of move-order.mjs (v1.101.0; Martin, 2026-12-29, "yes" to both sections following
  // it); `types` are the types that give this Pokémon STAB. Before, "Definitely has" read the revealed moves and then
  // the certain ones, and "Could have" put the moves that the most roles share first; that count still decides
  // between two moves the order cannot tell apart.
  const always = orderTheirMoves(
    [
      ...seenIds.map(id => ({id, revealed: true, certain: false, candidate: false})),
      ...sureIds.map(id => ({id, revealed: false, certain: true, candidate: false})),
    ],
    {types},
  );
  const knownIds = new Set([...seenIds, ...sureIds]);
  const could = knowsFourMoves(
    seenIds.map(id => ({id})),
    certain,
  )
    ? []
    : orderTheirMoves(
        [...roleCount.keys()]
          .filter(id => !knownIds.has(id))
          .sort((a, b) => roleCount.get(b) - roleCount.get(a) || a.localeCompare(b))
          .map(id => ({id, revealed: false, certain: false, candidate: true})),
        {types},
      );
  const mismatch = sets.find(set => set.levelMismatch);
  const section = (kind, heading, moves, extra = '') =>
    `<div class="role-group" data-section="${kind}"><h3 class="role-heading">${heading}${extra}</h3>${moves.length ? moveList(moves) : '<p class="no-moves">None</p>'}</div>`;
  const groups = [
    section(
      'always',
      '✅ Definitely has',
      always,
      mismatch ? `<small>snapshot level ${escape(mismatch.level)}</small>` : '',
    ),
    section('could', '❓ Could have', could),
  ];
  const titleLead = `${name} · Lv ${level} · `;
  const roleLabel = identified
    ? `✅ ${roles[0]?.role.name || ''}`
    : `❓ ${roles.length === 1 ? roles[0].role.name : `${roles.length} possible roles`}`;
  const title = `${titleLead}${roleLabel}`;
  const note = `${inference?.status === 'unmatched' ? 'Reveals do not match this snapshot; showing all candidates' : identified ? 'Role identified; unrevealed moves and items remain candidates' : 'Candidates, not confirmed'} · snapshot ${store.snapshot.source.updatedAt.slice(0, 10)}`;
  return [
    {
      key: 'roles:0',
      label: 'Roles',
      title,
      titleLead,
      roleLabel,
      identified,
      content: `<div class="overview-layout" data-roles="${roles.length}">${facts(cards)}<h3>Stats (before modifiers)</h3>${statsInfo}${groups.join('')}</div>`,
      note,
    },
  ];
}

// Long reference descriptions are fully retained as same-level pages.
export function movePages(move) {
  // One page per move: the whole description first, then two rows of three fact boxes in the stat-box style, each led by its emoji.
  return [
    {
      key: 'move',
      label: 'Details',
      content: `<div class="move-detail-layout"><p class="move-description">${escape(move.description)}</p>${facts([
        ['💥 Power', move.power],
        ['🎯 Accuracy', move.accuracy],
        ['🔋 PP', move.pp],
        ['🏃 Priority', move.priority],
        ['🥊 Contact', move.contact],
        ['👥 Target', move.target],
      ])}</div>`,
      note: move.disabled ? 'Currently unavailable.' : '',
    },
  ];
}
// The ability page of a Pokémon page: each ability's name with its whole description under it, in the move page's text style.
export function abilityPage(abilities, possible = false) {
  return {
    key: 'ability',
    label: 'Ability',
    content: `<div class="ability-layout"><h3>${possible ? 'Possible abilities' : 'Ability'}</h3>${abilities
      .map(
        ability =>
          `<div class="ability-entry"><strong>${escape(ability.name)}</strong>${ability.description ? `<p class="move-description">${escape(ability.description)}</p>` : ''}</div>`,
      )
      .join('')}</div>`,
  };
}
// An opponent's Pokémon page is fitted to its room in two steps (v1.58.0; Martin, 2026-12-05).
// First, how roomy: styles.css gives every size on the page a roomy value and a small one, and --tight says where
// between them the page is (0 roomy, 1 small). The page takes the roomiest of eleven steps at which it shows
// everything on its one screen with no move's name cut. Most Pokémon list few moves and get the roomy boxes and large
// text; Mew, whose roles allow 20 moves, gets the small page, which is the page every Pokémon had in v1.54.0 to
// v1.57.0. Martin: "we just compeltely sacrificied everything else in the service of like 1 or 2 asspects of 1 or 3
// pokemon".
// Second, room that is still left is used by enlarging the banner and everything under it together, in steps of 5%
// down from FOE_PAGE_LIMIT (v1.57.0; Martin: "make the font a lot bigger", and "shouldnt we place an upper limit on
// it?"). The first size that fits is kept: nothing off the page, and no text cut that was whole before enlarging.
// `content` is #info-content. The fit is kept for as long as the page's markup and its room stay the same: the battle
// view shows an open page again whenever the field animates (redraw), and that must not measure the page each time.
// Returns {tight, size}.
export const FOE_PAGE_LIMIT = 1.5;
export function fitFoePage(content) {
  const layout = content?.querySelector('.overview-layout');
  if (!layout) return {tight: 0, size: 1};
  const dialog = content.closest('dialog'),
    banner = content.parentElement?.querySelector('.inspection-banner'),
    parts = [layout, banner].filter(Boolean);
  const room = `${content.parentElement?.clientWidth}x${content.parentElement?.clientHeight}`;
  if (layout.dataset.fitFor === room)
    return {tight: Number(layout.dataset.tight) || 0, size: Number(layout.style.zoom) || 1};
  const enlarge = size => {
    for (const part of parts) part.style.zoom = size === 1 ? '' : String(size);
  };
  const tighten = tight => {
    dialog?.style.setProperty('--tight', String(tight));
    if (dialog) dialog.dataset.foeCompact = String(tight === 1);
  };
  const onThePage = () =>
    content.scrollHeight <= content.clientHeight + 1 && content.scrollWidth <= content.clientWidth + 1;
  const names = [...layout.querySelectorAll('.move-name')];
  const namesWhole = () => names.every(name => name.scrollWidth <= name.clientWidth + 1);
  enlarge(1);
  let tight = 0;
  for (; tight < 1; tight = Math.round((tight + 0.1) * 10) / 10) {
    tighten(tight);
    if (onThePage() && namesWhole()) break;
  }
  tighten(tight);
  const texts = parts.flatMap(part => [...part.querySelectorAll('*')]);
  const cut = () =>
    texts.filter(text => text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1).length;
  const cutAtOwnSize = cut();
  let size = FOE_PAGE_LIMIT;
  for (; size > 1; size = Math.round((size - 0.05) * 100) / 100) {
    enlarge(size);
    if (onThePage() && cut() <= cutAtOwnSize) break;
  }
  if (size <= 1) {
    size = 1;
    enlarge(1);
  }
  layout.dataset.fitFor = room;
  layout.dataset.tight = String(tight);
  return {tight, size};
}
// The whole description stays on the one page: long ones step their text size down until the page stops overflowing.
export function fitMoveDescription(content) {
  const descriptions = [...(content?.querySelectorAll('.move-description') || [])];
  if (!descriptions.length) return;
  for (const description of descriptions) description.style.removeProperty('font-size');
  let size = parseFloat(getComputedStyle(descriptions[0]).fontSize);
  while (size > 1 && content.scrollHeight > content.clientHeight) {
    size -= 1;
    for (const description of descriptions) description.style.fontSize = `${size}px`;
  }
}

// One cell of the row of locked-in choices on the field (v1.107.0; drawLocked in doubles-view.js draws a VGC
// battle's two cells, and drawLockedChoice in views/battle-screen.js a random battle's one). `slot` is 0 for the
// left half of the row and 1 for the right half. `choice` is what that Pokémon has locked in, or null for a cell
// that is drawn and not seen, so the other cell keeps its place:
//   {user, move, type, mark, target}   a move: the Pokémon's name, the move's name and type, "MEGA" or "TERA" or
//                                      '', and the picked target's name or ''
//   {user, switch: true, target}       a switch: the Pokémon's name and the name of the one that comes in
// styles.css has the looks (#locked-choices).
export function lockedCell(slot, choice) {
  if (!choice) return `<div class="locked-cell" data-slot="${slot}" data-empty="true"></div>`;
  const name = text => {
    const form = regionalForm(text);
    return `<span class="mon-name">${escapeHtml(form.base)}</span>${form.region ? `<small class="form-tag">${escapeHtml(form.region.toUpperCase())}</small>` : ''}`;
  };
  const target = choice.target
    ? `<span class="locked-target"><span aria-hidden="true">→</span> ${name(choice.target)}</span>`
    : '';
  const body = choice.switch
    ? `<span class="locked-switch">Switch</span>${target}`
    : `${choice.mark ? `<span class="locked-mark">${escapeHtml(choice.mark)}</span>` : ''}<span class="move-chip locked-move" data-type="${escapeHtml(choice.type || '')}">${escapeHtml(choice.move || '')}</span>${target}`;
  return `<div class="locked-cell" data-slot="${slot}" data-empty="false"><b class="locked-user">${name(choice.user)}</b>${body}</div>`;
}
