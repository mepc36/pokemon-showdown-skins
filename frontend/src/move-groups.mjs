import {Dex} from '@pkmn/dex';

// The groups a side panel lists, top to bottom. A group with no moves is not drawn.
export const GROUP_ORDER = ['4x', '2x', '1x', '.5x', '.25x', 'Immune', 'Status'];
const LABELS = {'2': '4x', '1': '2x', '0': '1x', '-1': '.5x', '-2': '.25x'};
// Moves whose damage does not depend on type effectiveness. Immunity still applies to them.
const FIXED_DAMAGE = new Set(['superfang', 'naturesmadness', 'ruination', 'counter', 'mirrorcoat', 'metalburst', 'comeuppance', 'endeavor', 'finalgambit']);

// Which group a move belongs to against a defender with these types. This reads the type chart only:
// abilities such as Levitate, moves with their own chart such as Freeze-Dry, and status immunities are not applied.
export function moveGroup(moveId, defenderTypes) {
  const move = Dex.moves.get(moveId);
  if (!move.exists) return '';
  if (move.category === 'Status') return 'Status';
  if (!Dex.getImmunity(move.type, defenderTypes)) return 'Immune';
  if (move.damage || move.ohko || FIXED_DAMAGE.has(move.id)) return '1x';
  return LABELS[String(Dex.getEffectiveness(move.type, defenderTypes))] || '1x';
}

// The moves sorted into their groups, in GROUP_ORDER, without the empty groups. Moves keep their order inside a group.
export function groupMoves(moves, defenderTypes) {
  if (!defenderTypes?.length) return [];
  const groups = new Map();
  for (const move of moves) {
    const label = moveGroup(move.id, defenderTypes);
    if (!label) continue;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(move);
  }
  return GROUP_ORDER.filter(label => groups.has(label)).map(label => ({label, moves: groups.get(label)}));
}

// The whole type chart: every attacking type against every defending type, as the damage factor 0, 0.5, 1 or 2.
// The types run in the games' usual order.
const CHART_TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
export function typeChart() {
  const types = CHART_TYPES;
  return {types, rows: types.map(attacker => ({attacker, factors: types.map(defender =>
    !Dex.getImmunity(attacker, [defender]) ? 0 : 2 ** Dex.getEffectiveness(attacker, [defender]))}))};
}
