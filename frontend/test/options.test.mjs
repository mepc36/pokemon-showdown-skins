import test from 'node:test';
import assert from 'node:assert/strict';
import {readOptions, writeOption, DEFAULT_OPTIONS} from '../src/options.mjs';

function storage() {
  const values = new Map();
  return {values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
}

test('chat from the other player shows by default', () => {
  assert.equal(DEFAULT_OPTIONS.hideFoeChat, false);
  assert.deepEqual(readOptions(storage()), {hideFoeChat: false});
});
test('a changed option is read back from storage, as a new tab would read it', () => {
  const store = storage();
  assert.deepEqual(writeOption(store, 'hideFoeChat', true), {hideFoeChat: true});
  assert.deepEqual(readOptions(store), {hideFoeChat: true});
  assert.deepEqual(JSON.parse(store.values.get('ps-mve-options')), {hideFoeChat: true});
  writeOption(store, 'hideFoeChat', false);
  assert.deepEqual(readOptions(store), {hideFoeChat: false});
});
test('an unreadable or wrong value falls back to the default', () => {
  const store = storage();
  store.setItem('ps-mve-options', '{not json');
  assert.deepEqual(readOptions(store), {hideFoeChat: false});
  store.setItem('ps-mve-options', JSON.stringify({hideFoeChat: 'yes', other: 1}));
  assert.deepEqual(readOptions(store), {hideFoeChat: false});
  store.setItem('ps-mve-options', 'null');
  assert.deepEqual(readOptions(store), {hideFoeChat: false});
});
test('only known options with the right kind of value can be written', () => {
  const store = storage();
  assert.throws(() => writeOption(store, 'nope', true));
  assert.throws(() => writeOption(store, 'hideFoeChat', 'true'));
  assert.equal(store.values.has('ps-mve-options'), false);
});
