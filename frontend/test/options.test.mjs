import test from 'node:test';
import assert from 'node:assert/strict';
import {readOptions, writeOption, DEFAULT_OPTIONS} from '../src/options.mjs';

function storage() {
  const values = new Map();
  return {values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
}

test('chat from the other player shows by default', () => {
  assert.equal(DEFAULT_OPTIONS.hideFoeChat, false);
  assert.deepEqual(readOptions(storage()), {hideFoeChat: false, damageCalc: true});
});
// v1.94.0 (Martin, 2026-12-27: "add option to enable dmg calc. LEave it enabled by default").
test('the damage calc is switched on by default, and switching it off is kept', () => {
  assert.equal(DEFAULT_OPTIONS.damageCalc, true);
  const store = storage();
  assert.equal(writeOption(store, 'damageCalc', false).damageCalc, false);
  assert.deepEqual(readOptions(store), {hideFoeChat: false, damageCalc: false});
  // Options saved before v1.94.0 have no word about it, and read as switched on.
  store.setItem('ps-mve-options', JSON.stringify({hideFoeChat: true}));
  assert.deepEqual(readOptions(store), {hideFoeChat: true, damageCalc: true});
});
test('a changed option is read back from storage, as a new tab would read it', () => {
  const store = storage();
  assert.deepEqual(writeOption(store, 'hideFoeChat', true), {hideFoeChat: true, damageCalc: true});
  assert.deepEqual(readOptions(store), {hideFoeChat: true, damageCalc: true});
  assert.deepEqual(JSON.parse(store.values.get('ps-mve-options')), {hideFoeChat: true, damageCalc: true});
  writeOption(store, 'hideFoeChat', false);
  assert.deepEqual(readOptions(store), {hideFoeChat: false, damageCalc: true});
});
test('an unreadable or wrong value falls back to the default', () => {
  const store = storage();
  store.setItem('ps-mve-options', '{not json');
  assert.deepEqual(readOptions(store), {hideFoeChat: false, damageCalc: true});
  store.setItem('ps-mve-options', JSON.stringify({hideFoeChat: 'yes', other: 1}));
  assert.deepEqual(readOptions(store), {hideFoeChat: false, damageCalc: true});
  store.setItem('ps-mve-options', 'null');
  assert.deepEqual(readOptions(store), {hideFoeChat: false, damageCalc: true});
});
test('only known options with the right kind of value can be written', () => {
  const store = storage();
  assert.throws(() => writeOption(store, 'nope', true));
  assert.throws(() => writeOption(store, 'hideFoeChat', 'true'));
  assert.equal(store.values.has('ps-mve-options'), false);
});
