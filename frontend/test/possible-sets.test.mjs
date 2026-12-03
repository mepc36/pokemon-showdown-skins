import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PossibleSets, possibleSets, possibleMoves, narrowSets, certainMoves, knowsFourMoves, setsOutOfDate, validateSnapshot, percent} from '../src/possible-sets.mjs';
import setRules from '../src/set-rules.json' with {type: 'json'};
import {moveList, rolePages, movePages} from '../src/info-components.mjs';
const snapshot = JSON.parse(await readFile(new URL('../public/data/gen9randombattle.json', import.meta.url)));

function inferenceFixture() {
  const data = structuredClone(snapshot);
  const source = {randbatsCommit: data.source.commit};
  const definitions = [
    {role: 'Stall', movepool: ['Leech Seed', 'Sludge Bomb'], abilities: ['Overgrow'], teraTypes: ['Steel']},
    {role: 'Slow attacker', movepool: ['Leaf Storm', 'Sludge Bomb'], abilities: ['Chlorophyll'], teraTypes: ['Grass']},
  ];
  data.pokemon.Venusaur.roles = Object.fromEntries(definitions.map((r, i) => [r.role, {weight: i ? .9999 : .0001,
    moves: Object.fromEntries(r.movepool.map(m => [m, 1])), abilities: {[r.abilities[0]]: 1}, teraTypes: {[r.teraTypes[0]]: 1}, items: {Leftovers: 1}}]));
  return {data, rules: {source, pokemon: {venusaur: {level: 84, sets: definitions}}}};
}

test('a unique revealed move identifies its set and fixed Tera without percentages', () => {
  const {data, rules} = inferenceFixture();
  assert.equal(narrowSets(data, 'Venusaur', 84, {}, rules).count, 2);
  const match = narrowSets(data, 'Venusaur', 84, {moves: [{id: 'leechseed'}]}, rules);
  assert.equal(match.identified, true); assert.equal(match.role, 'Stall'); assert.equal(match.teraType, 'Steel');
  assert.deepEqual(match.sets[0].roles.map(role => role.name), ['Stall']);
  assert.ok(!rolePages({snapshot: data}, 'Venusaur', 84, '', match)[0].content.includes('%'));
});

test('a move is certain only when every set of every remaining role has it', () => {
  // Solgaleo has two roles. Every set of both has Sunsteel Strike; Flame Charge is in every Bulky Setup set only.
  const both = narrowSets(snapshot, 'Solgaleo', 74, {moves: [{id: 'sunsteelstrike'}]});
  assert.equal(both.status, 'ambiguous');
  assert.deepEqual([...certainMoves(snapshot, both)], ['sunsteelstrike']);
  const setup = narrowSets(snapshot, 'Solgaleo', 74, {moves: [{id: 'flamecharge'}]});
  assert.equal(setup.identified, true);
  assert.deepEqual([...certainMoves(snapshot, setup)].sort(), ['flamecharge', 'sunsteelstrike']);
  // Corviknight's Bulky Support sets always have Brave Bird and Roost; Defog, U-turn and Body Press only sometimes.
  const corviknight = narrowSets(snapshot, 'Corviknight', snapshot.pokemon.Corviknight.level, {});
  assert.deepEqual([...certainMoves(snapshot, corviknight)].sort(), ['bravebird', 'roost']);
  // Reveals that do not match the snapshot, a wrong level, or no inference at all give no certainty.
  assert.equal(certainMoves(snapshot, narrowSets(snapshot, 'Solgaleo', 74, {moves: [{id: 'surf'}]})).size, 0);
  assert.equal(certainMoves(snapshot, narrowSets(snapshot, 'Solgaleo', 75, {})).size, 0);
  assert.equal(certainMoves(snapshot, null).size, 0);
  // On the role page a certain unseen move is marked certain, and every other unseen move is a candidate, before the role is identified too.
  const page = rolePages({snapshot}, 'Solgaleo', 74, '', narrowSets(snapshot, 'Solgaleo', 74, {}), {certain: certainMoves(snapshot, narrowSets(snapshot, 'Solgaleo', 74, {}))})[0].content;
  assert.match(page, /data-move="sunsteelstrike"[^>]*data-revealed="false" data-certain="true" data-candidate="false"/);
  assert.match(page, /data-move="flamecharge"[^>]*data-revealed="false" data-certain="false" data-candidate="true"/);
});

test('one role with multiple Tera options does not invent a fixed Tera', () => {
  const {data, rules} = inferenceFixture();
  rules.pokemon.venusaur.sets[0].teraTypes.push('Water');
  const match = narrowSets(data, 'Venusaur', 84, {moves: [{id: 'leechseed'}]}, rules);
  assert.equal(match.identified, true); assert.equal(match.teraType, '');
  assert.deepEqual(Object.keys(match.sets[0].roles[0].teraTypes), ['Steel', 'Water']);
  rules.pokemon.venusaur.sets[1].role = 'Stall';
  const ambiguous = narrowSets(data, 'Venusaur', 84, {moves: [{id: 'sludgebomb'}]}, rules);
  assert.equal(ambiguous.identified, false); assert.equal(ambiguous.count, 2);
});

test('only natural moves, original ability and revealed Tera constrain definitions', () => {
  const {data, rules} = inferenceFixture();
  assert.equal(narrowSets(data, 'Venusaur', 84, {moves: [{id: 'leechseed', copied: true}, {id: 'struggle'}], ability: 'Overgrow', item: 'Choice Specs'}, rules).count, 2);
  assert.equal(narrowSets(data, 'Venusaur', 84, {baseAbility: 'Chlorophyll'}, rules).role, 'Slow attacker');
  assert.equal(narrowSets(data, 'Venusaur', 84, {teraType: 'Steel'}, rules).role, 'Stall');
  assert.equal(narrowSets(data, 'Venusaur', 84, {transformed: true, moves: [{id: 'leechseed'}]}, rules).identified, false);
});

test('incompatible reveals or stale definitions retain the full list without certainty', () => {
  const {data, rules} = inferenceFixture();
  const match = narrowSets(data, 'Venusaur', 84, {moves: [{id: 'leechseed'}, {id: 'leafstorm'}]}, rules);
  assert.equal(match.status, 'unmatched'); assert.equal(match.sets[0].roles.length, 2); assert.equal(match.teraType, '');
  assert.equal(narrowSets(data, 'Venusaur', 85, {}, rules).status, 'unavailable');
  rules.source.randbatsCommit = 'different';
  assert.equal(narrowSets(data, 'Venusaur', 84, {}, rules).status, 'unavailable');
});

test('generator definitions cover every species and role in the paired snapshot', () => {
  assert.equal(setRules.source.randbatsCommit, snapshot.source.commit);
  for (const [name, pokemon] of Object.entries(snapshot.pokemon)) {
    const result = narrowSets(snapshot, name, pokemon.level);
    assert.ok(result.count > 0, name);
    for (const role of Object.keys(pokemon.roles)) {
      assert.ok(result.sets.some(set => set.roles.some(candidate => candidate.name === role)), `${name}: missing ${role}`);
    }
  }
});

test('bundled snapshot validates all species and preserves role-relative frequencies', () => {
  assert.equal(validateSnapshot(snapshot), snapshot);
  assert.ok(Object.keys(snapshot.pokemon).length > 500);
  const sets = possibleSets(snapshot, 'Raikou', 82);
  assert.equal(sets.length, 1);
  assert.equal(sets[0].roles.length, 3);
  const role = sets[0].roles.find(r => r.name === 'Bulky Attacker');
  assert.equal(role.weight, snapshot.pokemon.Raikou.roles['Bulky Attacker'].weight);
  assert.equal(role.items['Choice Specs'], snapshot.pokemon.Raikou.roles['Bulky Attacker'].items['Choice Specs']);
  assert.ok(possibleMoves(sets).some(m => m.id === 'substitute'));
  assert.equal(new Set(possibleMoves(sets).map(m => m.id)).size, possibleMoves(sets).length);
});

test('unknown, regional, cosmetic, battle-only and ambiguous forms stay distinct', () => {
  assert.deepEqual(possibleSets(snapshot, 'Not revealed', 80), []);
  assert.deepEqual(possibleSets(snapshot, 'Invented-Form', 80), []);
  assert.equal(possibleSets(snapshot, 'Zoroark-Hisui', 1)[0].name, 'Zoroark-Hisui');
  assert.equal(possibleSets(snapshot, 'Minior-Blue', 79)[0].name, 'Minior');
  assert.equal(possibleSets(snapshot, 'Mimikyu-Busted', 80)[0].name, 'Mimikyu');
  assert.equal(possibleSets(snapshot, 'Ogerpon-Wellspring-Tera', 80)[0].name, 'Ogerpon-Wellspring');
  assert.deepEqual(possibleSets(snapshot, 'Zacian-Crowned', 64).map(s => s.name), ['Zacian-Crowned']);
  assert.deepEqual(possibleSets(snapshot, 'Zacian', 64).map(s => s.name), ['Zacian-Crowned']);
  assert.equal(possibleSets(snapshot, 'Zacian', 1).length, 2);
  assert.ok(possibleSets(snapshot, 'Raikou', 1)[0].levelMismatch);
  assert.equal(possibleSets(snapshot, 'Gastrodon-East', 80)[0].name, 'Gastrodon');
});

test('a form the generator hands out at random gets its base species sets', () => {
  const forms = {'Maushold-Four': 'Maushold', 'Magearna-Original': 'Magearna', 'Dudunsparce-Three-Segment': 'Dudunsparce',
    'Polteageist-Antique': 'Polteageist', 'Sinistcha-Masterpiece': 'Sinistcha', 'Zarude-Dada': 'Zarude', 'Basculin-Blue-Striped': 'Basculin'};
  for (const [form, base] of Object.entries(forms)) {
    const level = snapshot.pokemon[base].level, sets = possibleSets(snapshot, form, level);
    assert.deepEqual(sets.map(set => [set.name, set.levelMismatch]), [[base, false]], form);
    assert.deepEqual(sets, possibleSets(snapshot, base, level), form);
    assert.deepEqual(narrowSets(snapshot, form, level), narrowSets(snapshot, base, level), form);
    assert.notEqual(narrowSets(snapshot, form, level).status, 'unavailable', form);
  }
  // A form outside that list is not guessed.
  assert.deepEqual(possibleSets(snapshot, 'Basculin-White-Striped', snapshot.pokemon.Basculin.level), []);
});

test('malformed metadata, counts and missing role fields are rejected', () => {
  for (const mutate of [s => s.format = 'gen8randombattle', s => s.source.commit = 'main',
    s => s.source.updatedAt = 'yesterday', s => s.pokemon.Raikou.roles['Fast Support'].weight = 3402,
    s => s.pokemon.Raikou.roles['Fast Support'].moves.Thunderbolt = -1,
    s => delete s.pokemon.Raikou.roles['Fast Support'].teraTypes]) {
    const changed = structuredClone(snapshot); mutate(changed);
    assert.throws(() => validateSnapshot(changed));
  }
});

test('failed fetch, invalid JSON and malformed snapshot remain recoverable without credentials', async () => {
  for (const fail of [async () => { throw new Error('offline'); }, async () => ({ok: false}),
    async () => ({ok: true, json: async () => { throw new Error('invalid'); }}),
    async () => ({ok: true, json: async () => ({})})]) {
    const store = new PossibleSets({fetcher: fail});
    assert.equal(await store.load(), null);
    assert.equal(store.status, 'error');
    store.fetcher = async (url, options) => {
      assert.equal(url, './data/gen9randombattle.json');
      assert.equal(options.credentials, 'omit');
      return {ok: true, json: async () => snapshot};
    };
    assert.equal(await store.load(), snapshot);
    assert.equal(store.status, 'ready');
  }
});

test('concurrent data loads share one request', async () => {
  let resolve, calls = 0;
  const store = new PossibleSets({fetcher: () => { calls++; return new Promise(r => resolve = r); }});
  const a = store.load(), b = store.load();
  assert.equal(a, b);
  await Promise.resolve();
  assert.equal(calls, 1);
  resolve({ok: true, json: async () => snapshot});
  await a;
  await store.load();
  assert.equal(calls, 1);
});

test('compact candidates expose names/types without details, actions or markup injection', () => {
  const html = moveList([{id: 'thunderbolt', current: {pp: 2, maxpp: 24}}]);
  assert.match(html, /Thunderbolt/); assert.match(html, /Electric/);
  assert.doesNotMatch(html, /base PP|2 \/ 24|Power|Accuracy|button|data-nav|data-info-move/);
  const changed = structuredClone(snapshot);
  changed.pokemon.Raikou.roles['<img src=x onerror=alert(1)>'] = changed.pokemon.Raikou.roles['Fast Support'];
  const rendered = rolePages({snapshot: changed}, 'Raikou', 82).map(p => p.content).join('');
  assert.doesNotMatch(rendered, /<img/);
  assert.equal(percent(0), '0% observed'); assert.equal(percent(0.0001), '<0.1%');
});

test('every sampled Pokémon gets one page with every candidate move listed once, in the two sections', () => {
  for (const [name, pokemon] of Object.entries(snapshot.pokemon)) {
    const pages = rolePages({snapshot}, name, pokemon.level);
    assert.equal(pages.length, 1);
    // v1.52.0: no heading per role any more. "Always has" is always there; "Could have" whenever a possible move is left.
    const headings = [...pages[0].content.matchAll(/<h3 class="role-heading">([^<]*)/g)].map(match => match[1]);
    assert.ok(headings.join('|') === '✅ Always has|❓ Could have' || headings.join('|') === '✅ Always has', `${name}: ${headings.join('|')}`);
    for (const move of possibleMoves(possibleSets(snapshot, name, pokemon.level))) {
      assert.equal(pages[0].content.split(`data-move="${move.id}"`).length - 1, 1, `${name}: ${move.name} is listed exactly once`);
    }
  }
});

// v1.52.0 (Martin, 2026-12-03): one move list in two sections instead of one list per role, and no fifth possible move.
test('the role page sorts moves into "Always has" and "Could have", and drops possible moves once four are known', () => {
  const sections = content => Object.fromEntries([...content.matchAll(/data-section="(\w+)">.*?<ul class="compact-moves">(.*?)<\/ul>/gs)].map(([, kind, list]) => [kind, [...list.matchAll(/data-move="(\w+)"/g)].map(match => match[1])]));
  const page = (name, moves) => { const level = snapshot.pokemon[name].level, inference = narrowSets(snapshot, name, level, {moves});
    return rolePages({snapshot}, name, level, '', inference, {revealed: new Set(moves.map(move => move.id)), certain: certainMoves(snapshot, inference)})[0]; };
  // Dragonite has three roles that all have Dragon Dance, Earthquake and Outrage; the fourth move is Roost, Iron Head or Tera Blast.
  const dragonite = page('Dragonite', []);
  assert.deepEqual(sections(dragonite.content), {always: ['dragondance', 'earthquake', 'outrage'], could: ['ironhead', 'roost', 'terablast']});
  assert.doesNotMatch(dragonite.content, /Bulky Setup|Setup Sweeper|Tera Blast user/, 'no role names in the move lists');
  assert.equal(dragonite.roleLabel, '❓ 3 possible roles'); assert.equal(dragonite.identified, false);
  assert.match(dragonite.content, /data-move="outrage"[^>]*data-revealed="false" data-certain="true" data-candidate="false"/);
  assert.match(dragonite.content, /data-move="roost"[^>]*data-revealed="false" data-certain="false" data-candidate="true"/);
  // Roost is seen: the role is identified, four moves are known, and nothing is left to list as possible.
  const roosted = page('Dragonite', [{id: 'roost'}]);
  assert.deepEqual(sections(roosted.content), {always: ['roost', 'dragondance', 'earthquake', 'outrage']});
  assert.equal(roosted.title, `Dragonite · Lv ${snapshot.pokemon.Dragonite.level} · ✅ Bulky Setup`);
  assert.equal(`${roosted.titleLead}${roosted.roleLabel}`, roosted.title); assert.equal(roosted.identified, true);
  assert.match(roosted.content, /data-move="roost"[^>]*data-revealed="true"/);
  // Martin's Vileplume: Sleep Powder, Sludge Bomb, Giga Drain and Strength Sap were out, and Leech Seed was still listed.
  const vileplume = page('Vileplume', [{id: 'sleeppowder'}, {id: 'sludgebomb'}, {id: 'gigadrain'}, {id: 'strengthsap'}]);
  assert.deepEqual(sections(vileplume.content), {always: ['sleeppowder', 'sludgebomb', 'gigadrain', 'strengthsap']});
  assert.doesNotMatch(vileplume.content, /leechseed/);
  // Before the fourth move is known, both of Vileplume's last-slot moves are still possible.
  assert.deepEqual(sections(page('Vileplume', [{id: 'sludgebomb'}]).content), {always: ['sludgebomb', 'gigadrain', 'strengthsap'], could: ['leechseed', 'sleeppowder']});
  // The four-move count: seen moves and moves every remaining set has, without copied moves and Struggle.
  assert.equal(knowsFourMoves([{id: 'roost'}, {id: 'outrage'}], new Set(['dragondance', 'earthquake'])), true);
  assert.equal(knowsFourMoves([{id: 'roost'}, {id: 'outrage'}], new Set(['outrage', 'earthquake'])), false, 'a move counts once');
  assert.equal(knowsFourMoves([{id: 'roost'}, {id: 'outrage'}, {id: 'earthquake'}, {id: 'surf', copied: true}], new Set()), false);
  assert.equal(knowsFourMoves([{id: 'roost'}, {id: 'outrage'}, {id: 'earthquake'}, {id: 'struggle'}], new Set()), false);
  assert.equal(knowsFourMoves(undefined, new Set()), false);
});

// v1.53.0 (Martin, 2026-12-03): the app carries on with a Pokémon the sets data does not know, and says that the data is out of date.
test('the sets data is called out of date for a Pokémon it lacks or lists at another level, and for nothing else', () => {
  const level = snapshot.pokemon.Raichu.level;
  assert.equal(setsOutOfDate(snapshot, 'Raichu', level), null);
  assert.deepEqual(setsOutOfDate(snapshot, 'Newmon', 80), {kind: 'missing', text: 'Newmon is missing'}, 'a Pokémon Showdown added after the snapshot was taken');
  assert.deepEqual(setsOutOfDate(snapshot, 'Raichu', level + 2), {kind: 'level', text: `Raichu is level ${level + 2} in this battle and level ${level} in our data`});
  // Every Pokémon of the snapshot is in date at its own level.
  for (const [name, pokemon] of Object.entries(snapshot.pokemon)) assert.equal(setsOutOfDate(snapshot, name, pokemon.level), null, name);
  // A form the snapshot lists under its species is not missing, and Illusion may lie about a Zoroark's level.
  assert.equal(setsOutOfDate(snapshot, 'Vivillon-Fancy', snapshot.pokemon.Vivillon.level), null);
  assert.notEqual(setsOutOfDate(snapshot, 'Mimikyu-Busted', snapshot.pokemon.Mimikyu.level)?.kind, 'missing');
  assert.equal(setsOutOfDate(snapshot, 'Zoroark', 1), null);
  // Nothing is said without the data or without a name.
  assert.equal(setsOutOfDate(null, 'Raichu', level), null);
  assert.equal(setsOutOfDate(snapshot, '', level), null);
});

test('long move rules stay on one page with the whole text, no footnote and no child menu', () => {
  const description = 'This is an unusually long description of a move and its effects. '.repeat(40).trim();
  const move = {description, power: 80, accuracy: '100%', pp: '16/16', priority: '0', contact: 'No', target: 'User'};
  const cards = movePages(move);
  assert.equal(cards.length, 1);
  assert.ok(cards[0].content.includes(description));
  assert.equal(cards[0].note, '');
  assert.ok(!cards[0].content.includes('<button'));
  assert.equal(movePages({...move, disabled: true})[0].note, 'Currently unavailable.');
});
