import {Dex} from '@pkmn/dex';

const LABELS = {'2': '4x', '1': '2x', '0': '1x', '-1': '.5x', '-2': '.25x'};
// Moves whose damage does not depend on type effectiveness. Immunity still applies to them.
const FIXED_DAMAGE = new Set([
  'superfang',
  'naturesmadness',
  'ruination',
  'counter',
  'mirrorcoat',
  'metalburst',
  'comeuppance',
  'endeavor',
  'finalgambit',
]);

// Which group a move belongs to against a defender with these types: '4x', '2x', '1x', '.5x', '.25x', 'Immune' or 'Status'.
// This reads the type chart only. The side panels use it when the full calculation (panelEntries in renderer.js, with
// abilities, status immunities and the field) has no Pokémon to read.
export function moveGroup(moveId, defenderTypes) {
  const move = Dex.moves.get(moveId);
  if (!move.exists) return '';
  if (move.category === 'Status') return 'Status';
  if (!Dex.getImmunity(move.type, defenderTypes)) return 'Immune';
  if (move.damage || move.ohko || FIXED_DAMAGE.has(move.id)) return '1x';
  return LABELS[String(Dex.getEffectiveness(move.type, defenderTypes))] || '1x';
}

// The whole type chart: every attacking type against every defending type, as the damage factor 0, 0.5, 1 or 2.
// The types run in the games' usual order.
const CHART_TYPES = [
  'Normal',
  'Fire',
  'Water',
  'Electric',
  'Grass',
  'Ice',
  'Fighting',
  'Poison',
  'Ground',
  'Flying',
  'Psychic',
  'Bug',
  'Rock',
  'Ghost',
  'Dragon',
  'Dark',
  'Steel',
  'Fairy',
];
export function typeChart() {
  const types = CHART_TYPES;
  return {
    types,
    rows: types.map(attacker => ({
      attacker,
      factors: types.map(defender =>
        !Dex.getImmunity(attacker, [defender]) ? 0 : 2 ** Dex.getEffectiveness(attacker, [defender]),
      ),
    })),
  };
}
