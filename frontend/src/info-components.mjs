import {moveInformation} from './information.mjs';
import {possibleSets, knowsFourMoves} from './possible-sets.mjs';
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
//   ✅ Always has   the moves we know it has: seen in battle (revealed), or in every remaining set (certain)
//   ❓ Could have   every other move the remaining roles allow; the moves that the most roles share come first
// His example: a Dragonite that always has Roost, Dragon Dance and Outrage, and either Iron Head or Dragon Pulse as its
// fourth move, shows the first three under "Always has" and the last two under "Could have".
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
  {known = {}, revealed = new Set(), certain = new Set()} = {},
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
  const always = [
    ...seenIds.map(id => ({id, revealed: true, certain: false, candidate: false})),
    ...sureIds.map(id => ({id, revealed: false, certain: true, candidate: false})),
  ];
  const knownIds = new Set([...seenIds, ...sureIds]);
  const could = knowsFourMoves(
    seenIds.map(id => ({id})),
    certain,
  )
    ? []
    : [...roleCount.keys()]
        .filter(id => !knownIds.has(id))
        .sort((a, b) => roleCount.get(b) - roleCount.get(a) || a.localeCompare(b))
        .map(id => ({id, revealed: false, certain: false, candidate: true}));
  const mismatch = sets.find(set => set.levelMismatch);
  const section = (kind, heading, moves, extra = '') =>
    `<div class="role-group" data-section="${kind}"><h3 class="role-heading">${heading}${extra}</h3>${moves.length ? moveList(moves) : '<p class="no-moves">None</p>'}</div>`;
  const groups = [
    section(
      'always',
      '✅ Always has',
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
// An opponent's Pokémon page grows to use the room it has (v1.57.0; Martin, 2026-12-05: "make the font a lot bigger
// these are laughably hard to read", and "shouldnt we place an upper limit on it?"). The page's own sizes are small
// enough for Mew, whose roles allow 20 moves (styles.css). Most Pokémon list far fewer, and their page stood half
// empty with that small text. Now the banner and everything under it are enlarged together, in steps of 5%, down from
// FOE_PAGE_LIMIT, and the first size that fits is kept. A size fits when the page still shows everything on its one
// screen, no move's name is cut, and no other text is cut that was whole at the page's own size. So Snorlax's page is
// large, and Mew's page keeps its own size.
// `content` is #info-content. The fit is kept for as long as the page's markup and its room stay the same: the battle
// view shows an open page again whenever the field animates (redraw), and that must not measure the page each time.
export const FOE_PAGE_LIMIT = 1.5;
export function fitFoePage(content) {
  const layout = content?.querySelector('.overview-layout');
  if (!layout) return 1;
  const banner = content.parentElement?.querySelector('.inspection-banner'),
    parts = [layout, banner].filter(Boolean);
  const room = `${content.parentElement?.clientWidth}x${content.parentElement?.clientHeight}`;
  if (layout.dataset.fitFor === room) return Number(layout.style.zoom) || 1;
  const enlarge = size => {
    for (const part of parts) part.style.zoom = size === 1 ? '' : String(size);
  };
  const texts = parts.flatMap(part => [...part.querySelectorAll('*')]);
  const cut = () =>
    texts.filter(text => text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1).length;
  enlarge(1);
  const cutAtOwnSize = cut();
  const fits = () =>
    content.scrollHeight <= content.clientHeight + 1 &&
    content.scrollWidth <= content.clientWidth + 1 &&
    cut() <= cutAtOwnSize;
  let size = FOE_PAGE_LIMIT;
  for (; size > 1; size = Math.round((size - 0.05) * 100) / 100) {
    enlarge(size);
    if (fits()) break;
  }
  if (size <= 1) {
    size = 1;
    enlarge(1);
  }
  layout.dataset.fitFor = room;
  return size;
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
