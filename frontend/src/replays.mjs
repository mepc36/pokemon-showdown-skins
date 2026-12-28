// The replays of the last games, kept in local storage under one key, the newest first, at most 7 (v1.92.0; Martin,
// 2026-12-27: "Should we save a certain amount of recent games' replays automatically?"). Seven is one page of the
// Replays view ("we only want 1 page", "lets do 7 or 6"), and the list is for watching a game again soon after it,
// not for keeping ("goal is jhust to rewatch then save it to reading list in chrpome so its no longer the apps
// concern"). The app uploads a replay to Showdown when a battle ends (session.mjs), and the server answers with the
// replay's link. Until v1.92.0 the app forgot that link when the next battle started, so the replay of a series'
// first game could only be opened in the
// 40 seconds before the next game. Each entry holds the link, both players' names, the format's name as the Start
// menu shows it, the names of your own Pokémon in the battle (v1.93.0: your six in a random battle, the four you
// brought in a VGC battle), the game's number in a best-of-three series (0 for a single battle), how the battle went ('won',
// 'lost' or 'tied') and when it ended (Martin, 2026-12-27: "game (1st 2nd 3rd), oiur name vs. their name, and time and
// date").
// A link already in the list is not added twice. When an eighth replay comes in, the oldest one drops off.
const KEY = 'ps-mve-replays';
export const REPLAYS_LIMIT = 7;
const LINK = /^https:\/\/replay\.pokemonshowdown\.com\/[\w-]+$/;
const RESULTS = ['won', 'lost', 'tied'];
const clean = (value, most) =>
  String(value ?? '')
    .replace(/[\r\n]/g, ' ')
    .trim()
    .slice(0, most);

export function readReplays(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(KEY));
  } catch {}
  if (!Array.isArray(saved)) return [];
  const replays = [];
  for (const entry of saved) {
    if (!LINK.test(entry?.url || '') || replays.some(other => other.url === entry.url)) continue;
    replays.push({
      url: entry.url,
      own: clean(entry.own, 18),
      foe: clean(entry.foe, 18),
      game: Number.isInteger(entry.game) && entry.game > 0 && entry.game < 10 ? entry.game : 0,
      pokemon: (Array.isArray(entry.pokemon) ? entry.pokemon : [])
        .filter(name => typeof name === 'string' && name.trim())
        .slice(0, 6)
        .map(name => clean(name, 30)),
      format: clean(entry.format, 40),
      result: RESULTS.includes(entry.result) ? entry.result : '',
      time: Number.isFinite(entry.time) ? entry.time : 0,
    });
  }
  return replays.slice(0, REPLAYS_LIMIT);
}

export function rememberReplay(storage, entry) {
  if (!LINK.test(entry?.url || '')) return;
  const replays = [entry, ...readReplays(storage).filter(other => other.url !== entry.url)];
  storage.setItem(KEY, JSON.stringify(replays));
  // Written through readReplays once more, so what is kept is the cleaned list at its limit.
  storage.setItem(KEY, JSON.stringify(readReplays(storage)));
}

// When a battle ended, as a saved replay's row says it: the day and the time, like "Dec 27, 3:24 PM", with the year
// when it is not this year. `time` and `now` are times in milliseconds.
export function replayTimeLabel(time, now = Date.now()) {
  if (!Number.isFinite(time) || time <= 0) return '';
  const ended = new Date(time),
    sameYear = ended.getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : {year: 'numeric'}),
    hour: 'numeric',
    minute: '2-digit',
  }).format(ended);
}
