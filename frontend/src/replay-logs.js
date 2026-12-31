// The battles the app can play again (v1.104.0; Martin, 2026-12-30: "I want to be able to rewatch old replays within
// our UI", then "build it" to the app saving each battle's log in the browser when the battle ends). The list of
// saved replays (replays.mjs) holds a link and a few words for each of the last 50 games. This file keeps, for a
// replay's link, everything the server sent during that battle: {url, room, user, messages, natures}, as the session
// hands it over when the link arrives (`onReplay` in session.mjs). saved-battle.js plays one again.
// A battle's messages hold a request for every turn, so one battle is 50 to 200 kB and fifty are more than local
// storage holds. They are kept in the browser's IndexedDB, in one store, by the replay's link.
// Reading IndexedDB takes a moment, and a press of A must know at once whether the app can play a replay (a new tab
// may only be opened in the press itself). So the links that have a battle kept are also held in memory: `known`,
// filled when the app starts and added to with every battle kept.
// A browser that has no IndexedDB, or refuses it, keeps nothing: every replay then opens on Showdown's site, as all
// did before.
const DATABASE = 'ps-mve-replay-logs',
  STORE = 'battles';
const known = new Set();

const open = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, {keyPath: 'url'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('The database is blocked.'));
  });
// Runs `work` on the store and resolves with what it asked for once the transaction is done.
async function inStore(mode, work) {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const asked = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(asked?.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

// Whether the battle of this replay's link is kept, so the app can play it.
export const hasReplayLog = url => known.has(url);

// Call once when the app starts: reads which links have a battle kept.
export async function loadReplayLogs() {
  try {
    for (const url of await inStore('readonly', store => store.getAllKeys())) known.add(url);
  } catch {}
}

// Keeps one battle, then drops every kept battle whose link is not among `keep` (the links of the saved replays), so
// the store never holds more battles than the list holds replays.
export async function saveReplayLog(battle, keep) {
  try {
    await inStore('readwrite', store => store.put(battle));
    known.add(battle.url);
    const wanted = new Set(keep);
    const gone = [...known].filter(url => !wanted.has(url));
    if (gone.length)
      await inStore('readwrite', store => {
        for (const url of gone) store.delete(url);
      });
    for (const url of gone) known.delete(url);
  } catch {}
}

// The kept battle of a link, or null.
export async function readReplayLog(url) {
  try {
    return (await inStore('readonly', store => store.get(url))) || null;
  } catch {
    return null;
  }
}

// One replay was deleted from the list (v1.105.0): its kept battle goes with it.
export async function dropReplayLog(url) {
  known.delete(url);
  try {
    await inStore('readwrite', store => store.delete(url));
  } catch {}
}
