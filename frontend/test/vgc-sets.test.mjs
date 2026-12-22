import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  parseSetsFile,
  validateVgcSets,
  vgcSnapshot,
  setsFor,
  readSavedVgcSets,
  checkForNewerVgcSets,
  VgcSets,
  SAVED_VGC_SETS_KEY,
  VGC_SETS_CHECK_KEY,
  VGC_SETS_PATH,
} from '../src/vgc-sets.mjs';

// v1.82.0 (Martin, 2026-12-22): the damage calc view's set buttons in a VGC battle come from Smogon's Champions sets
// file, which the browser keeps up to date by itself.
const shipped = JSON.parse(await readFile(new URL('../public/data/champions-vgc-sets.json', import.meta.url), 'utf8'));
const DAY = 24 * 60 * 60 * 1000,
  now = Date.parse('2026-12-22T12:00:00Z');
const COMMIT = 'c'.repeat(40);
// The sets file as Smogon writes it: one assignment of an object, a set under "FORMAT NAME".
const file = sets => `var SETDEX_CHAMPIONS = ${JSON.stringify(sets, null, 2)};\n`;
const incineroar = {
  'OU Bulky Pivot': {ability: 'Intimidate', item: 'Leftovers', nature: 'Careful', sps: {hp: 32}, moves: ['Knock Off']},
  'VGC 2026 Reg M-C Pivot Support': {
    level: 50,
    ability: 'Intimidate',
    item: 'Sitrus Berry',
    nature: 'Impish',
    sps: {hp: 32, sd: 11, sp: 23},
    moves: ['Flare Blitz', 'Throat Chop', 'Fake Out', 'Parting Shot'],
  },
  'VGC 2026 Reg M-C Fake Out Pivot': {
    level: 50,
    ability: 'Intimidate',
    item: 'Sitrus Berry',
    nature: 'Careful',
    sps: {hp: 32, df: 20, sd: 12, sp: 2},
    moves: ['Fake Out', 'Flare Blitz', 'Throat Chop', 'Parting Shot'],
  },
};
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
// A stand-in for GitHub. `date` is when the sets file last changed there, and `text` is what it then serves.
function github({date = '2026-12-21T10:00:00Z', text = file({Incineroar: incineroar}), broken = ''} = {}) {
  const asked = [];
  const answer = body => ({
    ok: true,
    json: async () => JSON.parse(JSON.stringify(body)),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const fetcher = async url => {
    asked.push(url);
    if (broken && url.includes(broken)) return {ok: false, status: 503};
    if (
      url ===
      `https://api.github.com/repos/smogon/damage-calc/commits?path=${encodeURIComponent(VGC_SETS_PATH)}&per_page=1`
    )
      return answer([{sha: COMMIT, commit: {committer: {date}}}]);
    if (url === `https://raw.githubusercontent.com/smogon/damage-calc/${COMMIT}/${VGC_SETS_PATH}`) return answer(text);
    throw new Error(`Unexpected address: ${url}`);
  };
  return {fetcher, asked};
}

test('the sets file is read into the VGC sets alone, each with its regulation, nature and six stat points', () => {
  const pokemon = parseSetsFile(
    file({Incineroar: incineroar, Kingambit: {'OU Swords Dance': incineroar['OU Bulky Pivot']}}),
  );
  assert.deepEqual(Object.keys(pokemon), ['Incineroar']);
  assert.deepEqual(pokemon.Incineroar, [
    {
      label: 'Pivot Support',
      year: 2026,
      letters: 'mc',
      nature: 'Impish',
      points: {hp: 32, atk: 0, def: 0, spa: 0, spd: 11, spe: 23},
      item: 'Sitrus Berry',
      ability: 'Intimidate',
      moves: ['Flare Blitz', 'Throat Chop', 'Fake Out', 'Parting Shot'],
    },
    {
      label: 'Fake Out Pivot',
      year: 2026,
      letters: 'mc',
      nature: 'Careful',
      points: {hp: 32, atk: 0, def: 20, spa: 0, spd: 12, spe: 2},
      item: 'Sitrus Berry',
      ability: 'Intimidate',
      moves: ['Fake Out', 'Flare Blitz', 'Throat Chop', 'Parting Shot'],
    },
  ]);
});

test('a set that is not a legal spread is left out, and a file with no VGC set is refused', () => {
  const set = sps => ({nature: 'Jolly', ability: 'Blaze', item: 'Focus Sash', sps, moves: []});
  const pokemon = parseSetsFile(
    file({
      Infernape: {
        'VGC 2026 Reg M-C Fine': set({at: 32, sp: 32, hp: 2}),
        'VGC 2026 Reg M-C Too Many In One Stat': set({at: 33}),
        'VGC 2026 Reg M-C Too Many In All': set({hp: 32, at: 32, sp: 3}),
        'VGC 2026 Reg M-C Unknown Stat': set({speed: 4}),
        'VGC 2026 Reg M-C No Nature': {...set({at: 32}), nature: ''},
      },
    }),
  );
  assert.deepEqual(
    pokemon.Infernape.map(found => found.label),
    ['Fine'],
  );
  assert.throws(() => parseSetsFile(file({Kingambit: {'OU Swords Dance': set({at: 32})}})), /no VGC set/);
  assert.throws(() => parseSetsFile('nothing here'), /not an object/);
  assert.throws(() => parseSetsFile('var SETDEX_CHAMPIONS = {oops;'));
});

test('the copy shipped with the app is a whole snapshot of legal spreads', () => {
  assert.equal(validateVgcSets(shipped), shipped);
  assert.equal(shipped.source.path, VGC_SETS_PATH);
  assert.ok(Object.keys(shipped.pokemon).length > 50);
  for (const sets of Object.values(shipped.pokemon))
    for (const set of sets) {
      const total = Object.values(set.points).reduce((sum, points) => sum + points, 0);
      assert.ok(total <= 66 && Object.values(set.points).every(points => points >= 0 && points <= 32), set.label);
    }
  for (const broken of [
    null,
    {...shipped, schemaVersion: 2},
    {...shipped, kind: 'sets'},
    {...shipped, source: {...shipped.source, commit: 'abc'}},
    {...shipped, pokemon: {}},
    {...shipped, pokemon: {Incineroar: [{label: 'No points'}]}},
  ])
    assert.throws(() => validateVgcSets(broken));
});

test("a Pokémon's sets are the battle's regulation's, or the newest regulation's before it", () => {
  const set = (label, year, letters) => ({
    label,
    year,
    letters,
    nature: 'Jolly',
    points: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0},
  });
  const snapshot = {
    pokemon: {
      Charizard: [
        set('Old', 2026, 'mb'),
        set('Sun', 2026, 'mc'),
        set('Dance', 2026, 'mc'),
        set('Next year', 2027, 'a'),
      ],
      'Charizard-Mega-Y': [set('Mega Sun', 2026, 'mc')],
    },
  };
  const labels = (names, regulation) => setsFor(snapshot, names, regulation).map(found => found.label);
  assert.deepEqual(labels(['Charizard'], {year: 2026, letters: 'mc'}), ['Sun', 'Dance']);
  // Reg M-D has no sets yet: the newest regulation before it serves (Martin, 2026-12-22).
  assert.deepEqual(labels(['Charizard'], {year: 2026, letters: 'md'}), ['Sun', 'Dance']);
  assert.deepEqual(labels(['Charizard'], {year: 2026, letters: 'mb'}), ['Old']);
  assert.deepEqual(labels(['Charizard'], {year: 2027, letters: 'a'}), ['Next year']);
  // A regulation older than every listed one takes the oldest listed one.
  assert.deepEqual(labels(['Charizard'], {year: 2025, letters: 'z'}), ['Old']);
  // With no regulation named, the newest.
  assert.deepEqual(labels(['Charizard'], null), ['Next year']);
  // The form's own name comes first, then its species'.
  assert.deepEqual(labels(['Charizard-Mega-Y', 'Charizard'], {year: 2026, letters: 'md'}), ['Mega Sun']);
  assert.deepEqual(labels(['Charizard-Mega-X', 'Charizard'], {year: 2026, letters: 'md'}), ['Sun', 'Dance']);
  assert.deepEqual(labels(['Sandaconda'], {year: 2026, letters: 'md'}), []);
  assert.deepEqual(setsFor(null, ['Charizard'], null), []);
});

test('the look for newer VGC sets is skipped within a day, and says fresh when GitHub has nothing newer', async () => {
  const recent = storageOf({[VGC_SETS_CHECK_KEY]: String(now - DAY + 1000)}),
    idle = github();
  assert.deepEqual(await checkForNewerVgcSets({current: shipped, storage: recent, fetcher: idle.fetcher, now}), {
    status: 'skipped',
  });
  assert.deepEqual(idle.asked, []);
  const storage = storageOf(),
    old = github({date: shipped.source.updatedAt});
  assert.deepEqual(await checkForNewerVgcSets({current: shipped, storage, fetcher: old.fetcher, now}), {
    status: 'fresh',
  });
  assert.equal(old.asked.length, 1);
  assert.equal(storage.kept.get(VGC_SETS_CHECK_KEY), String(now));
  assert.equal(storage.kept.has(SAVED_VGC_SETS_KEY), false);
});

test('a newer sets file is downloaded, checked and saved, and is read back at the next page load', async () => {
  const storage = storageOf(),
    newer = github({date: '2099-01-01T00:00:00Z'});
  const result = await checkForNewerVgcSets({current: shipped, storage, fetcher: newer.fetcher, now});
  assert.equal(result.status, 'updated');
  assert.deepEqual(Object.keys(result.snapshot.pokemon), ['Incineroar']);
  assert.equal(result.snapshot.source.commit, COMMIT);
  assert.equal(result.snapshot.source.updatedAt, '2099-01-01T00:00:00Z');
  assert.match(result.snapshot.source.sha256, /^[a-f0-9]{64}$/);
  assert.equal(newer.asked.length, 2);
  assert.deepEqual(readSavedVgcSets(storage, shipped), result.snapshot);
  // A saved copy that the shipped one has caught up with is thrown away, and so is a broken one.
  assert.equal(readSavedVgcSets(storage, {source: {updatedAt: '2100-01-01T00:00:00Z'}}), null);
  assert.equal(storage.kept.has(SAVED_VGC_SETS_KEY), false);
  const broken = storageOf({[SAVED_VGC_SETS_KEY]: '{"schemaVersion":1'});
  assert.equal(readSavedVgcSets(broken, shipped), null);
  assert.equal(broken.kept.has(SAVED_VGC_SETS_KEY), false);
});

test('a look that fails says so, remembers nothing, and never throws', async () => {
  for (const options of [
    {broken: 'api.github.com'},
    {date: '2099-01-01T00:00:00Z', broken: 'raw.githubusercontent.com'},
    {date: '2099-01-01T00:00:00Z', text: 'var SETDEX_CHAMPIONS = {};'},
    {date: 'not a date'},
  ]) {
    const storage = storageOf();
    const result = await checkForNewerVgcSets({current: shipped, storage, fetcher: github(options).fetcher, now});
    assert.equal(result.status, 'failed', JSON.stringify(options));
    assert.equal(typeof result.reason, 'string');
    assert.equal(storage.kept.size, 0);
  }
});

test('the app loads the shipped copy, and carries on with none when it cannot be read', async () => {
  const fine = new VgcSets({fetcher: async () => ({ok: true, json: async () => shipped})});
  assert.equal(await fine.load(), shipped);
  assert.equal(fine.snapshot, shipped);
  for (const fetcher of [
    async () => ({ok: false, status: 404}),
    async () => ({ok: true, json: async () => ({schemaVersion: 1})}),
    async () => {
      throw new Error('offline');
    },
  ]) {
    const missing = new VgcSets({fetcher});
    assert.equal(await missing.load(), null);
    assert.equal(missing.snapshot, null);
  }
  const replaced = new VgcSets();
  replaced.use(
    vgcSnapshot({
      text: file({Incineroar: incineroar}),
      commit: COMMIT,
      updatedAt: '2026-12-21T10:00:00Z',
      retrievedAt: '2026-12-22T10:00:00Z',
      sha256: 'd'.repeat(64),
    }),
  );
  assert.deepEqual(Object.keys(replaced.snapshot.pokemon), ['Incineroar']);
});
