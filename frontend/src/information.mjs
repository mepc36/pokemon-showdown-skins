import {Dex, toID} from '@pkmn/dex';

const targets = {
  normal: 'One adjacent Pokémon',
  self: 'User',
  allAdjacent: 'All adjacent Pokémon',
  allAdjacentFoes: 'All adjacent opponents',
  all: 'Entire field',
  allySide: 'Your side',
  foeSide: 'Opponent’s side',
  adjacentAlly: 'One adjacent ally',
  adjacentAllyOrSelf: 'User or adjacent ally',
  any: 'Any other Pokémon',
  randomNormal: 'Random adjacent opponent',
  allies: 'User and allies',
  allyTeam: 'Your team',
  scripted: 'Depends on the move',
};

// These are reference values, not a damage calculator or predictions about hidden sets.
// `changes` holds the fields a format changes for this move (Pokémon Champions changes power, accuracy, PP or type
// for some moves: src/champions-moves.json). Without it the move is plain Gen 9, as in a random battle.
// PP reads as PP remaining over full PP, like "15/24" or "0/1" (Martin, 2026-12-03); the words "base PP" are gone.
//   currentMove  the server's own entry for a move of your Pokémon on the field: its `pp` and `maxpp` are exact.
//   count        for every other move: {used, copied, champions, left}. `used` is the PP the battle has shown spent
//                (Showdown's moveTrack), taken off the full PP (fullPP). `left` is a PP count the server sent earlier
//                for this move; the lower of the two is shown, since each can miss what the other saw.
export function moveInformation(id, currentMove, changes = null, count = {}) {
  const plain = Dex.moves.get(id);
  const move = changes ? {...plain, ...changes} : plain;
  const full = Number.isFinite(currentMove?.maxpp) ? currentMove.maxpp : fullPP(move, count);
  const spent = Array.isArray(count.used) ? Math.max(...count.used) : count.used || 0;
  const counted = Math.max(0, full - spent);
  const left = Number.isFinite(currentMove?.pp)
    ? currentMove.pp
    : Number.isFinite(count.left)
      ? Math.min(count.left, counted)
      : counted;
  const power =
    move.category === 'Status'
      ? '—'
      : move.damage === 'level'
        ? 'User’s level'
        : typeof move.damage === 'number'
          ? `${move.damage} damage`
          : move.ohko
            ? 'One-hit KO'
            : move.basePower || 'Variable';
  return {
    id: move.id,
    name: move.name,
    type: move.type,
    category: move.category,
    power,
    accuracy: move.accuracy === true ? 'No accuracy check' : `${move.accuracy}%`,
    priority: move.priority > 0 ? `+${move.priority}` : String(move.priority),
    target: targets[move.target] || move.target,
    pp: `${left}/${full}`,
    contact: move.flags?.contact ? 'Yes' : 'No',
    disabled: !!currentMove?.disabled,
    description: move.desc || move.shortDesc || 'No additional description available.',
    summary: move.shortDesc || move.desc || '',
  };
}

// A move's full PP, worked out the way Showdown's own tooltip does it (getPPUseText in
// vendor/pokemon-showdown/battle-tooltips.ts). Every move comes with its PP raised by three fifths (Shadow Ball: 15
// becomes 24), except a move with 1 PP and a move that takes no PP Ups. A Pokémon Champions battle caps the PP at 20
// and gives (PP / 5 + 1) * 4. A move copied by Transform has 5.
export function fullPP(move, {champions = false, copied = false} = {}) {
  if (copied) return 5;
  const base = champions ? Math.min(move.pp, 20) : move.pp;
  if (base === 1 || move.noPPBoosts) return base;
  return champions ? (base / 5 + 1) * 4 : (base * 8) / 5;
}

// An ability's name and whole description, for the ability page.
export function abilityInformation(name) {
  const ability = Dex.abilities.get(name);
  if (!ability.exists) return {name: name || 'Unknown', description: ''};
  return {name: ability.name, description: ability.desc || ability.shortDesc || 'No description available.'};
}

// The party list contains all current moves, including Transform copies. An
// active action request can be reduced to a locked move or Struggle, so use it
// only to attach matching PP/disabled information, never to erase known moves.
export function knownOwnMoves(pokemon, request) {
  const matches = pokemon?.active && request?.side?.pokemon?.some(p => p.active && p.ident === pokemon.ident);
  const current = matches ? request.active?.[0]?.moves || [] : [];
  const ids = pokemon?.moves?.length ? pokemon.moves : current.map(m => m.id);
  return ids.map(id => {
    const move = Dex.moves.get(id);
    return {id: move.id, name: move.name, current: current.find(m => Dex.moves.get(m.id).id === move.id)};
  });
}

export function speciesInformation(name) {
  const species = Dex.species.get(name);
  return {
    types: species.exists ? species.types : [],
    abilities: species.exists ? [...new Set(Object.values(species.abilities))] : [],
    gender: species.gender || '',
  };
}

export function effectName(kind, id) {
  return id ? Dex[kind].get(id).name : '';
}
// True when the item is the Mega Stone of that species: Altarianite for Altaria.
export function holdsMegaStone(itemId, speciesName) {
  const stone = itemId ? Dex.items.get(itemId).megaStone : null,
    species = Dex.species.get(speciesName);
  if (!stone || !species.exists) return false;
  return typeof stone === 'string'
    ? Dex.species.get(stone).baseSpecies === species.baseSpecies
    : species.name in stone || species.baseSpecies in stone;
}
// The Mega Evolved form a Pokémon becomes with that item: "Altaria-Mega" for Altaria holding Altarianite. '' when the
// item is not that species' Mega Stone.
export function megaFormOf(itemId, speciesName) {
  const stone = itemId ? Dex.items.get(itemId).megaStone : null,
    species = Dex.species.get(speciesName);
  if (!stone || !species.exists) return '';
  if (typeof stone === 'string') return Dex.species.get(stone).baseSpecies === species.baseSpecies ? stone : '';
  return stone[species.name] || stone[species.baseSpecies] || '';
}
// The name of the species a form belongs to: "Charizard" for Charizard-Mega-Y. A name that is no Pokémon comes back as it is.
export const baseSpeciesName = name => {
  const species = Dex.species.get(name || '');
  return species.exists ? species.baseSpecies : name || '';
};
// True for a Mega Evolved form, such as Altaria-Mega.
export const isMegaForm = speciesName => !!Dex.species.get(speciesName).isMega;

// The server request lists the active Pokémon first, so its order changes on
// every switch. Keep the first order seen (the lead first) and remember each
// entry's current request position, which is what /choose switch needs.
export function stableOwnOrder(team, previousOrder = []) {
  const idents = team.map(pokemon => pokemon.ident);
  // Remembered idents stay in place even while a request is missing, so a
  // reconnect or an empty request between turns never resets the order.
  const order = [...previousOrder, ...idents.filter(ident => !previousOrder.includes(ident))];
  return {
    order,
    team: order
      .filter(ident => idents.includes(ident))
      .map(ident => {
        const serverIndex = idents.indexOf(ident) + 1;
        return {...team[serverIndex - 1], serverIndex};
      }),
  };
}

// Renderer HP for the player's own Pokémon. The request already knows the
// result of the turn before the hit animates, so roster bars read the
// renderer's copy, which only changes when the damage line plays.
// During a replay the renderer is the only truthful source: a Pokémon it has not
// shown yet is at full health with no status, never the server's end state.
// Exact HP with its percentage to one decimal place, like "75/301 (24.9%)". A fainted Pokémon reads
// "0/301 (0%)" once the battle has shown its full HP.
export function ownExactHealth(battle, pokemon, replaying = false, requestCurrent = true) {
  const health = ownDisplayedHealth(battle, pokemon, replaying, requestCurrent);
  const shown = health.condition.match(/^(\d+)\/(\d+)/);
  if (!shown && !health.fainted) return '—';
  const client = battle?.mySide?.pokemon?.find(p => p.ident === pokemon?.ident);
  const maxhp = shown ? Number(shown[2]) : client?.maxhp > 0 ? client.maxhp : 0;
  const hp = shown ? Number(shown[1]) : 0;
  return maxhp ? `${hp}/${maxhp} (${Math.round((hp / maxhp) * 1000) / 10}%)` : '0 (0%)';
}
// A benched Pokémon's HP and status can change with no line in the battle log: Regenerator heals a third of max HP
// at the switch-out (data/abilities.ts calls pokemon.heal(), which writes nothing), and Natural Cure cures a status
// the same way. The renderer's copy never learns of it; the request does. So a Pokémon that is on the bench in both
// the renderer and the request reads the request, once the renderer has played every line it was given. While
// lines are still playing, the renderer's copy stays in charge, so nothing shows before its animation.
// requestCurrent: false once the battle has ended. The server sends no request after the last turn, so the last
// request is one turn old by then and the renderer's copy is the only record of how the battle ended.
export function ownDisplayedHealth(battle, pokemon, replaying = false, requestCurrent = true) {
  const client = battle?.mySide?.pokemon?.find(p => p.ident === pokemon?.ident);
  const benched =
    !!client &&
    !replaying &&
    requestCurrent &&
    battle.atQueueEnd === true &&
    !pokemon?.active &&
    !battle.mySide.active?.includes(client) &&
    /^\d+\/\d+/.test(pokemon?.condition || '');
  if (client && !benched && Number.isFinite(client.hp) && client.maxhp > 0) {
    return {
      percent: client.fainted ? 0 : Math.max(0, Math.min(100, (client.hp / client.maxhp) * 100)),
      fainted: !!client.fainted,
      condition: client.fainted ? '0 fnt' : `${client.hp}/${client.maxhp}${client.status ? ` ${client.status}` : ''}`,
    };
  }
  if (replaying) {
    const maxhp = pokemon?.condition?.match(/\/(\d+)/)?.[1];
    return {percent: 100, fainted: false, condition: maxhp ? `${maxhp}/${maxhp}` : ''};
  }
  const health = pokemon?.condition?.match(/^(\d+)\/(\d+)/),
    fainted = /fnt/.test(pokemon?.condition || '');
  return {
    percent: fainted ? 0 : health ? Math.max(0, Math.min(100, (Number(health[1]) / Number(health[2])) * 100)) : 100,
    fainted,
    condition: pokemon?.condition || '',
  };
}

// Reuse the pinned client's calculator, never scrape tooltip HTML or guess a set.
export function pokemonSpeed(battle, side, index) {
  const unknown = {kind: 'unknown', value: 'Unknown', note: 'Speed is not available yet.'};
  if (!battle || !Number.isInteger(index) || index < 1 || index > 6) return unknown;
  const server = side === 'own' ? battle.myPokemon?.[index - 1] : null;
  const pokemon =
    side === 'own'
      ? battle.mySide.pokemon.find(p => p.ident === server?.ident)
      : side === 'opponent'
        ? battle.farSide.pokemon[index - 1]
        : null;
  const tooltips = battle.scene.tooltips;
  const valid = value => Number.isFinite(value) && value > 0;

  // Transform copies hidden stats: follow Showdown's tooltip and show an estimate.
  if (server && !pokemon?.volatiles.transform) {
    if (!valid(server.stats?.spe)) return unknown;
    const speed = {
      kind: 'known',
      value: server.stats.spe,
      note: 'Unmodified Speed comes from your latest team request, before boosts, status, items, abilities and field effects.',
    };
    // Request data can be ahead of the animation/replay. Never mix those states,
    // or apply the active Pokémon's boosts to a different party slot.
    if (battle.atQueueEnd && server.active && pokemon && !pokemon.fainted && battle.mySide.active.includes(pokemon)) {
      const modified = tooltips.calculateModifiedStats(pokemon, server).spe;
      if (valid(modified)) {
        speed.modified = modified;
        speed.note +=
          ' Modified Speed includes known battle effects. Move priority and Trick Room can change turn order.';
      }
    }
    return speed;
  }

  if (!pokemon?.speciesForme || !pokemon.getSpecies().exists) return unknown;
  const {min, ev84, max} = tooltips.getSpeedRange(pokemon);
  const random = battle.tier.includes('Random');
  const values = battle.gen < 3 && random ? [max] : random ? [min, ev84] : [min, max];
  if (!values.every(valid)) return unknown;
  return {
    kind: 'estimate',
    value: [...new Set(values)].join(random ? ' or ' : '–'),
    note: 'Showdown estimate from the displayed species and level, before boosts, status, items, abilities and field effects. This is not a revealed stat.',
  };
}

// Own private request values already include IVs, EVs and nature. These are
// unmodified stats, not species base stats or a guess at an opponent's spread.
export function ownPokemonStats(battle, index) {
  const server = Number.isInteger(index) && index >= 1 && index <= 6 ? battle?.myPokemon?.[index - 1] : null;
  const pokemon = battle?.mySide?.pokemon?.find(p => p.ident === server?.ident);
  const transformed = !!pokemon?.volatiles?.transform;
  const fields = [
    ['Attack', 'atk'],
    ['Defense', 'def'],
    ['Sp. Atk', 'spa'],
    ['Sp. Def', 'spd'],
  ];
  return {
    label: transformed ? 'Original stats · before Transform' : 'Your stats · before battle modifiers',
    entries: fields.map(([name, id]) => [
      name,
      Number.isFinite(server?.stats?.[id]) && server.stats[id] > 0 ? server.stats[id] : 'Unknown',
    ]),
    note: transformed
      ? 'These are the original request stats, not the copied opponent’s current stats.'
      : 'Exact values from your private team request, including IVs, EVs and nature. Boosts, items and other battle modifiers are not applied.',
  };
}

// The pinned renderer already tracks switches, Illusion, forms and public reveals.
// Read its far side only; never fill gaps from species abilities or random sets.
export function opponentSlots(side) {
  return Array.from({length: 6}, (_, i) => {
    const pokemon = side?.pokemon?.[i];
    const base = {index: i + 1, revealed: !!pokemon?.speciesForme};
    if (!base.revealed) return {...base, name: 'Not revealed', moves: []};
    const percent = pokemon.fainted
      ? 0
      : Number.isFinite(pokemon.hp) && pokemon.maxhp > 0
        ? Math.max(0, Math.min(100, (pokemon.hp / pokemon.maxhp) * 100))
        : null;
    return {
      ...base,
      name: pokemon.getSpeciesForme?.() || pokemon.speciesForme,
      level: pokemon.level,
      gender: pokemon.gender || '',
      active: !!side.active?.includes(pokemon),
      fainted: !!pokemon.fainted,
      percent,
      // The Pokémon that just fainted on the field, until its replacement comes in. Showdown empties the active
      // slot on a faint and keeps the Pokémon in lastPokemon (the same test battle.ts uses).
      faintedOnField: !!pokemon.fainted && side.lastPokemon === pokemon && !side.active?.some(Boolean),
      health: pokemon.fainted ? 'Fainted' : percent === null ? 'HP unknown' : `~${Math.round(percent)}% HP`,
      status: pokemon.status || '',
      types: pokemon.getTypeList?.() || Dex.species.get(pokemon.speciesForme).types,
      ability: pokemon.ability || pokemon.baseAbility || '',
      item: pokemon.item || '',
      baseAbility: pokemon.baseAbility || '',
      transformed: !!pokemon.volatiles?.transform,
      previousItem: pokemon.prevItem || '',
      previousItemEffect: pokemon.prevItemEffect || '',
      itemEffect: pokemon.itemEffect || '',
      teraType: pokemon.terastallized || pokemon.teraType || '',
      // Its nature, known only from an open team sheet (a VGC battle in a Pokémon Champions format).
      nature: pokemon.nature || '',
      // Set once this Pokémon has Terastallized, to the type it became.
      terastallized: pokemon.terastallized || '',
      // moveTrack contains publicly observed moves. A '*' marks a copied move. `used` is the PP the battle has shown
      // spent on the move, as Showdown counts it (2 for a use against Pressure; Infinity once it is known to be empty).
      moves: (pokemon.moveTrack || []).map(([name, used]) => ({
        id: Dex.moves.get(name.replace(/^\*/, '')).id,
        name: Dex.moves.get(name.replace(/^\*/, '')).name,
        copied: name.startsWith('*'),
        used: used || 0,
      })),
    };
  });
}

// VGC (v1.64.0; Martin, 2026-12-07): the look of one of their six Pokémon in their side panel. `slot` is an entry of
// the renderer's opponentsPlain(): team preview has named all six, `seen` says the Pokémon has been on the field, and
// `home` says they did not bring it, which is known once as many have been seen as they brought.
//   active    revealed and on the field        in color, green, with a blue edge
//   inactive  revealed and not on the field    in color, yellow
//   fainted   fainted                          gray picture, red
//   possible  possibly brought, not seen yet   gray picture, gray (all six at the start of the battle)
//   out       not brought                      gray picture, gray (v1.92.0; not shown in v1.81.0 to v1.91.0)
export const FOE_SIX_WORDS = {
  active: 'on the field',
  inactive: 'seen, not on the field',
  fainted: 'fainted',
  possible: 'not seen yet',
  out: 'not brought',
};
// A nature by its name: the stat it raises and the stat it lowers, both '' for a nature that changes nothing (Hardy).
// null for a name that is no nature, the empty name included.
export function natureEffect(name) {
  const nature = Dex.natures.get(name || '');
  return nature?.exists ? {name: nature.name, plus: nature.plus || '', minus: nature.minus || ''} : null;
}
// Pokémon Champions, level 50 (a VGC regulation): the lowest and the highest value one stat other than HP can have for a
// Pokémon whose nature is known and whose stat points are not, which is what an open team sheet tells.
//   stat = base + stat points + 20, with 0 to 32 stat points in one stat;
//   a nature that raises the stat: trunc(stat * 110 / 100); one that lowers it: trunc(stat * 90 / 100).
// That is statModify() in data/mods/champions/scripts.ts of Showdown's server, without the Level Clause Mod, and the
// limit of 32 in sim/team-validator.ts, both read on 2026-12-21. Boosts, items and the field are not in it.
// Returns [lowest, highest], or null when the base stat or the nature is not known.
export function championsStatRange(base, natureName, stat) {
  const nature = natureEffect(natureName);
  if (!Number.isFinite(base) || !nature) return null;
  const withNature = value =>
    nature.plus === stat
      ? Math.trunc(Math.trunc(value * 110) / 100)
      : nature.minus === stat
        ? Math.trunc(Math.trunc(value * 90) / 100)
        : value;
  return [withNature(base + 20), withNature(base + 32 + 20)];
}
// A random battle's stat rows (v1.96.0; Martin, 2026-12-28). What he needs to see at a glance: "is my mon a physical
// or a special attacker, is my mon a physical or a special defender, and same 2 qs for their mon? This is so I know
// if ill do a lot of dmg or not". So a panel's four stat boxes are white and carry two marks, and one box has a color:
//   ⚔️  stands in the higher of Atk and SpA: the kind of attacker the Pokémon is.
//   🛡️  stands in the higher of Def and SpD: the side it defends best.
//   The ⚔️ box is green ('good') when it hits the other Pokémon's weaker side, which is when the other's 🛡️ stands
//   in the other row, and red ('bad') when the other's 🛡️ stands in the same row. Both sides follow this one rule
//   ("Change their side to have the same rule", "So their sword box should be green when it hits my weaker side").
// Atk and Def are the physical row, SpA and SpD the special row. Two equal stats both carry the mark. A ⚔️ box has
// no color when the other Pokémon's Def and SpD are equal or not known. It compares stats and nothing else: not the
// moves either Pokémon carries, and no boosts beyond what the stats already hold.
// `mine` and `theirs` are {atk, def, spa, spd}, numbers or null. Returns, for the panel of `mine`,
// {atk, def, spa, spd}, each {mark, cue}: mark is '⚔️', '🛡️' or '', and cue is 'good', 'bad' or ''.
export function statMarks(mine = {}, theirs = {}) {
  const known = value => Number.isFinite(value);
  // Which row holds the higher of two stats: 'physical', 'special', 'both' for a tie, '' when one is not known.
  const higherRow = (physical, special) =>
    !known(physical) || !known(special)
      ? ''
      : physical === special
        ? 'both'
        : physical > special
          ? 'physical'
          : 'special';
  const sword = higherRow(mine.atk, mine.spa),
    shield = higherRow(mine.def, mine.spd),
    theirShield = higherRow(theirs.def, theirs.spd);
  const attack = row =>
    sword !== row && sword !== 'both'
      ? {mark: '', cue: ''}
      : {mark: '⚔️', cue: !theirShield || theirShield === 'both' ? '' : theirShield === row ? 'bad' : 'good'};
  const defense = row => ({mark: shield === row || shield === 'both' ? '🛡️' : '', cue: ''});
  return {atk: attack('physical'), spa: attack('special'), def: defense('physical'), spd: defense('special')};
}
// The id of the species a Pokémon's name belongs to, whatever its form: "Charizard-Mega-Y" is "charizard".
export const baseSpeciesId = name => toID(Dex.species.get(name || '').baseSpecies || name);

export function foeSixState(slot) {
  if (slot.fainted) return 'fainted';
  if (slot.home) return 'out';
  if (!slot.seen) return 'possible';
  return slot.active ? 'active' : 'inactive';
}

// VGC (v1.92.0; Martin, 2026-12-27: "render my 6 mons underneath my moves in vgc doubles format"): the look of one
// of your own six in your side panel. `slot` is an entry of the renderer's ownSix(). The looks are the ones their six
// have (his words: "Active pokemon should always be green, unfainted revealed pench pokemon yellow, fainted revealed
// pokemon red, unbrought pokemon gray"). Since v1.102.0 one you left behind has no cell during a battle (sixPlaces);
// its 'out' look is still what says so.
//   active    on the field                     in color, green, with a blue edge
//   inactive  brought, not on the field        in color, yellow
//   fainted   fainted                          gray picture, red
//   out       not brought                      gray picture, gray
//   possible  team preview, nobody picked yet  gray picture, gray (all six)
export const OWN_SIX_WORDS = {
  active: 'on the field',
  inactive: 'not on the field',
  fainted: 'fainted',
  out: 'not brought',
  possible: 'not picked yet',
};
export function ownSixState(slot, atPreview = false) {
  if (atPreview) return 'possible';
  if (!slot.brought) return 'out';
  if (slot.fainted) return 'fainted';
  return slot.active ? 'active' : 'inactive';
}

// Where each Pokémon of a side stands in its side panel, in columns of two.
// v1.102.0 (Martin, 2026-12-29): a Pokémon that was not brought has no cell at all ("Right now we send unbrought
// pokemon to far right. Instead I want to just delete their sprites entirely. Some only show 4 not 6. Do same for my
// side. Keep other presentation rules"), and your own side is the mirror of theirs ("make my active pokemon appear in
// far right column not far left. And my bench pokemon in left column not right column. That way mine and theirs are
// mirrors of each other"). So each side's Pokémon on the field stand in the column next to the field.
//   the first column   the Pokémon on the field, in the order of their places; a place nobody stands on any more
//                      is taken by a fainted one, so one Pokémon left alone has a fainted one under it ("If either of
//                      us has only 1 active pokemon left then there should be 1 red 1 green", 2026-12-27)
//   the next columns   the ones in the back: the ones that can still come in, then the fainted, then the ones of
//                      theirs that nobody has seen yet, which may be in the back or not brought
// The first column is the left one on their side and the right one on your side (`mirror`).
// Their side has three columns while one of theirs is not seen yet, and two once all four they brought are known,
// because the two they left behind are gone from then on. Your own side has two columns for the whole battle.
// At team preview, and until somebody has been on the field, all six stand in the team's order, three to a row, on
// both sides, with no mirror.
// `slots`: [{state, order}] in the team preview's order, `state` one of the five looks and `order` the place on the
// field of one that is on it (0 or 1). Returns the entries that have a cell, each with its `column` and `row`, from
// 1, and `columns`, the number of columns the side uses (2 or 3), which says how the cells stand in the panel: two
// columns stand in its middle (battle-screen.js).
// History: in v1.64.0 to v1.91.0 their six stood in the team preview's order, and from v1.81.0 only the four brought
// showed. In v1.92.0 to v1.101.0 the ones not brought stood in the right column, in gray, and your own side had the
// same columns as theirs, with the ones on the field at the left.
export function sixPlaces(slots, {mirror = false} = {}) {
  const of = state => slots.filter(slot => slot.state === state);
  if (!slots.some(slot => ['active', 'inactive', 'fainted'].includes(slot.state)))
    return slots.map((slot, at) => ({...slot, column: (at % 3) + 1, row: Math.floor(at / 3) + 1, columns: 3}));
  const fainted = of('fainted'),
    onField = of('active').sort((first, second) => (first.order || 0) - (second.order || 0));
  const first = [...onField, ...fainted].slice(0, 2),
    shown = [...first, ...of('inactive'), ...fainted.filter(slot => !first.includes(slot)), ...of('possible')];
  const columns = Math.max(2, Math.ceil(shown.length / 2));
  return shown.map((slot, at) => {
    const column = Math.floor(at / 2) + 1;
    return {...slot, column: mirror ? columns + 1 - column : column, row: (at % 2) + 1, columns};
  });
}

// Their roster during a replay (Martin, 2026-11-30): everything the whole battle showed about their Pokémon is on screen
// from the first turn, and only what changes during a battle follows the replay.
//   current  their slots at the replay's current point (opponentSlots)
//   known    their slots at the end of the battle
// From the end of the battle: which Pokémon they have, every move seen, the ability, the item and the Tera type.
// From the current point: who is on the field, HP, status, fainted, types, whether it has Terastallized yet, and the
// PP each move has used so far (none for a move the replay has not shown yet).
// A Pokémon that has not come in yet at the current point is on the bench at full HP. An item shows as lost only from
// the point where it was lost; before that the Pokémon holds it. A slot whose Pokémon differs between the two (Illusion)
// is left as the replay has it.
export function replaySlots(current, known) {
  const base = name => Dex.species.get(name).baseSpecies;
  return known.map((end, i) => {
    const now = current[i]?.revealed ? current[i] : null;
    if (!end.revealed || (now && base(now.name) !== base(end.name))) return current[i] || end;
    const state = now
      ? {
          name: now.name,
          active: now.active,
          fainted: now.fainted,
          faintedOnField: now.faintedOnField,
          percent: now.percent,
          health: now.health,
          status: now.status,
          types: now.types,
          terastallized: now.terastallized,
          transformed: now.transformed,
        }
      : {
          active: false,
          fainted: false,
          faintedOnField: false,
          percent: 100,
          health: '~100% HP',
          status: '',
          types: Dex.species.get(end.name).types,
          terastallized: '',
          transformed: false,
        };
    const lost = !!now && !now.item && !!now.previousItem;
    const usedNow = move => now?.moves?.find(shown => shown.id === move.id && shown.copied === move.copied)?.used || 0;
    return {
      ...end,
      ...state,
      moves: end.moves.map(move => ({...move, used: usedNow(move)})),
      ability: now?.ability || end.baseAbility || end.ability,
      baseAbility: now?.baseAbility || end.baseAbility,
      item: lost ? '' : now?.item || end.item || end.previousItem,
      previousItem: lost ? now.previousItem : '',
      previousItemEffect: lost ? now.previousItemEffect : '',
      itemEffect: now?.itemEffect || '',
      teraType: now?.teraType || end.teraType,
    };
  });
}

// Regenerator on the opponent's side. The heal at the switch-out reaches no client, so the opponent's Pokémon keeps
// the HP it left with until it comes back in and its switch line gives the real number. Until then its bench HP
// is shown with the heal added: a third of max HP, capped at full. This is done only when Regenerator is known:
// revealed, or (inferredAbility) the only ability the sets that still fit allow. A different revealed ability
// means no heal. The caller leaves out a Pokémon that left with its ability switched off (leftWithAbilityOff).
export function regeneratorEstimate(slot, inferredAbility = '') {
  if (!slot.revealed || slot.active || slot.fainted || slot.transformed || slot.percent === null || slot.percent >= 100)
    return slot;
  if (Dex.abilities.get(slot.ability || inferredAbility).id !== 'regenerator') return slot;
  const percent = Math.min(100, slot.percent + 100 / 3);
  return {...slot, percent, health: `~${Math.round(percent)}% HP`};
}

// Regenerator does nothing when its holder leaves the field with its ability switched off. Two things do that, and
// the server reports both in the battle's own lines (data/moves.ts gastroacid, data/abilities.ts neutralizinggas):
//   |-endability|p2a: Alomomola                     Gastro Acid (and anything else that ends an ability) hit it
//   |-ability|p1a: Weezing|Neutralizing Gas         a Pokémon with Neutralizing Gas came in, on either side
//   |-end|p1a: Weezing|ability: Neutralizing Gas    that Pokémon left or lost the ability
// Given the lines played so far, this returns the idents ("p2: Alomomola") of the Pokémon whose last switch-out
// happened with the ability off. A Pokémon that leaves again later, with its ability working, drops out of the set.
export function leftWithAbilityOff(lines) {
  const occupant = new Map(); // field position ("p2a") -> ident of the Pokémon standing there
  const ended = new Set(); // positions whose Pokémon had its ability ended since it came in
  const gas = new Set(); // positions whose Pokémon's Neutralizing Gas is in effect
  const off = new Set();
  for (const line of lines) {
    const [, type, who = '', detail = ''] = String(line).split('|');
    const position = who.match(/^(p\d[a-z]): /)?.[1];
    if (!position) continue;
    if (type === 'switch' || type === 'drag') {
      const leaving = occupant.get(position);
      // The heal is decided as the Pokémon leaves, which is before the line that brings its replacement in.
      if (leaving) {
        if (ended.has(position) || gas.size) off.add(leaving);
        else off.delete(leaving);
      }
      // Baton Pass hands Gastro Acid on to the Pokémon that comes in.
      if (!/\[from\] (?:move: )?Baton Pass/i.test(line)) ended.delete(position);
      gas.delete(position);
      occupant.set(position, `${position.slice(0, 2)}: ${who.slice(who.indexOf(': ') + 2)}`);
    } else if (type === '-endability') ended.add(position);
    else if (type === '-ability' && detail === 'Neutralizing Gas') gas.add(position);
    else if ((type === '-end' && detail === 'ability: Neutralizing Gas') || type === 'faint') gas.delete(position);
  }
  return off;
}

// The move the Pokémon at a field position ("p2a") last chose since it came in, as a move id, or '' when it has chosen
// none. A Choice item locks its holder into that move until it leaves the field. `lines` are the battle's lines played
// so far. A move the Pokémon did not choose does not count: one called by another move (Sleep Talk) or by an ability
// (Magic Bounce, Dancer) carries "[from]". "[from]lockedmove" is the Pokémon's own move going on (Outrage, Fly).
export function lastChosenMove(lines, position) {
  for (let at = lines.length - 1; at >= 0; at--) {
    const line = String(lines[at]);
    const [, type, who = '', name = ''] = line.split('|');
    if (!who.startsWith(`${position}: `)) continue;
    if (type === 'switch' || type === 'drag') return '';
    if (type !== 'move') continue;
    const from = line
      .match(/\|\[from\] ?([^|]*)/)?.[1]
      .trim()
      .toLowerCase();
    if (from && from !== 'lockedmove') continue;
    return Dex.moves.get(name).id;
  }
  return '';
}
// True for Choice Band, Choice Scarf and Choice Specs, by name or id.
export const isChoiceItem = item => !!item && !!Dex.items.get(item).isChoice;

// Left-to-right order of both team rows: the Pokémon on the field (also one that just fainted there, until its
// replacement comes in), then revealed and alive, then not revealed, then fainted. The fainted stand last on both
// rows; your row never has a Pokémon that is not revealed during a battle. Inside a group the Foe row keeps reveal
// order and your row keeps the order first seen. Each slot keeps its `index`, so a button's id still names the same
// Pokémon.
export function rosterOrder(slots) {
  const group = slot => (slot.active || slot.faintedOnField ? 0 : !slot.revealed ? 2 : slot.fainted ? 3 : 1);
  return [...slots].sort((first, second) => group(first) - group(second) || first.index - second.index);
}
