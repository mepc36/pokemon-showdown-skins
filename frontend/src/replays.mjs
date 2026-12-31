// The replays of the last games, kept in local storage under one key, the newest first, at most 50 (v1.94.0; Martin,
// 2026-12-27: "would it be possible to save all replays somehow? Or at least like so many recent ones so as to not
// matter? Like 40 or 50? And that way actually keep all replay functionality on-app", then "Yes, raise the limit to
// 50"). In v1.92.0 and v1.93.0 the list held seven, one page of the Replays view. An entry is a link and a few
// words, so fifty take a few kilobytes. The app uploads a replay to Showdown when a battle ends (session.mjs), and
// the server answers with the
// replay's link. Until v1.92.0 the app forgot that link when the next battle started, so the replay of a series'
// first game could only be opened in the
// 40 seconds before the next game. Each entry holds the link, both players' names, the format's name as the Start
// menu shows it, the names of your own Pokémon in the battle (v1.93.0: your six in a random battle, the four you
// brought in a VGC battle), the game's number in a best-of-three series (0 for a single battle), how the battle went ('won',
// 'lost' or 'tied') and when it ended (Martin, 2026-12-27: "game (1st 2nd 3rd), oiur name vs. their name, and time and
// date"), and since v1.103.0 the name of the team you sent for a VGC battle ('' for a random battle, and for a replay
// saved before v1.103.0; Martin, 2026-12-30: "add a column for the name of my team").
// A link already in the list is not added twice. When a 51st replay comes in, the oldest one drops off.
// Favorites (v1.105.0; Martin, 2026-12-30: "replay mgmt -- deletions? favoriting? sorting?. i bring these up so that
// its easy to recall replays. maybe favorites would also avoid beign deleted", and "Ye si like replay mockups"): an
// entry can be marked a favorite. A favorite is never dropped: the limit of 50 counts only the replays that are no
// favorite, and there is no limit on favorites. forgetReplay takes one replay off the list, favorite or not.
const KEY = 'ps-mve-replays';
export const REPLAYS_LIMIT = 50;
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
      team: clean(entry.team, 60),
      result: RESULTS.includes(entry.result) ? entry.result : '',
      time: Number.isFinite(entry.time) ? entry.time : 0,
      favorite: entry.favorite === true,
    });
  }
  // Every favorite stays, and of the others the newest fifty.
  let others = 0;
  return replays.filter(replay => replay.favorite || ++others <= REPLAYS_LIMIT);
}
// Writes a list through readReplays, so what is kept is the cleaned list at its limit.
function writeReplays(storage, replays) {
  storage.setItem(KEY, JSON.stringify(replays));
  storage.setItem(KEY, JSON.stringify(readReplays(storage)));
}

export function rememberReplay(storage, entry) {
  if (!LINK.test(entry?.url || '')) return;
  const kept = readReplays(storage);
  // A link that comes in again keeps its star.
  const favorite = kept.some(other => other.url === entry.url && other.favorite);
  writeReplays(storage, [{...entry, favorite}, ...kept.filter(other => other.url !== entry.url)]);
}
// Marks one replay a favorite, or takes the mark away. The list keeps its order.
export function setReplayFavorite(storage, url, favorite) {
  writeReplays(
    storage,
    readReplays(storage).map(replay => (replay.url === url ? {...replay, favorite: !!favorite} : replay)),
  );
}
// Takes one replay off the list.
export function forgetReplay(storage, url) {
  writeReplays(
    storage,
    readReplays(storage).filter(replay => replay.url !== url),
  );
}

// When a battle ended, as a saved replay's row says it: the day and the time, like "Dec 27, 3:24 PM". `time` is a
// time in milliseconds.
// v1.103.0 (Martin, 2026-12-30: "In Time column get rid of the at, replace with comma. Also why are there ellipsses,
// dont do seconds, just hours:minutes"): the day and the clock are worded apart and joined here with a comma. Worded
// in one go, some browsers write "Dec 27 at 3:24 PM", which was too wide for the time's column and ended in dots.
// No year is written any more: with it ("Dec 31, 2025, 11:59 PM") the words were too wide for the column as well,
// and the list holds only the last 50 games.
export function replayTimeLabel(time) {
  if (!Number.isFinite(time) || time <= 0) return '';
  const ended = new Date(time);
  const day = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric'}).format(ended),
    clock = new Intl.DateTimeFormat('en-US', {hour: 'numeric', minute: '2-digit'}).format(ended);
  // Some browsers put a narrow no-break space before AM and PM; a plain space keeps the words the same everywhere.
  return `${day}, ${clock}`.replace(/[\u202f\u00a0]/g, ' ');
}
