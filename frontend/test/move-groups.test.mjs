import test from 'node:test';
import assert from 'node:assert/strict';
import {moveGroup, typeChart} from '../src/move-groups.mjs';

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

test('the type chart holds every attacking type against every defending type', () => {
  const {types, rows} = typeChart();
  assert.equal(types.length, 18);
  assert.equal(rows.length, 18);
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
