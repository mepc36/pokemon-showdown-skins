import test from 'node:test';
import assert from 'node:assert/strict';
import {moveGroup, groupMoves, GROUP_ORDER, typeChart} from '../src/move-groups.mjs';

const names = (moves, types) => groupMoves(moves.map(id => ({id})), types).map(group => `${group.label}: ${group.moves.map(move => move.id).join(', ')}`);

test('a move lands in the group for its effectiveness against the defender', () => {
  assert.equal(moveGroup('icebeam', ['Dragon', 'Flying']), '4x');
  assert.equal(moveGroup('icebeam', ['Dragon']), '2x');
  assert.equal(moveGroup('icebeam', ['Normal']), '1x');
  assert.equal(moveGroup('icebeam', ['Water']), '.5x');
  assert.equal(moveGroup('icebeam', ['Water', 'Ice']), '.25x');
  assert.equal(moveGroup('earthquake', ['Flying', 'Steel']), 'Immune');
  assert.equal(moveGroup('nastyplot', ['Dark']), 'Status');
  assert.equal(moveGroup('notamove', ['Dark']), '');
});

test('fixed damage moves ignore the type chart but not immunity', () => {
  assert.equal(moveGroup('seismictoss', ['Psychic']), '1x');
  assert.equal(moveGroup('seismictoss', ['Ghost']), 'Immune');
  assert.equal(moveGroup('superfang', ['Rock']), '1x');
  assert.equal(moveGroup('sheercold', ['Dragon']), '1x');
});

test('groups run from 4x down to Status and empty groups are left out', () => {
  assert.deepEqual(GROUP_ORDER, ['4x', '2x', '1x', '.5x', '.25x', 'Immune', 'Status']);
  // A 4x move and a 1x move with no 2x move: the 4x group sits directly above the 1x group.
  assert.deepEqual(names(['shadowball', 'icebeam'], ['Dragon', 'Flying']), ['4x: icebeam', '1x: shadowball']);
  assert.deepEqual(names(['nastyplot', 'shadowball', 'dazzlinggleam', 'psyshock'], ['Ground', 'Flying']), ['1x: shadowball, dazzlinggleam, psyshock', 'Status: nastyplot']);
  assert.deepEqual(names(['earthquake', 'stealthrock', 'closecombat', 'knockoff'], ['Ghost', 'Flying']), ['2x: knockoff', 'Immune: earthquake, closecombat', 'Status: stealthrock']);
  // No defender on the field: nothing to compare against.
  assert.deepEqual(names(['shadowball'], []), []);
});

test('the type chart holds every attacking type against every defending type', () => {
  const {types, rows} = typeChart();
  assert.equal(types.length, 18); assert.equal(rows.length, 18);
  assert.deepEqual(types.slice(0, 5), ['Normal', 'Fire', 'Water', 'Electric', 'Grass']);
  const factor = (attacker, defender) => rows.find(row => row.attacker === attacker).factors[types.indexOf(defender)];
  assert.equal(factor('Fire', 'Grass'), 2);
  assert.equal(factor('Fire', 'Water'), 0.5);
  assert.equal(factor('Fire', 'Normal'), 1);
  assert.equal(factor('Normal', 'Ghost'), 0);
  assert.equal(factor('Ground', 'Flying'), 0);
  assert.equal(factor('Dragon', 'Fairy'), 0);
  assert.equal(factor('Fairy', 'Dragon'), 2);
  // The same counts as the games' chart: 51 super effective, 61 not very effective and 8 immune pairs.
  const count = value => rows.reduce((sum, row) => sum + row.factors.filter(cell => cell === value).length, 0);
  assert.deepEqual([count(2), count(0.5), count(0)], [51, 61, 8]);
});
