import {SET_FORMAT, SET_SOURCE, validateSnapshot} from './possible-sets.mjs';
import {RANDOM} from './formats.mjs';

// Keeping the random battle sets data up to date from the browser (v1.53.0; Martin, 2026-12-03).
// Showdown changes random battle levels every month, changes sets a few times a month, and adds Pokémon, mostly early
// in a generation. The copy shipped with the app (public/data/gen9randombattle.json and src/set-rules.json) goes stale
// without a word: roles and possible moves are then wrong or missing. So the app looks for a newer copy by itself:
//   when    once a day at most, in the background after the app has opened with the copy it has; and at once when a
//           battle shows a Pokémon that the copy does not have (`force`)
//   how     one small request asks GitHub for the last change to pkmn/randbats' sets file. Only when that is newer
//           than our copy are the two files downloaded: the sets, and the generator's rules they were made from
//           (Showdown's sets.json at the revision pkmn/randbats used). The two must match, so they travel together.
//   where   the browser's local storage keeps them, so later page loads use them without asking again
// Nothing here can stop the app: every failure is returned as {status: 'failed'}, and the app carries on with the
// copy it has. pkmn/randbats changes its sets file only when the sets change (four times in November 2026), so a
// newer date means a real change.
export const SAVED_SETS_KEY = 'ps-mve-sets',
  SETS_CHECK_KEY = 'ps-mve-sets-check';
const DAY = 24 * 60 * 60 * 1000;
const API = 'https://api.github.com/repos/pkmn/randbats',
  RAW = 'https://raw.githubusercontent.com';
const SETS_PATH = `data/stats/${SET_FORMAT}.json`,
  RULES_PATH = RANDOM.setsRulesPath;
const revision = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const date = snapshot => Date.parse(snapshot?.source?.updatedAt);

// The generator's rules, as scripts/refresh-sets.mjs writes them: every Pokémon has sets, each with a role, a
// movepool, abilities and Tera types. Fail closed on anything else.
export function validateRules(rules) {
  const pokemon = rules?.pokemon;
  if (
    !revision(rules?.source?.commit) ||
    !revision(rules.source.randbatsCommit) ||
    !pokemon ||
    typeof pokemon !== 'object' ||
    !Object.keys(pokemon).length
  )
    throw new Error('Invalid generator rules');
  for (const entry of Object.values(pokemon)) {
    if (
      !Array.isArray(entry?.sets) ||
      !entry.sets.length ||
      entry.sets.some(
        set =>
          !set?.role ||
          ['movepool', 'abilities', 'teraTypes'].some(key => !Array.isArray(set[key]) || !set[key].length),
      )
    )
      throw new Error('Invalid generator set definitions');
  }
  return rules;
}

// The copy the browser saved, as {snapshot, rules}, when it is whole and newer than the copy shipped with the app.
// Anything else is thrown away: a broken copy, a copy whose two files do not match, and a copy that an app update
// has caught up with (a newer shipped snapshot replaces the saved one).
export function readSavedSets(storage, shipped) {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(SAVED_SETS_KEY) || 'null');
  } catch {
    /* not JSON: thrown away below */
  }
  try {
    validateSnapshot(saved?.snapshot);
    validateRules(saved.rules);
    if (saved.rules.source.randbatsCommit !== saved.snapshot.source.commit || !(date(saved.snapshot) > date(shipped)))
      throw new Error('Saved sets are not newer');
    return {snapshot: saved.snapshot, rules: saved.rules};
  } catch {
    try {
      storage.removeItem(SAVED_SETS_KEY);
    } catch {
      /* storage switched off: nothing to remove */
    }
    return null;
  }
}

async function sha256(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

// Looks for sets data newer than `current` (the snapshot in use) and returns one of:
//   {status: 'skipped'}                    the last look was less than a day ago, and `force` was not set
//   {status: 'fresh'}                      GitHub has nothing newer
//   {status: 'updated', snapshot, rules}   a newer copy was downloaded, checked and saved
//   {status: 'failed', reason}             GitHub could not be reached, or what it sent was not usable, or it could
//                                          not be saved. Nothing is remembered, so the next page load looks again.
export async function checkForNewerSets({
  current,
  storage,
  fetcher = (...args) => fetch(...args),
  now = Date.now(),
  force = false,
}) {
  try {
    const last = Number(storage.getItem(SETS_CHECK_KEY)) || 0;
    if (!force && now >= last && now - last < DAY) return {status: 'skipped'};
    const get = async url => {
      const response = await fetcher(url, {credentials: 'omit', signal: AbortSignal.timeout(20000)});
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
      return response;
    };
    const [latest] = await (await get(`${API}/commits?path=${encodeURIComponent(SETS_PATH)}&per_page=1`)).json();
    const updatedAt = latest?.commit?.committer?.date;
    if (!revision(latest?.sha) || !Number.isFinite(Date.parse(updatedAt)))
      throw new Error('Invalid answer about the latest sets');
    if (!(Date.parse(updatedAt) > date(current))) {
      storage.setItem(SETS_CHECK_KEY, String(now));
      return {status: 'fresh'};
    }
    const raw = await (await get(`${RAW}/pkmn/randbats/${latest.sha}/${SETS_PATH}`)).text();
    const generator = await (await get(`${API}/contents/vendor/pokemon-showdown?ref=${latest.sha}`)).json();
    if (!revision(generator?.sha)) throw new Error('Invalid generator revision');
    const snapshot = validateSnapshot({
      schemaVersion: 1,
      format: SET_FORMAT,
      source: {
        url: SET_SOURCE,
        commit: latest.sha,
        updatedAt,
        retrievedAt: new Date(now).toISOString(),
        sha256: await sha256(raw),
      },
      pokemon: JSON.parse(raw),
    });
    const rules = validateRules({
      source: {
        repository: 'https://github.com/smogon/pokemon-showdown',
        commit: generator.sha,
        path: RULES_PATH,
        randbatsCommit: latest.sha,
        license: 'MIT',
      },
      pokemon: await (await get(`${RAW}/smogon/pokemon-showdown/${generator.sha}/${RULES_PATH}`)).json(),
    });
    storage.setItem(SAVED_SETS_KEY, JSON.stringify({snapshot, rules}));
    storage.setItem(SETS_CHECK_KEY, String(now));
    return {status: 'updated', snapshot, rules};
  } catch (error) {
    return {status: 'failed', reason: String(error?.message || error)};
  }
}
