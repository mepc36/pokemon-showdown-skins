import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {checkForNewerSets, readSavedSets, validateRules, SAVED_SETS_KEY, SETS_CHECK_KEY} from '../src/sets-update.mjs';
import {validateSnapshot, narrowSets, useRules, PossibleSets} from '../src/possible-sets.mjs';
import shippedRules from '../src/set-rules.json' with {type: 'json'};

// v1.53.0 (Martin, 2026-12-03): the browser looks for newer sets data once a day and saves it, so stale roles fix themselves.
const shipped = JSON.parse(await readFile(new URL('../public/data/gen9randombattle.json', import.meta.url), 'utf8'));
const DAY = 24 * 60 * 60 * 1000,
  now = Date.parse('2026-12-03T12:00:00Z');
const SETS_COMMIT = 'a'.repeat(40),
  GENERATOR_COMMIT = 'b'.repeat(40);
const storageOf = (entries = {}) => {
  const kept = new Map(Object.entries(entries));
  return {
    getItem: key => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => {
      kept.set(key, String(value));
    },
    removeItem: key => {
      kept.delete(key);
    },
    kept,
  };
};
// A stand-in for GitHub. `date` is when the sets file last changed there; `pokemon` and `rules` are what it then serves.
function github({
  date = '2026-12-01T11:02:49Z',
  pokemon = shipped.pokemon,
  rules = shippedRules.pokemon,
  broken = '',
} = {}) {
  const asked = [];
  const answer = body => ({
    ok: true,
    json: async () => JSON.parse(JSON.stringify(body)),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const fetcher = async url => {
    asked.push(url);
    if (broken && url.includes(broken)) return {ok: false, status: 503};
    if (url.includes('/commits?path=data%2Fstats%2Fgen9randombattle.json&per_page=1'))
      return answer([{sha: SETS_COMMIT, commit: {committer: {date}}}]);
    if (url === `https://raw.githubusercontent.com/pkmn/randbats/${SETS_COMMIT}/data/stats/gen9randombattle.json`)
      return answer(JSON.stringify(pokemon));
    if (url === `https://api.github.com/repos/pkmn/randbats/contents/vendor/pokemon-showdown?ref=${SETS_COMMIT}`)
      return answer({type: 'submodule', sha: GENERATOR_COMMIT});
    if (
      url ===
      `https://raw.githubusercontent.com/smogon/pokemon-showdown/${GENERATOR_COMMIT}/data/random-battles/gen9/sets.json`
    )
      return answer(rules);
    throw new Error(`Unexpected address: ${url}`);
  };
  return {fetcher, asked};
}

test('the look for newer sets data is skipped within a day, and says fresh when GitHub has nothing newer', async () => {
  const recent = storageOf({[SETS_CHECK_KEY]: String(now - DAY + 1000)}),
    server = github();
  assert.deepEqual(await checkForNewerSets({current: shipped, storage: recent, fetcher: server.fetcher, now}), {
    status: 'skipped',
  });
  assert.equal(server.asked.length, 0, 'nothing is asked within a day of the last look');
  // GitHub's sets file last changed before our copy was taken: one small request, nothing downloaded, and the day is remembered.
  const storage = storageOf(),
    old = github({date: '2026-11-01T00:00:00Z'});
  assert.deepEqual(await checkForNewerSets({current: shipped, storage, fetcher: old.fetcher, now}), {status: 'fresh'});
  assert.equal(old.asked.length, 1);
  assert.equal(storage.getItem(SETS_CHECK_KEY), String(now));
  assert.equal(storage.getItem(SAVED_SETS_KEY), null);
  // A day later it asks again. A clock set back counts as "ask again" too.
  assert.equal(
    (await checkForNewerSets({current: shipped, storage, fetcher: old.fetcher, now: now + DAY})).status,
    'fresh',
  );
  assert.equal(
    (await checkForNewerSets({current: shipped, storage, fetcher: old.fetcher, now: now - 5 * DAY})).status,
    'fresh',
  );
});

test('a newer sets file is downloaded with its rules, checked, saved, and then read back on the next page load', async () => {
  // Showdown has added a Pokémon, here called Newmon: a copy of Raichu's entry under a new name, in both files.
  const pokemon = {...shipped.pokemon, Newmon: shipped.pokemon.Raichu},
    rules = {...shippedRules.pokemon, newmon: shippedRules.pokemon.raichu};
  const storage = storageOf(),
    server = github({pokemon, rules});
  const result = await checkForNewerSets({current: shipped, storage, fetcher: server.fetcher, now});
  assert.equal(result.status, 'updated');
  assert.equal(server.asked.length, 4, 'one question, then the sets, the generator revision and the rules');
  assert.ok(result.snapshot.pokemon.Newmon);
  assert.doesNotThrow(() => validateSnapshot(result.snapshot));
  assert.doesNotThrow(() => validateRules(result.rules));
  assert.deepEqual(
    [
      result.snapshot.source.commit,
      result.snapshot.source.updatedAt,
      result.rules.source.randbatsCommit,
      result.rules.source.commit,
    ],
    [SETS_COMMIT, '2026-12-01T11:02:49Z', SETS_COMMIT, GENERATOR_COMMIT],
  );
  assert.match(result.snapshot.source.sha256, /^[a-f0-9]{64}$/);
  assert.equal(storage.getItem(SETS_CHECK_KEY), String(now));
  // The next page load reads the saved copy, because it is newer than the shipped one, and asks GitHub nothing that day.
  const saved = readSavedSets(storage, shipped);
  assert.deepEqual(saved, {snapshot: result.snapshot, rules: result.rules});
  assert.deepEqual(
    await checkForNewerSets({current: saved.snapshot, storage, fetcher: server.fetcher, now: now + 1000}),
    {status: 'skipped'},
  );
  // With the newer copy in use, Raichu's role is narrowed against the new rules, which belong to the new snapshot.
  const store = new PossibleSets();
  store.use(saved);
  try {
    assert.equal(store.status, 'ready');
    assert.equal(store.snapshot, saved.snapshot);
    assert.equal(
      narrowSets(store.snapshot, 'Raichu', shipped.pokemon.Raichu.level, {moves: [{id: 'terablast'}]}).identified,
      true,
    );
    assert.equal(
      narrowSets(shipped, 'Raichu', shipped.pokemon.Raichu.level, {}).status,
      'unavailable',
      'the shipped snapshot no longer matches the rules in use',
    );
  } finally {
    useRules(null);
  }
  assert.equal(
    narrowSets(shipped, 'Raichu', shipped.pokemon.Raichu.level, {moves: [{id: 'terablast'}]}).identified,
    true,
    'back on the shipped rules',
  );
  // Once an app update ships a snapshot at least as new, the saved copy is thrown away.
  assert.equal(
    readSavedSets(storage, {...shipped, source: {...shipped.source, updatedAt: '2026-12-01T11:02:49Z'}}),
    null,
  );
  assert.equal(storage.getItem(SAVED_SETS_KEY), null);
});

test("a Pokémon missing from our data makes the app look at once, whatever the day's look found", async () => {
  const storage = storageOf({[SETS_CHECK_KEY]: String(now - 1000)}),
    server = github();
  assert.equal((await checkForNewerSets({current: shipped, storage, fetcher: server.fetcher, now})).status, 'skipped');
  assert.equal(
    (await checkForNewerSets({current: shipped, storage, fetcher: server.fetcher, now, force: true})).status,
    'updated',
  );
});

test('every failure leaves the app with the copy it has, saves nothing, and lets the next page load look again', async () => {
  const failed = async (server, storage = storageOf()) => {
    const result = await checkForNewerSets({current: shipped, storage, fetcher: server.fetcher, now});
    assert.equal(result.status, 'failed', result.reason);
    assert.equal(typeof result.reason, 'string');
    assert.equal(storage.getItem(SAVED_SETS_KEY), null);
    assert.equal(storage.getItem(SETS_CHECK_KEY), null);
  };
  // GitHub does not answer the question, or one of the three downloads.
  for (const broken of ['/commits?', '/data/stats/', '/contents/vendor/', '/data/random-battles/'])
    await failed(github({broken}));
  await failed({
    fetcher: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  // GitHub answers with something that is not usable.
  await failed(github({date: 'not a date'}));
  await failed(github({pokemon: {}}));
  await failed(github({pokemon: {Raichu: {level: 88, roles: {}}}}));
  await failed(github({rules: {raichu: {level: 88, sets: []}}}));
  await failed({fetcher: async () => ({ok: true, json: async () => [], text: async () => ''})});
  // The browser's storage is full: the copy is not saved, so it is not used either.
  const full = storageOf();
  full.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  await failed(github(), full);
});

test('a saved copy is used only when it is whole, its two files match, and it is newer than the shipped one', () => {
  const snapshot = {...shipped, source: {...shipped.source, commit: SETS_COMMIT, updatedAt: '2026-12-01T11:02:49Z'}};
  const rules = {
    source: {...shippedRules.source, randbatsCommit: SETS_COMMIT, commit: GENERATOR_COMMIT},
    pokemon: shippedRules.pokemon,
  };
  const kept = value => storageOf({[SAVED_SETS_KEY]: typeof value === 'string' ? value : JSON.stringify(value)});
  assert.deepEqual(readSavedSets(kept({snapshot, rules}), shipped), {snapshot, rules});
  assert.equal(readSavedSets(storageOf(), shipped), null, 'nothing saved');
  for (const [why, value] of [
    ['not JSON', '{'],
    ['no rules', {snapshot}],
    [
      'rules of another snapshot',
      {snapshot, rules: {...rules, source: {...rules.source, randbatsCommit: 'c'.repeat(40)}}},
    ],
    ['a snapshot that does not validate', {snapshot: {...snapshot, pokemon: {}}, rules}],
    [
      'as old as the shipped copy',
      {snapshot: {...snapshot, source: {...snapshot.source, updatedAt: shipped.source.updatedAt}}, rules},
    ],
  ]) {
    const storage = kept(value);
    assert.equal(readSavedSets(storage, shipped), null, why);
    assert.equal(storage.getItem(SAVED_SETS_KEY), null, `${why}: thrown away`);
  }
});
