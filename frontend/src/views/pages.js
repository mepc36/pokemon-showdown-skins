// The pages that Y (or I) opens: a Pokémon's page, its ability page, and a move's page.
import championsData from '../champions-moves.json';
import {possibleSets, certainMoves} from '../possible-sets.mjs';
import {
  facts,
  typeBadges,
  moveList,
  rolePages,
  movePages,
  abilityPage,
  fitMoveDescription,
  fitFoePage,
} from '../info-components.mjs';
import {moveInformation, abilityInformation, effectName, speciesInformation, rosterOrder} from '../information.mjs';
import {app} from '../app-state.js';
import {$, escape, modal, showModal} from '../ui.js';
import {
  lastMovesByPokemon,
  doublesMode,
  foes,
  sets,
  currentRequest,
  inferSets,
  ownTeam,
  teamSlots,
  knownMoves,
} from '../battle-state.js';
import {foeMoveSlots} from './move-row.js';
import {redraw} from './battle-screen.js';

export function showInfo(page) {
  // `extra` holds the pages that follow a revealed Pokémon's own pages: its ability page.
  let title,
    banner = '',
    pages,
    foePage = false,
    extra = [];
  if (page.kind === 'move') {
    const {current, count} = movePP(page);
    // A VGC battle is played with Pokémon Champions' numbers; a random battle with plain Gen 9's.
    const move = moveInformation(page.id, current, doublesMode() ? championsData.moves[page.id] || null : null, {
      ...count,
      champions: doublesMode(),
    });
    title = move.name;
    const categoryEmoji = {Physical: '⚔️', Special: '✨', Status: '🌀'}[move.category] || '';
    banner = `<div class="inspection-banner move-banner">${typeBadges([move.type])}<strong>${categoryEmoji} ${escape(move.category)}</strong></div>`;
    pages = movePages(move);
  } else {
    const slot = teamSlots(page.side)[page.index - 1];
    title = slot.revealed ? `${slot.name} · Lv ${slot.level}` : `Unknown Pokémon · slot ${page.index}`;
    if (!slot.revealed) {
      banner = `<div class="inspection-banner"><strong>${page.side === 'own' ? 'Your team' : 'Opponent'} · slot ${page.index}</strong></div>`;
      pages = [
        {
          key: 'overview',
          label: 'Overview',
          content: '<p class="empty-info">This Pokémon has not been revealed.</p>',
          note: 'Species, abilities, Speed and moves are unknown.',
        },
      ];
    } else {
      const own = page.side === 'own',
        p = own ? ownTeam()[page.index - 1] : slot;
      const species = speciesInformation(slot.name);
      // The sets data is Gen 9 Random Battle's. A doubles battle shows what has been revealed and nothing else.
      const plain = doublesMode();
      const inference = own || plain ? null : inferSets(slot);
      const candidates = plain ? [] : inference?.sets || possibleSets(sets.snapshot, slot.name, slot.level);
      const abilities = [...new Set(candidates.flatMap(set => set.roles.flatMap(role => Object.keys(role.abilities))))];
      const ability = own ? effectName('abilities', p.ability || p.baseAbility) : p.ability;
      const abilityText =
        ability || (own ? 'Unknown' : (abilities.length ? abilities : species.abilities).join(' / ') || 'Unknown');
      const stats = own ? app.arena.stats(p.serverIndex) : null;
      const speed = app.arena.speed(page.side, own ? p.serverIndex : page.index);
      const speedLabel = speed.kind === 'estimate' ? 'Speed · estimated' : 'Speed';
      const speedInfo = `<div class="identity-speed"><small>${escape(speedLabel)}</small><strong>${escape(speed.value)}</strong>${speed.kind === 'estimate' ? '<small>before modifiers</small>' : speed.modified != null && speed.modified !== speed.value ? `<small>Current: ${escape(speed.modified)}</small>` : ''}</div>`;
      // Same reading order as the main screen: who it is, what it holds, how fast, what it can do.
      // Own HP reads like "118/324 (36.4%)", also when fainted ("0/324 (0%)"), followed by a status if there is one.
      const exactHp = own ? app.arena.ownExactHealth(p) : '',
        ownStatus = own ? app.arena.ownHealth(p).condition.match(/ (\w{3})$/)?.[1] : '';
      const hp = own
        ? `${exactHp}${ownStatus && ownStatus !== 'fnt' ? ` ${ownStatus}` : ''}`
        : `${p.health}${p.status ? ` · ${p.status.toUpperCase()}` : ''}`;
      // The ability page: the known ability, or for an opponent every ability it can still have.
      const abilityNames = ability
        ? [ability]
        : own
          ? ['Unknown']
          : abilities.length
            ? abilities
            : species.abilities.length
              ? species.abilities
              : ['Unknown'];
      extra = [abilityPage(abilityNames.map(abilityInformation), !own && !ability && abilityNames.length > 1)];
      banner = `<div class="inspection-banner"><div class="identity-types">${typeBadges(own ? species.types : p.types)}</div>
        <div class="identity-hp"><small>${own ? 'HP' : 'Last shown HP'}</small><strong>${escape(hp)}</strong></div></div>`;
      const abilityEntry = [!own && !ability ? 'Possible abilities' : 'Ability', abilityText];
      const summary = plain
        ? [
            abilityEntry,
            [
              'Item',
              own
                ? effectName('items', p.item) || 'No item'
                : p.item || (p.previousItem ? `Lost ${p.previousItem}` : 'Not revealed'),
              {item: own || !!p.item},
            ],
          ]
        : own
          ? [
              abilityEntry,
              ['Item', effectName('items', p.item) || 'No item', {item: true}],
              ['Tera', p.teraType || 'Unknown', p.teraType],
            ]
          : [
              abilityEntry,
              ['Item', p.item || (p.previousItem ? `Lost ${p.previousItem}` : 'Not revealed'), {item: !!p.item}],
              inference?.teraType
                ? [
                    'Tera · inferred',
                    inference.teraType,
                    {type: inference.teraType, cue: 'green', hint: 'All remaining set definitions have this Tera type'},
                  ]
                : ['Tera', p.teraType || 'Not revealed', p.teraType],
            ];
      // Opponent pages show the same five stat boxes as the own page, estimated (~) from base stats and level.
      const foeStats = own || plain ? null : app.arena.foeStats(page.index);
      const statCells = stats
        ? [
            ...stats.entries.map(([name, value]) => [name, value]),
            [
              'Speed',
              speed.kind === 'known' && speed.modified != null && speed.modified !== speed.value
                ? `${speed.value} → ${speed.modified}`
                : speed.value,
            ],
          ]
        : foeStats
          ? [
              ['Attack', `~${foeStats.atk}`],
              ['Defense', `~${foeStats.def}`],
              ['Sp. Atk', `~${foeStats.spa}`],
              ['Sp. Def', `~${foeStats.spd}`],
              ['Speed', speed.kind === 'estimate' ? `~${speed.value}` : speed.value],
            ]
          : null;
      // A VGC battle is played with Pokémon Champions' data, which changes the type of a few moves.
      const moves = knownMoves(page.side, page.index).map(move =>
        doublesMode() && championsData.moves[move.id]?.type ? {...move, type: championsData.moves[move.id].type} : move,
      );
      const count = Math.max(1, Math.ceil(moves.length / 4));
      pages = Array.from({length: count}, (_, i) => ({
        key: `overview:${i}`,
        label: count > 1 ? `Overview ${i + 1}/${count}` : 'Overview',
        content: `<div class="overview-layout">${facts(summary)}<h3>${stats?.label.startsWith('Original') ? 'Original stats · before Transform' : stats ? 'Stats (before modifiers)' : 'Speed estimate · before modifiers'}</h3>
          ${statCells ? `<div class="stats-layout">${facts(statCells)}</div>` : `<div class="stats-layout">${speedInfo}</div>`}
          <h3>${own ? 'Moves' : 'Revealed moves'}</h3>${moveList(moves.slice(i * 4, i * 4 + 4), 4)}</div>`,
        note: moves.some(m => m.copied)
          ? '* Copied move'
          : own
            ? ''
            : plain
              ? 'Only what this battle has revealed is shown.'
              : inference?.identified
                ? `Role inferred: ${inference.role}. Unrevealed moves/items remain candidates.`
                : inference?.status === 'unmatched'
                  ? 'Reveals do not match this snapshot; showing all candidates.'
                  : 'Unrevealed information stays unknown.',
      }));
      // An opponent's page: revealed facts on top, then its moves in two sections, "Definitely has" and "Could have" (rolePages),
      // all on one page. The dialog is marked as such a page (data-foe-page), which sizes its rows so that every Pokémon's moves fit.
      if (!own && !plain) {
        foePage = true;
        pages = rolePages(
          sets,
          slot.name,
          slot.level,
          statCells
            ? `<div class="stats-layout">${facts(statCells)}</div>`
            : `<div class="stats-layout">${speedInfo}</div>`,
          inference,
          {
            known: {
              ability,
              item: p.item,
              previousItem: p.previousItem,
              teraType: p.teraType,
              inferredTera: inference?.teraType,
            },
            revealed: new Set(moves.filter(m => !m.copied).map(m => moveInformation(m.id).id)),
            certain: certainMoves(sets.snapshot, inference),
          },
        );
      }
    }
  }
  let tab;
  const draw = () => {
    tab = Math.max(0, Math.min(page.tab || 0, pages.length - 1));
    const current = pages[tab];
    const single = pages.length < 2;
    // No tab strip: the footer's page arrows and "Page 1 / 2" already show the pages. Left/right moves between Pokémon like the roster.
    const pagingArrows = page.kind === 'pokemon' ? ['↑', '↓'] : ['←', '→'];
    const nav = `<div class="inspection-footer">${single ? '' : `<div class="inspection-paging"><button id="prev-info-page" aria-label="Previous page">${pagingArrows[0]}</button><span>Page ${tab + 1} / ${pages.length}</span><button id="next-info-page" aria-label="Next page">${pagingArrows[1]}</button></div>`}
      ${page.kind === 'pokemon' ? '<div class="inspection-paging"><button id="prev-info-mon" aria-label="Previous Pokémon">←</button><span>Pokémon</span><button id="next-info-mon" aria-label="Next Pokémon">→</button></div>' : ''}<span><kbd>B</kbd> Close</span></div>`;
    showModal(
      current.title || title,
      `${banner}<div id="info-content">${current.content}</div>${current.note ? `<p class="inspection-note">${escape(current.note)}</p>` : ''}${nav}`,
      page.kind,
    );
    modal.dataset.foePage = String(foePage);
    // An opponent's page names its role in the title. An identified role is drawn in green (Martin, 2026-12-03: identified
    // roles should stand out, not black); the title's text is the same either way.
    if (current.roleLabel)
      $('modal-title').innerHTML =
        `${escape(current.titleLead)}<span class="title-role${current.identified ? ' identified' : ''}">${escape(current.roleLabel)}</span>`;
  };
  // The ability page keeps the title of the first page, role badge included.
  const withExtra = list => [
    ...list,
    ...extra.map(added => ({
      ...added,
      title: list[0].title,
      titleLead: list[0].titleLead,
      roleLabel: list[0].roleLabel,
      identified: list[0].identified,
    })),
  ];
  pages = withExtra(pages);
  draw();
  app.infoPage = {...page, tab, total: pages.length};
  if (page.kind === 'move' || pages[tab].key === 'ability') fitMoveDescription($('info-content'));
  // An opponent's page with its moves grows to use the room it has, up to a limit.
  if (foePage) fitFoePage($('info-content'));
  if ($('prev-info-page')) {
    $('prev-info-page').onclick = () => turnPage(-1);
    $('next-info-page').onclick = () => turnPage(1);
  }
  if ($('prev-info-mon')) {
    $('prev-info-mon').onclick = () => navigateInfo('left');
    $('next-info-mon').onclick = () => navigateInfo('right');
  }
  if ($('retry-sets')) {
    $('retry-sets').onclick = () => {
      const loading = sets.load();
      showInfo(app.infoPage);
      void loading.then(redraw);
    };
    $('retry-sets').focus({preventScroll: true});
  }
}
// The PP a move page shows, as PP remaining over full PP. `page.owner` is the Pokémon the page was opened from:
// {side: 'own' or 'opponent', index}. It returns what moveInformation() takes: `current` and `count`.
//   your Pokémon on the field, in a live battle   the server's own numbers, the same as on its move button
//   your other Pokémon, and every replay          full PP less the PP the battle has shown spent; in a live battle the
//                                                 count the server sent when that Pokémon last chose a move is used
//                                                 when it is lower
//   their Pokémon                                 full PP less the PP the battle has shown spent (Martin, 2026-12-03)
// A move that has not been used reads full over full, like 24/24. A page opened without an owner reads as before
// v1.52.0: the server's numbers when your Pokémon on the field has the move.
function movePP(page) {
  const owner = page.owner;
  const onField = () =>
    doublesMode()
      ? app.doublesView.moveEntry(page.id)
      : currentRequest()?.active?.[0]?.moves?.find(move => move.id === page.id);
  if (!owner) return {current: onField(), count: {}};
  if (owner.side === 'opponent') {
    const known = foes()
      .find(slot => slot.index === owner.index)
      ?.moves?.find(move => move.id === page.id);
    return {current: null, count: {used: known?.used || 0, copied: !!known?.copied}};
  }
  const pokemon = ownTeam()[owner.index - 1];
  if (!pokemon) return {current: onField(), count: {}};
  const finished = !app.fixture && !!app.arena?.finished;
  // Doubles: each of your Pokémon on the field has its own entry in the request.
  const sent =
    finished || !pokemon.active
      ? null
      : doublesMode()
        ? app.state.request?.active?.[pokemon.serverIndex - 1]?.moves?.find(move => move.id === page.id)
        : onField();
  if (Number.isFinite(sent?.pp)) return {current: sent, count: {}};
  const last = lastMovesByPokemon.get(pokemon.ident)?.find(move => move.id === page.id);
  return {
    current: Number.isFinite(last?.maxpp) ? {maxpp: last.maxpp} : null,
    count: {
      used: app.fixture ? 0 : app.arena?.ownPPUsed(pokemon.ident, page.id) || 0,
      left: finished ? undefined : last?.pp,
    },
  };
}
// Pages do not wrap: Down on the last page and Up on the first do nothing.
const turnPage = step => {
  const tab = app.infoPage.tab + step;
  if (tab >= 0 && tab < app.infoPage.total) showInfo({...app.infoPage, tab});
};
// Pokémon pages: left/right is the next Pokémon on the same team, up/down the next page.
// Move pages: left/right is the next move of the same Pokémon.
// Both wrap around at the ends and never leave the team or the Pokémon the page was opened on.
export function navigateInfo(direction) {
  const step = direction === 'left' || direction === 'up' ? -1 : 1;
  const wrap = (list, current) => {
    const at = list.indexOf(current);
    return at < 0 ? list[step > 0 ? 0 : list.length - 1] : list[(at + step + list.length) % list.length];
  };
  if (app.infoPage.kind === 'move') {
    const moves = app.infoPage.moves || [];
    if ((direction === 'left' || direction === 'right') && moves.length > 1)
      showInfo({...app.infoPage, id: wrap(moves, app.infoPage.id), tab: 0});
    return;
  }
  if (direction === 'up' || direction === 'down') {
    turnPage(step);
    return;
  }
  // Only revealed Pokémon: the opponent's unknown slots are skipped, so the page after their last known Pokémon is their first.
  // The pages follow the team row's left-to-right order on both sides.
  const slots = rosterOrder(teamSlots(app.infoPage.side));
  const revealed = slots.flatMap(slot => (slot.revealed ? [slot.index] : []));
  const index = revealed.length ? wrap(revealed, app.infoPage.index) : app.infoPage.index;
  if (index !== app.infoPage.index) showInfo({...app.infoPage, index, tab: 0});
}
export function info(index) {
  if (doublesMode()) {
    app.doublesView.info();
    return;
  }
  if (Number.isInteger(index)) {
    showInfo({kind: 'pokemon', side: 'own', index});
    return;
  }
  const focusedId = document.activeElement?.id || '';
  const slot = focusedId.match(/^(switch|opponent)-(\d+)$/);
  if (slot) {
    showInfo({kind: 'pokemon', side: slot[1] === 'switch' ? 'own' : 'opponent', index: Number(slot[2])});
    return;
  }
  const moveIndex = Number(focusedId.match(/^move-(\d+)$/)?.[1]);
  const move = app.shownMoves.find(shown => shown.index === moveIndex);
  // `moves` lists the ids of the same Pokémon's moves, for left/right on the move page.
  // `owner` is the Pokémon the move belongs to, for the PP on the move page: here the one of yours on the field.
  if (move) {
    showInfo({
      kind: 'move',
      id: move.id,
      moves: app.shownMoves.map(shown => shown.id),
      owner: {
        side: 'own',
        index: ownTeam().findIndex(pokemon => (app.arena ? app.arena.ownActive(pokemon) : pokemon.active)) + 1,
      },
    });
    return;
  }
  // A grayed preview move belongs to the previewed opponent, or to the previewed bench Pokémon.
  const previewMoveIndex = Number(focusedId.match(/^preview-move-(\d+)$/)?.[1]);
  const foe = app.foeMoveIndex ? foeMoveSlots(app.arena?.opponents()[app.foeMoveIndex - 1], app.foeMoveOffset) : null;
  const foeMove = foe?.moves[previewMoveIndex - 1];
  if (foeMove?.id) {
    showInfo({
      kind: 'move',
      id: foeMove.id,
      moves: foe.all.map(known => known.id),
      owner: {side: 'opponent', index: app.foeMoveIndex},
    });
    return;
  }
  const previewMoves = app.previewIndex && !app.foeMoveIndex ? knownMoves('own', app.previewIndex) : [];
  const previewMove = previewMoves[previewMoveIndex - 1];
  if (previewMove)
    showInfo({
      kind: 'move',
      id: previewMove.id,
      moves: previewMoves.map(known => known.id),
      owner: {side: 'own', index: app.previewIndex},
    });
}
