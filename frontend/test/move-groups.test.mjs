import test from 'node:test';
import assert from 'node:assert/strict';
import {moveGroup, groupMoves, GROUP_ORDER} from '../src/move-groups.mjs';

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
