import {Dex} from '@pkmn/dex';
import uiData from './showdown-ui-data.json' with {type: 'json'};

// What the side panels need to know about a move against one Pokémon, beyond what Showdown's own tooltip
// calculation (getMoveEffectiveness in vendor/pokemon-showdown/battle-tooltips.ts) already works out. That function
// covers the type chart, the type-absorbing abilities (Volt Absorb, Flash Fire, Levitate, ...), Soundproof,
// Bulletproof, Overcoat, Wonder Guard, Sturdy, Damp, Good as Gold, Aroma Veil, the veils, Comatose, Purifying Salt,
// Corrosion, Scrappy, Substitute, Misty and Psychic Terrain. Everything below is a rule it leaves out. Each rule was
// read from data/abilities.ts, data/moves.ts and sim/pokemon.ts on smogon/pokemon-showdown master, 2026-11-29.
// TODO: Immunities from held items are not applied when the item is not revealed: Heavy-Duty Boots against
// Stealth Rock, Spikes and Toxic Spikes, Safety Goggles against powder moves, Air Balloon against Ground moves,
// Ability Shield against Mold Breaker. Martin asked for this to wait for a later branch (2026-11-29).

const id = text =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
// An attacker with one of these abilities ignores the target's ability.
const MOLD_BREAKERS = new Set(['moldbreaker', 'teravolt', 'turboblaze']);
// Moves that reach the user, its own side, the opposing side as a whole, or the field: no single target blocks them.
const NO_TARGET = new Set([
  'adjacentAlly',
  'adjacentAllyOrSelf',
  'self',
  'allySide',
  'foeSide',
  'all',
  'allies',
  'allyTeam',
]);
const PRIORITY_BLOCKERS = new Set(['queenlymajesty', 'dazzling', 'armortail']);
// Abilities that keep their holder's stats from being lowered by another Pokémon, and which stats: every stat, or
// one. Mirror Armor sends the drop back, so it does not land either.
const DROP_BLOCKERS = {
  clearbody: 'all',
  whitesmoke: 'all',
  fullmetalbody: 'all',
  mirrorarmor: 'all',
  hypercutter: ['atk'],
  bigpecks: ['def'],
  keeneye: ['accuracy'],
  illuminate: ['accuracy'],
  mindseye: ['accuracy'],
};
// Which status condition each ability keeps its holder from getting.
const STATUS_BLOCKERS = {
  immunity: ['psn', 'tox'],
  pastelveil: ['psn', 'tox'],
  limber: ['par'],
  insomnia: ['slp'],
  vitalspirit: ['slp'],
  sweetveil: ['slp'],
  waterveil: ['brn'],
  waterbubble: ['brn'],
  thermalexchange: ['brn'],
  magmaarmor: ['frz'],
};

// True when the attacker's move ignores the target's ability: Mold Breaker, Teravolt and Turboblaze always,
// Mycelium Might for its holder's status moves, and Moongeist Beam, Sunsteel Strike and Photon Geyser by themselves.
export function ignoresTargetAbility(moveId, category, sourceAbility) {
  const ability = id(sourceAbility),
    move = Dex.moves.get(moveId);
  return MOLD_BREAKERS.has(ability) || (ability === 'myceliummight' && category === 'Status') || !!move.ignoreAbility;
}
// Only abilities that Showdown marks breakable are ignored: Comatose and Shields Down keep working against Mold Breaker.
export const breakable = ability => !!Dex.abilities.get(ability).flags?.breakable;

// The status condition a status move tries to give its target: 'psn', 'tox', 'par', 'slp', 'brn' or 'frz'; Yawn counts as sleep.
export function inflictedStatus(moveId) {
  const move = Dex.moves.get(moveId);
  if (move.category !== 'Status') return '';
  return move.status || (move.volatileStatus === 'yawn' ? 'slp' : '');
}

// The stats a status move lowers on its target when lowering stats is all it does to it: Charm ['atk'], Tickle
// ['atk', 'def'], Parting Shot ['atk', 'spa']. [] for every other move, also one that lowers a stat next to
// something else (Toxic Thread poisons too; Defog still clears hazards; Strength Sap still heals).
export function loweredStats(moveId) {
  const move = Dex.moves.get(moveId);
  if (move.category !== 'Status' || NO_TARGET.has(move.target) || move.status || move.volatileStatus) return [];
  const boosts = Object.entries((move.id === 'partingshot' ? {atk: -1, spa: -1} : move.boosts) || {});
  return boosts.length && boosts.every(([, stages]) => stages < 0) ? boosts.map(([stat]) => stat) : [];
}

// True when the target blocks the move for a reason Showdown's tooltip calculation leaves out.
// situation: {moveId, category, moveType (the type the attacker uses the move with), sourceAbility, sourceFullHp,
// sourceGrounded, targetAbility (already blank when the attacker ignores it), targetTypes, targetStatus, grounded (the
// target), electricTerrain, mistyTerrain, psychicTerrain, grassyTerrain, safeguard, mist (both on the target's side),
// sourceLevel, targetLevel, sourceGender, targetGender ('M', 'F' or anything else for none), targetItemless (true only
// when the target is known to hold nothing)}.
// The second half lists moves that fail for a reason other than an immunity (Martin, 2026-11-30: "Can we handle
// these cases too?"): Trick into Sticky Hold, Whirlwind into Suction Cups, Charm into Clear Body, a one-hit KO move
// into a higher level, Attract into the same gender, the ability-changing moves into an ability that cannot change.
export function extraBlock({
  moveId,
  category,
  moveType = '',
  sourceAbility = '',
  sourceFullHp = false,
  sourceGrounded = true,
  targetAbility = '',
  targetTypes = [],
  targetStatus = '',
  grounded = true,
  electricTerrain = false,
  mistyTerrain = false,
  psychicTerrain = false,
  grassyTerrain = false,
  safeguard = false,
  mist = false,
  sourceLevel = 0,
  targetLevel = 0,
  sourceGender = '',
  targetGender = '',
  targetItemless = false,
}) {
  const move = Dex.moves.get(moveId);
  if (!move.exists || NO_TARGET.has(move.target)) return false;
  const source = id(sourceAbility),
    target = id(targetAbility);
  const types = targetTypes.map(type => id(type));
  if (move.flags?.wind && target === 'windrider') return true;
  // Priority the move gets from its user: Prankster for status moves, Triage for healing moves (Draining Kiss),
  // Gale Wings for Flying moves at full HP, and Grassy Glide on Grassy Terrain. Queenly Majesty, Dazzling and Armor
  // Tail block a priority move, and so does Psychic Terrain for a target on the ground.
  const priority =
    move.priority +
    (category === 'Status' && source === 'prankster' ? 1 : 0) +
    (source === 'triage' && move.flags?.heal ? 3 : 0) +
    (source === 'galewings' && moveType === 'Flying' && sourceFullHp ? 1 : 0) +
    (move.id === 'grassyglide' && grassyTerrain && sourceGrounded ? 1 : 0);
  if (priority > 0 && (PRIORITY_BLOCKERS.has(target) || (psychicTerrain && grounded))) return true;
  // A one-hit KO move fails against a Pokémon of a higher level. Poltergeist fails against a Pokémon that holds nothing.
  if (move.ohko && sourceLevel > 0 && targetLevel > sourceLevel) return true;
  if (move.id === 'poltergeist' && targetItemless) return true;
  if (category !== 'Status') return false;
  if (move.flags?.reflectable && target === 'magicbounce') return true;
  if (move.id === 'leechseed' && types.includes('grass')) return true;
  if (['attract', 'captivate', 'taunt'].includes(move.id) && target === 'oblivious') return true;
  // Attract and Captivate only work on the opposite gender.
  if (
    ['attract', 'captivate'].includes(move.id) &&
    !((sourceGender === 'M' && targetGender === 'F') || (sourceGender === 'F' && targetGender === 'M'))
  )
    return true;
  // A Ghost type cannot be trapped.
  if (['block', 'meanlook', 'spiderweb', 'octolock'].includes(move.id) && types.includes('ghost')) return true;
  if (['trick', 'switcheroo'].includes(move.id) && target === 'stickyhold') return true;
  if (move.forceSwitch && (target === 'suctioncups' || target === 'guarddog')) return true;
  // Moves that change or switch off an ability fail against an ability Showdown marks as fixed.
  const sourceFlags = Dex.abilities.get(sourceAbility).flags || {},
    targetFlags = Dex.abilities.get(targetAbility).flags || {};
  if (move.id === 'gastroacid' && targetFlags.cantsuppress) return true;
  if (move.id === 'worryseed' && (targetFlags.cantsuppress || target === 'truant' || target === 'insomnia'))
    return true;
  if (move.id === 'simplebeam' && (targetFlags.cantsuppress || target === 'truant' || target === 'simple')) return true;
  if (
    move.id === 'entrainment' &&
    (targetFlags.cantsuppress || target === 'truant' || (target && target === source) || sourceFlags.noentrain)
  )
    return true;
  if (move.id === 'skillswap' && (sourceFlags.failskillswap || targetFlags.failskillswap)) return true;
  if (move.id === 'roleplay' && (targetFlags.failroleplay || sourceFlags.cantsuppress || (target && target === source)))
    return true;
  if (move.id === 'doodle' && targetFlags.failroleplay) return true;
  // A move that only lowers stats does nothing when every stat it lowers is protected: by the target's ability, by
  // Flower Veil on a Grass type, or by Mist on the target's side (Infiltrator goes through Mist). Parting Shot still
  // switches its user out against Mirror Armor, so that pair is left alone.
  const drops = loweredStats(moveId);
  if (drops.length) {
    const guard = DROP_BLOCKERS[target];
    if (
      guard &&
      !(target === 'mirrorarmor' && move.id === 'partingshot') &&
      (guard === 'all' || drops.every(stat => guard.includes(stat)))
    )
      return true;
    if (target === 'flowerveil' && types.includes('grass')) return true;
    if (mist && source !== 'infiltrator') return true;
  }
  const confuses = move.volatileStatus === 'confusion';
  if (confuses && target === 'owntempo') return true;
  const status = inflictedStatus(moveId);
  if (!status && !confuses) return false;
  // Safeguard and Misty Terrain stop both a status condition and confusion. Infiltrator goes through Safeguard.
  if (safeguard && source !== 'infiltrator') return true;
  if (mistyTerrain && grounded) return true;
  if (!status) return false;
  if (targetStatus) return true;
  if (electricTerrain && grounded && status === 'slp') return true;
  // A type's own immunity: Poison and Steel to poison, Fire to burn, Electric to paralysis, Ice to freeze.
  // Corrosion poisons Poison and Steel types anyway. It does not get past the ability Immunity below.
  const corrodes = source === 'corrosion' && (status === 'psn' || status === 'tox');
  if (!corrodes && types.some(type => uiData.typeImmunities[type]?.[status])) return true;
  if (STATUS_BLOCKERS[target]?.includes(status)) return true;
  // Comatose and Purifying Salt block every status condition, also from the status moves Showdown's own list leaves out (Toxic Thread).
  if (target === 'comatose' || target === 'purifyingsalt') return true;
  if (target === 'flowerveil' && types.includes('grass')) return true;
  return false;
}

// Thousand Arrows hits a Flying type and a Pokémon in the air: the Flying type counts as neutral, on the ground or
// off it, and nothing is immune. Showdown's tooltip calculation returns 0 for those targets.
export function thousandArrowsFactor(targetTypes) {
  return targetTypes.reduce(
    (factor, type) => (type === 'Flying' ? factor : factor * 2 ** Dex.getEffectiveness('Ground', [type])),
    1,
  );
}
// Flying Press is Fighting and Flying at once: the second type's factor against the target.
export const flyingPressFactor = targetTypes => 2 ** Dex.getEffectiveness('Flying', targetTypes);

// True for a move that hits several Pokémon each in its own right, so each of them can resist it or be immune:
// Rock Slide (both of theirs) and Earthquake (everyone next to the user). Used for the doubles side panel.
export const hitsEachTarget = moveId => ['allAdjacentFoes', 'allAdjacent'].includes(Dex.moves.get(moveId).target);

// How a factor reads in a side panel row.
export function factorLabel(factor) {
  return {4: '4x', 2: '2x', 1: '1x', 0.5: '.5x', 0.25: '.25x', 0: '0x'}[factor] || `${Math.round(factor * 100) / 100}x`;
}

// The rows of a side panel, top to bottom. entries: one per move, {id, name, cue, type, category, factor, blocked, uncertain, out}.
// `out` marks a move their Pokémon cannot use now (it is locked into another move by its Choice item). A row is `out`
// when every move of it is, and the panel grays it out.
// Damaging moves come first, one row per multiplier and type, from the highest multiplier down: two Fire moves that
// are both 2x share the row "2x Fire". A row carries one cue: ✅ when we know they have a move of the row, and ❓ only
// when every move of the row is a possible one. A row with both kinds shows the ✅ alone (v1.59.0; Martin,
// 2026-12-07: Cetitan's ".5x Ice" row showed ✅❓, for Ice Shard, which every set has, and Ice Spinner or Icicle
// Crash). The ✅ already says the threat is certain; their Pokémon's page lists the moves. A row is uncertain when
// its moves are. Status moves follow, one row each, with their names and their own cue; `blocked` marks a
// status move the target is immune to or that fails against it.
// named (v1.79.0; Martin, 2026-12-21: "instead of type pngs showing GROUND PSYCHIC etc we print the name of the
// move"): a damaging move that is named gets a row of its own that carries the move's name, and shares it with no
// other move. `named` is true for every move, or a function that says it for one entry: a move that is only
// possible (❓) cannot be named, because nobody knows which of the possible moves they have, so such moves keep
// sharing a row for their multiplier and type. The order is the same: from the highest multiplier down, and rows
// with one multiplier in the order their first move came.
// Known above possible (v1.97.0; Martin, 2026-12-28: "when there are two moves in the same effectiveness category in
// the side panels, that if one of them is definitely known, it always appears above the other"): among the rows of
// one multiplier, a row whose moves are all only possible (❓ alone) stands under every other row. So their "2x"
// move that we know they have (✅) is above the "2x" row of a type they may have (❓). Rows of one kind keep the
// order they came in, and a row with no mark (your own moves, a VGC battle's moves) counts as known and never moves.
// ordered (v1.101.0; Martin, 2026-12-29): the rows stand in the order their moves came in, damaging and status rows
// mixed, with no sort by multiplier. Their panel in a VGC battle asks for it, because its moves arrive in the order
// of move-order.mjs, where Follow Me stands above the damaging moves and Protect is last. A random battle's panels
// and your own panel do not: "still adhere to 4x/2x/1x/.5x/.25x order top to bottom for opponent moves in rand bats
// side panel".
export function panelRows(entries, {named = false, ordered = false} = {}) {
  const isNamed = typeof named === 'function' ? named : () => !!named;
  const damaging = new Map(),
    status = [],
    sequence = [];
  for (const entry of entries) {
    if (entry.category === 'Status') {
      sequence.push(status.length);
      status.push({
        kind: 'status',
        id: entry.id,
        name: entry.name,
        type: entry.type || '',
        cue: entry.cue || '',
        blocked: !!entry.blocked,
        uncertain: !!entry.uncertain,
        out: !!entry.out,
      });
      continue;
    }
    const byName = !!entry.name && isNamed(entry);
    const key = byName ? `move|${entry.id}` : `${entry.factor}|${entry.type}|${entry.uncertain ? '?' : ''}`;
    if (!damaging.has(key)) {
      sequence.push(key);
      damaging.set(key, {
        kind: 'type',
        factor: entry.factor,
        label: factorLabel(entry.factor),
        type: entry.type,
        uncertain: !!entry.uncertain,
        out: true,
        cues: [],
        moves: [],
        ...(byName ? {name: entry.name} : {}),
      });
    }
    const row = damaging.get(key);
    row.moves.push(entry.id);
    if (!entry.out) row.out = false;
    if (entry.cue && !row.cues.includes(entry.cue)) row.cues.push(entry.cue);
  }
  const order = ['✅', '❓'];
  const rows = [...damaging.values()];
  for (const row of rows) if (row.cues.includes('✅')) row.cues = ['✅'];
  if (ordered) return sequence.map(at => (typeof at === 'number' ? status[at] : damaging.get(at)));
  // From the highest multiplier down; inside one multiplier, the rows of only possible moves (❓) come last.
  const onlyPossible = row => (row.cues.includes('❓') ? 1 : 0);
  rows.sort((first, second) => second.factor - first.factor || onlyPossible(first) - onlyPossible(second));
  // Their status moves: the ones we know they have (✅) stand above the ones they may have (❓) (Martin, 2026-12-04).
  // The sort keeps the order inside each mark, and your own status rows carry no mark, so they stay as they came.
  status.sort((first, second) => order.indexOf(first.cue) - order.indexOf(second.cue));
  return [...rows, ...status];
}
