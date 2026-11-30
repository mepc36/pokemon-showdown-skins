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

const id = text => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// An attacker with one of these abilities ignores the target's ability.
const MOLD_BREAKERS = new Set(['moldbreaker', 'teravolt', 'turboblaze']);
// Moves that reach the user, its own side, the opposing side as a whole, or the field: no single target blocks them.
const NO_TARGET = new Set(['adjacentAlly', 'adjacentAllyOrSelf', 'self', 'allySide', 'foeSide', 'all', 'allies', 'allyTeam']);
const PRIORITY_BLOCKERS = new Set(['queenlymajesty', 'dazzling', 'armortail']);
// Which status condition each ability keeps its holder from getting.
const STATUS_BLOCKERS = {immunity: ['psn', 'tox'], pastelveil: ['psn', 'tox'], limber: ['par'], insomnia: ['slp'], vitalspirit: ['slp'],
  sweetveil: ['slp'], waterveil: ['brn'], waterbubble: ['brn'], thermalexchange: ['brn'], magmaarmor: ['frz']};

// True when the attacker's move ignores the target's ability: Mold Breaker, Teravolt and Turboblaze always,
// Mycelium Might for its holder's status moves, and Moongeist Beam, Sunsteel Strike and Photon Geyser by themselves.
export function ignoresTargetAbility(moveId, category, sourceAbility) {
  const ability = id(sourceAbility), move = Dex.moves.get(moveId);
  return MOLD_BREAKERS.has(ability) || ability === 'myceliummight' && category === 'Status' || !!move.ignoreAbility;
}
// Only abilities that Showdown marks breakable are ignored: Comatose and Shields Down keep working against Mold Breaker.
export const breakable = ability => !!Dex.abilities.get(ability).flags?.breakable;

// The status condition a status move tries to give its target: 'psn', 'tox', 'par', 'slp', 'brn' or 'frz'; Yawn counts as sleep.
export function inflictedStatus(moveId) {
  const move = Dex.moves.get(moveId);
  if (move.category !== 'Status') return '';
  return move.status || (move.volatileStatus === 'yawn' ? 'slp' : '');
}

// True when the target blocks the move for a reason Showdown's tooltip calculation leaves out.
// situation: {moveId, category, moveType (the type the attacker uses the move with), sourceAbility, sourceFullHp,
// sourceGrounded, targetAbility (already blank when the attacker ignores it), targetTypes, targetStatus, grounded (the
// target), electricTerrain, mistyTerrain, psychicTerrain, grassyTerrain, safeguard}.
export function extraBlock({moveId, category, moveType = '', sourceAbility = '', sourceFullHp = false, sourceGrounded = true, targetAbility = '', targetTypes = [], targetStatus = '',
  grounded = true, electricTerrain = false, mistyTerrain = false, psychicTerrain = false, grassyTerrain = false, safeguard = false}) {
  const move = Dex.moves.get(moveId);
  if (!move.exists || NO_TARGET.has(move.target)) return false;
  const source = id(sourceAbility), target = id(targetAbility);
  const types = targetTypes.map(type => id(type));
  if (move.flags?.wind && target === 'windrider') return true;
  // Priority the move gets from its user: Prankster for status moves, Triage for healing moves (Draining Kiss),
  // Gale Wings for Flying moves at full HP, and Grassy Glide on Grassy Terrain. Queenly Majesty, Dazzling and Armor
  // Tail block a priority move, and so does Psychic Terrain for a target on the ground.
  const priority = move.priority + (category === 'Status' && source === 'prankster' ? 1 : 0) + (source === 'triage' && move.flags?.heal ? 3 : 0)
    + (source === 'galewings' && moveType === 'Flying' && sourceFullHp ? 1 : 0) + (move.id === 'grassyglide' && grassyTerrain && sourceGrounded ? 1 : 0);
  if (priority > 0 && (PRIORITY_BLOCKERS.has(target) || psychicTerrain && grounded)) return true;
  if (category !== 'Status') return false;
  if (move.flags?.reflectable && target === 'magicbounce') return true;
  if (move.id === 'leechseed' && types.includes('grass')) return true;
  if (['attract', 'captivate', 'taunt'].includes(move.id) && target === 'oblivious') return true;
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
  return targetTypes.reduce((factor, type) => type === 'Flying' ? factor : factor * 2 ** Dex.getEffectiveness('Ground', [type]), 1);
}
// Flying Press is Fighting and Flying at once: the second type's factor against the target.
export const flyingPressFactor = targetTypes => 2 ** Dex.getEffectiveness('Flying', targetTypes);

// How a factor reads in a side panel row.
export function factorLabel(factor) {
  return {4: '4x', 2: '2x', 1: '1x', 0.5: '.5x', 0.25: '.25x', 0: '0x'}[factor] || `${Math.round(factor * 100) / 100}x`;
}

// The rows of a side panel, top to bottom. entries: one per move, {id, name, cue, type, category, factor, blocked, uncertain}.
// Damaging moves come first, one row per multiplier and type, from the highest multiplier down: two Fire moves that
// are both 2x share the row "2x Fire". A row's cues are the cues of its moves, each once, 👀 before 🔮. A row is
// uncertain when any of its moves is. Status moves follow, one row each, with their names; `blocked` marks a status
// move the target is immune to.
export function panelRows(entries) {
  const damaging = new Map(), status = [];
  for (const entry of entries) {
    if (entry.category === 'Status') { status.push({kind: 'status', id: entry.id, name: entry.name, cue: entry.cue || '', blocked: !!entry.blocked, uncertain: !!entry.uncertain}); continue; }
    const key = `${entry.factor}|${entry.type}|${entry.uncertain ? '?' : ''}`;
    if (!damaging.has(key)) damaging.set(key, {kind: 'type', factor: entry.factor, label: factorLabel(entry.factor), type: entry.type, uncertain: !!entry.uncertain, cues: [], moves: []});
    const row = damaging.get(key);
    row.moves.push(entry.id);
    if (entry.cue && !row.cues.includes(entry.cue)) row.cues.push(entry.cue);
  }
  const order = ['👀', '🔮'];
  const rows = [...damaging.values()].sort((first, second) => second.factor - first.factor);
  for (const row of rows) row.cues.sort((first, second) => order.indexOf(first) - order.indexOf(second));
  return [...rows, ...status];
}
