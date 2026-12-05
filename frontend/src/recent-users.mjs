// The users last challenged or accepted, kept in local storage under one key: most recently used first, at most 10.
// A name already in the list moves to the top instead of being added twice; names are compared the way Showdown
// compares them (letters and digits only, any case). When an 11th name comes in, the least recently used one drops off.
import {toID} from './protocol.mjs';

const KEY = 'ps-mve-recent-users';
export const RECENT_USERS_LIMIT = 10;
// A user name as it may be sent in a command: one line, without the characters Showdown's commands split on.
export const cleanUserName = value =>
  String(value ?? '')
    .replace(/[|,\r\n]/g, '')
    .trim()
    .slice(0, 18);

export function readRecentUsers(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(KEY));
  } catch {}
  if (!Array.isArray(saved)) return [];
  const names = [];
  for (const value of saved) {
    const name = typeof value === 'string' ? cleanUserName(value) : '';
    if (toID(name) && !names.some(other => toID(other) === toID(name))) names.push(name);
  }
  return names.slice(0, RECENT_USERS_LIMIT);
}

export function useRecentUser(storage, value) {
  const name = cleanUserName(value);
  if (!toID(name)) return;
  const names = [name, ...readRecentUsers(storage).filter(other => toID(other) !== toID(name))].slice(
    0,
    RECENT_USERS_LIMIT,
  );
  storage.setItem(KEY, JSON.stringify(names));
}
