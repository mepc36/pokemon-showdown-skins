import test from 'node:test';
import assert from 'node:assert/strict';
import {readOptions, writeOption, DEFAULT_OPTIONS, challengeTimerSeconds} from '../src/options.mjs';

function storage() {
  const values = new Map();
  return {values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
}

test('chat from the other player shows by default', () => {
  assert.equal(DEFAULT_OPTIONS.hideFoeChat, false);
  assert.deepEqual(readOptions(storage()), {
    hideFoeChat: false,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
});
// v1.94.0 (Martin, 2026-12-27: "add option to enable dmg calc. LEave it enabled by default").
test('the damage calc is switched on by default, and switching it off is kept', () => {
  assert.equal(DEFAULT_OPTIONS.damageCalc, true);
  const store = storage();
  assert.equal(writeOption(store, 'damageCalc', false).damageCalc, false);
  assert.deepEqual(readOptions(store), {
    hideFoeChat: false,
    damageCalc: false,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
  // Options saved before v1.94.0 have no word about it, and read as switched on.
  store.setItem('ps-mve-options', JSON.stringify({hideFoeChat: true}));
  assert.deepEqual(readOptions(store), {
    hideFoeChat: true,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
});
// v1.100.0 (Martin, 2026-12-29: "add option to turn off music").
test('the battle music is switched on by default, and switching it off is kept', () => {
  assert.equal(DEFAULT_OPTIONS.music, true);
  const store = storage();
  assert.equal(writeOption(store, 'music', false).music, false);
  assert.deepEqual(readOptions(store), {
    hideFoeChat: false,
    damageCalc: true,
    music: false,
    blockBots: true,
    challengeTimer: 150,
  });
  // Options saved before v1.100.0 have no word about it, and read as switched on.
  store.setItem('ps-mve-options', JSON.stringify({damageCalc: false}));
  assert.deepEqual(readOptions(store), {
    hideFoeChat: false,
    damageCalc: false,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
  assert.throws(() => writeOption(store, 'music', 'off'));
});
// v1.102.0 (Martin, 2026-12-29: "move the bots option to the options section of the select menu", "Block them by
// default").
test('bots on the ladder are blocked by default, and allowing them is kept', () => {
  assert.equal(DEFAULT_OPTIONS.blockBots, true);
  const store = storage();
  assert.equal(writeOption(store, 'blockBots', false).blockBots, false);
  assert.equal(readOptions(store).blockBots, false);
  // Options saved before v1.102.0 have no word about it, and read as blocked.
  store.setItem('ps-mve-options', JSON.stringify({music: false}));
  assert.equal(readOptions(store).blockBots, true);
  assert.throws(() => writeOption(store, 'blockBots', 'yes'));
});
test('a changed option is read back from storage, as a new tab would read it', () => {
  const store = storage();
  assert.deepEqual(writeOption(store, 'hideFoeChat', true), {
    hideFoeChat: true,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
  assert.deepEqual(readOptions(store), {
    hideFoeChat: true,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
  assert.deepEqual(JSON.parse(store.values.get('ps-mve-options')), {
    hideFoeChat: true,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
  writeOption(store, 'hideFoeChat', false);
  assert.deepEqual(readOptions(store), {
    hideFoeChat: false,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
});
test('an unreadable or wrong value falls back to the default', () => {
  const store = storage();
  store.setItem('ps-mve-options', '{not json');
  assert.deepEqual(readOptions(store), {
    hideFoeChat: false,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
  store.setItem('ps-mve-options', JSON.stringify({hideFoeChat: 'yes', other: 1}));
  assert.deepEqual(readOptions(store), {
    hideFoeChat: false,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
  store.setItem('ps-mve-options', 'null');
  assert.deepEqual(readOptions(store), {
    hideFoeChat: false,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 150,
  });
});
test('only known options with the right kind of value can be written', () => {
  const store = storage();
  assert.throws(() => writeOption(store, 'nope', true));
  assert.throws(() => writeOption(store, 'hideFoeChat', 'true'));
  assert.equal(store.values.has('ps-mve-options'), false);
});

// v1.96.0 (Martin, 2026-12-28: "lets mk it 150 seconds default ... Do validation like no negative numbers, and
// niothing above 300 seconds, and no letters, etc.").
test('the challenge timer is 150 seconds by default and takes whole seconds from 10 to 300 only', () => {
  assert.equal(DEFAULT_OPTIONS.challengeTimer, 150);
  for (const [typed, seconds] of [
    ['150', 150],
    ['10', 10],
    ['300', 300],
    [' 45 ', 45],
    [90, 90],
  ])
    assert.equal(challengeTimerSeconds(typed), seconds, String(typed));
  for (const typed of [
    '',
    ' ',
    '9',
    '0',
    '301',
    '1000',
    '-150',
    '+150',
    '15.5',
    '1e2',
    '150s',
    'abc',
    '１５０',
    null,
    undefined,
    NaN,
  ])
    assert.equal(challengeTimerSeconds(typed), null, String(typed));
});
test('a typed challenge timer is kept, and a saved one that is not a whole number from 10 to 300 reads as 150', () => {
  const store = storage();
  assert.equal(writeOption(store, 'challengeTimer', 90).challengeTimer, 90);
  assert.deepEqual(readOptions(store), {
    hideFoeChat: false,
    damageCalc: true,
    music: true,
    blockBots: true,
    challengeTimer: 90,
  });
  assert.throws(() => writeOption(store, 'challengeTimer', 301));
  assert.throws(() => writeOption(store, 'challengeTimer', '90'));
  assert.throws(() => writeOption(store, 'challengeTimer', 15.5));
  assert.equal(readOptions(store).challengeTimer, 90);
  for (const saved of [5, 301, 15.5, '90', null, -150]) {
    store.setItem('ps-mve-options', JSON.stringify({challengeTimer: saved}));
    assert.equal(readOptions(store).challengeTimer, 150, String(saved));
  }
});
