import test from 'node:test';
import assert from 'node:assert/strict';
import {readRecentUsers, useRecentUser, cleanUserName, RECENT_USERS_LIMIT} from '../src/recent-users.mjs';

function storage() {
  const values = new Map();
  return {values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
}

test('an empty or unreadable list reads as no names', () => {
  const store = storage();
  assert.deepEqual(readRecentUsers(store), []);
  store.setItem('ps-mve-recent-users', '{not json');
  assert.deepEqual(readRecentUsers(store), []);
  store.setItem('ps-mve-recent-users', JSON.stringify({names: ['A']}));
  assert.deepEqual(readRecentUsers(store), []);
});
test('the most recently used name is first and the least recently used name is last', () => {
  const store = storage();
  for (const name of ['Ash', 'Brock', 'Misty']) useRecentUser(store, name);
  assert.deepEqual(readRecentUsers(store), ['Misty', 'Brock', 'Ash']);
});
test('using a name that is already listed moves it to the top instead of adding it twice', () => {
  const store = storage();
  for (const name of ['Ash', 'Brock', 'Misty']) useRecentUser(store, name);
  useRecentUser(store, 'ASH!');
  assert.deepEqual(
    readRecentUsers(store),
    ['ASH!', 'Misty', 'Brock'],
    'names match the way Showdown matches them, and the newest spelling is kept',
  );
});
test('the list holds 10 names, and an 11th replaces the least recently used one', () => {
  const store = storage();
  for (let number = 1; number <= RECENT_USERS_LIMIT; number++) useRecentUser(store, `User ${number}`);
  assert.equal(readRecentUsers(store).length, 10);
  assert.equal(readRecentUsers(store).at(-1), 'User 1');
  useRecentUser(store, 'Newcomer');
  const names = readRecentUsers(store);
  assert.equal(names.length, 10);
  assert.equal(names[0], 'Newcomer');
  assert.equal(names.at(-1), 'User 2');
  assert.equal(names.includes('User 1'), false);
});
test('a name is stored as plain text that is safe to send in a command', () => {
  assert.equal(cleanUserName('  Some|One,\nElse  '), 'SomeOneElse');
  assert.equal(cleanUserName('abcdefghijklmnopqrstuvwxyz').length, 18);
  const store = storage();
  useRecentUser(store, ' | , ');
  useRecentUser(store, '!!!');
  assert.deepEqual(readRecentUsers(store), [], 'a name with no letters or digits is never stored');
  store.setItem('ps-mve-recent-users', JSON.stringify(['Ash', 7, 'ash', 'Bro|ck']));
  assert.deepEqual(readRecentUsers(store), ['Ash', 'Brock']);
});
