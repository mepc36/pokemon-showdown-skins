// The VGC sets data: for each Pokémon, the sets Smogon lists for a Pokémon Champions VGC regulation, each with its
// nature and its stat points (v1.82.0; Martin, 2026-12-22: "We cant pull common sets like this calc does?", "I really
// think we can use smogon or showdown's sets"). The damage calc view has one button for each set of their Pokémon
// (views/calc.js): a sheet never tells the stat points, so the sets say which spreads are common.
//
// Where it comes from: the Champions sets file of Showdown's own damage calculator, src/js/data/sets/champions.js in
// github.com/smogon/damage-calc. The sets named after a regulation there are Smogon's written sets. Smogon asks an app
// for permission before it uses them, and Martin has it ("I already got permission", 2026-12-22).
// The file holds a set under a name like "VGC 2026 Reg M-C Pivot Support". Only the VGC sets are kept, each as
//   {label: 'Pivot Support', year: 2026, letters: 'mc', nature, points: {hp, atk, def, spa, spd, spe}, item, ability, moves}
//
// It keeps itself up to date the way the random battle sets do (sets-update.mjs): the copy shipped with the app
// (public/data/champions-vgc-sets.json) is used first; once a day at most the app asks GitHub whether the file has
// changed, and downloads and saves a newer one in the browser. So the sets of a new regulation arrive by themselves
// once Smogon has written them. Until then the newest older regulation's sets are used (setsFor).
// Nothing here can stop the app: every failure is returned as {status: 'failed'}.
export const VGC_SETS_SOURCE = 'https://github.com/smogon/damage-calc';
export const VGC_SETS_PATH = 'src/js/data/sets/champions.js';
export const SAVED_VGC_SETS_KEY = 'ps-mve-vgc-sets',
  VGC_SETS_CHECK_KEY = 'ps-mve-vgc-sets-check';
const DAY = 24 * 60 * 60 * 1000;
const API = 'https://api.github.com/repos/smogon/damage-calc',
  RAW = 'https://raw.githubusercontent.com/smogon/damage-calc';
const revision = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const date = snapshot => Date.parse(snapshot?.source?.updatedAt);
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
export const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
// The file's own names for the six stats.
const FILE_STATS = {hp: 'hp', at: 'atk', df: 'def', sa: 'spa', sd: 'spd', sp: 'spe'};
// A Pokémon has 66 stat points, 32 at most in one stat.
export const MOST_POINTS = 32,
  ALL_POINTS = 66;
const SET_NAME = /^VGC (\d{4}) Reg ([A-Z](?:-[A-Z])*) (.+)$/;

// The text of champions.js becomes {Species: [set, ...]}. The file is one assignment of an object written as JSON.
// Anything that is not a VGC set of the shape above is left out, and a file with no such set at all is an error.
export function parseSetsFile(text) {
  const start = String(text).indexOf('{'),
    end = String(text).lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Sets file is not an object');
  const file = JSON.parse(String(text).slice(start, end + 1));
  if (!object(file)) throw new Error('Sets file is not an object');
  const pokemon = {};
  for (const [species, sets] of Object.entries(file)) {
    if (!object(sets)) continue;
    const kept = [];
    for (const [name, set] of Object.entries(sets)) {
      const named = name.match(SET_NAME);
      if (!named || !object(set) || typeof set.nature !== 'string' || !set.nature) continue;
      const points = Object.fromEntries(STATS.map(stat => [stat, 0]));
      let whole = object(set.sps);
      for (const [stat, value] of Object.entries(set.sps || {})) {
        if (!FILE_STATS[stat] || !Number.isInteger(value) || value < 0 || value > MOST_POINTS) whole = false;
        else points[FILE_STATS[stat]] = value;
      }
      if (!whole || STATS.reduce((sum, stat) => sum + points[stat], 0) > ALL_POINTS) continue;
      kept.push({
        label: named[3],
        year: Number(named[1]),
        letters: named[2].replace(/-/g, '').toLowerCase(),
        nature: set.nature,
        points,
        item: typeof set.item === 'string' ? set.item : '',
        ability: typeof set.ability === 'string' ? set.ability : '',
        moves: Array.isArray(set.moves) ? set.moves.filter(move => typeof move === 'string') : [],
      });
    }
    if (kept.length) pokemon[species] = kept;
  }
  if (!Object.keys(pokemon).length) throw new Error('Sets file has no VGC set');
  return pokemon;
}

// Fail closed on anything that is not a snapshot this file wrote.
export function validateVgcSets(snapshot) {
  if (
    snapshot?.schemaVersion !== 1 ||
    snapshot.kind !== 'vgc-sets' ||
    !revision(snapshot.source?.commit) ||
    !Number.isFinite(date(snapshot)) ||
    !Number.isFinite(Date.parse(snapshot.source?.retrievedAt)) ||
    !/^[a-f0-9]{64}$/.test(snapshot.source?.sha256 || '') ||
    !object(snapshot.pokemon) ||
    !Object.keys(snapshot.pokemon).length
  )
    throw new Error('Invalid VGC sets snapshot');
  for (const sets of Object.values(snapshot.pokemon)) {
    if (
      !Array.isArray(sets) ||
      !sets.length ||
      sets.some(
        set =>
          !object(set) ||
          typeof set.label !== 'string' ||
          !set.label ||
          !Number.isInteger(set.year) ||
          typeof set.letters !== 'string' ||
          typeof set.nature !== 'string' ||
          !object(set.points) ||
          STATS.some(stat => !Number.isInteger(set.points[stat]) || set.points[stat] < 0),
      )
    )
      throw new Error('Invalid VGC set');
  }
  return snapshot;
}

// A snapshot from the file's text and where it was read.
export function vgcSnapshot({text, commit, updatedAt, retrievedAt, sha256}) {
  return validateVgcSets({
    schemaVersion: 1,
    kind: 'vgc-sets',
    source: {url: VGC_SETS_SOURCE, path: VGC_SETS_PATH, commit, updatedAt, retrievedAt, sha256},
    pokemon: parseSetsFile(text),
  });
}

// The sets of one Pokémon for a regulation, in the file's order.
//   names        the names the Pokémon can be listed under, the first that has sets wins: its own form's name, then
//                its species' ("Charizard-Mega-Y", then "Charizard")
//   regulation   {year, letters} of the battle's format (vgcRegulation in formats.mjs), or null
// The battle's own regulation is used when the Pokémon has sets for it. Otherwise the newest regulation before it
// (Martin, 2026-12-22: yes to "Should Reg M-C sets serve Reg M-D until Smogon adds M-D?"), and with none before it,
// the oldest one after it. [] for a Pokémon the data does not list.
export function setsFor(snapshot, names, regulation) {
  const sets = names.map(name => snapshot?.pokemon?.[name]).find(found => found?.length) || [];
  if (!sets.length) return [];
  const key = found => `${String(found.year).padStart(4, '0')} ${found.letters}`;
  const listed = [...new Set(sets.map(key))].sort();
  const wanted = regulation ? key(regulation) : '';
  const picked =
    (wanted && listed.includes(wanted) && wanted) ||
    (wanted && listed.filter(entry => entry < wanted).at(-1)) ||
    (wanted && listed.find(entry => entry > wanted)) ||
    listed.at(-1);
  return sets.filter(found => key(found) === picked);
}

// The copy the browser saved, when it is whole and newer than the copy shipped with the app. Anything else is thrown
// away, as readSavedSets does for the random battle sets.
export function readSavedVgcSets(storage, shipped) {
  try {
    const saved = validateVgcSets(JSON.parse(storage.getItem(SAVED_VGC_SETS_KEY) || 'null'));
    if (!(date(saved) > date(shipped))) throw new Error('Saved VGC sets are not newer');
    return saved;
  } catch {
    try {
      storage.removeItem(SAVED_VGC_SETS_KEY);
    } catch {
      /* storage switched off: nothing to remove */
    }
    return null;
  }
}

async function sha256Of(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

// Looks for VGC sets data newer than `current` (the snapshot in use) and returns one of:
//   {status: 'skipped'}             the last look was less than a day ago
//   {status: 'fresh'}               GitHub has nothing newer
//   {status: 'updated', snapshot}   a newer copy was downloaded, checked and saved
//   {status: 'failed', reason}      GitHub could not be reached, or what it sent was not usable, or it could not be
//                                   saved. Nothing is remembered, so the next page load looks again.
// One small request asks GitHub for the last change to the sets file; the file is downloaded only when that change is
// newer than the copy in use.
export async function checkForNewerVgcSets({
  current,
  storage,
  fetcher = (...args) => fetch(...args),
  now = Date.now(),
}) {
  try {
    const last = Number(storage.getItem(VGC_SETS_CHECK_KEY)) || 0;
    if (now >= last && now - last < DAY) return {status: 'skipped'};
    const get = async url => {
      const response = await fetcher(url, {credentials: 'omit', signal: AbortSignal.timeout(20000)});
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
      return response;
    };
    const [latest] = await (await get(`${API}/commits?path=${encodeURIComponent(VGC_SETS_PATH)}&per_page=1`)).json();
    const updatedAt = latest?.commit?.committer?.date;
    if (!revision(latest?.sha) || !Number.isFinite(Date.parse(updatedAt)))
      throw new Error('Invalid answer about the latest VGC sets');
    if (!(Date.parse(updatedAt) > date(current))) {
      storage.setItem(VGC_SETS_CHECK_KEY, String(now));
      return {status: 'fresh'};
    }
    const text = await (await get(`${RAW}/${latest.sha}/${VGC_SETS_PATH}`)).text();
    const snapshot = vgcSnapshot({
      text,
      commit: latest.sha,
      updatedAt,
      retrievedAt: new Date(now).toISOString(),
      sha256: await sha256Of(text),
    });
    storage.setItem(SAVED_VGC_SETS_KEY, JSON.stringify(snapshot));
    storage.setItem(VGC_SETS_CHECK_KEY, String(now));
    return {status: 'updated', snapshot};
  } catch (error) {
    return {status: 'failed', reason: String(error?.message || error)};
  }
}

// The VGC sets the app uses: the shipped copy once it has loaded, or a newer one (`use`). `snapshot` is null until
// then and when the shipped copy cannot be read; the calc view then has the "0 points" and "32 points" buttons alone.
export class VgcSets {
  constructor({fetcher = (...args) => fetch(...args), url = './data/champions-vgc-sets.json'} = {}) {
    this.fetcher = fetcher;
    this.url = url;
    this.snapshot = null;
  }
  async load() {
    try {
      const response = await this.fetcher(this.url, {credentials: 'omit', signal: AbortSignal.timeout(10000)});
      if (!response.ok) throw new Error('VGC sets data unavailable');
      this.snapshot = validateVgcSets(await response.json());
    } catch {
      this.snapshot = null;
    }
    return this.snapshot;
  }
  use(snapshot) {
    this.snapshot = snapshot;
  }
}
