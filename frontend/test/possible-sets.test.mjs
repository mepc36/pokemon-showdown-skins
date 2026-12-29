import {Dex} from '@pkmn/dex';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  PossibleSets,
  possibleSets,
  possibleMoves,
  narrowSets,
  certainMoves,
  knowsFourMoves,
  newToSets,
  validateSnapshot,
  percent,
} from '../src/possible-sets.mjs';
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
  data.pokemon.Venusaur.roles = Object.fromEntries(
    definitions.map((r, i) => [
      r.role,
      {
        weight: i ? 0.9999 : 0.0001,
        moves: Object.fromEntries(r.movepool.map(m => [m, 1])),
        abilities: {[r.abilities[0]]: 1},
        teraTypes: {[r.teraTypes[0]]: 1},
        items: {Leftovers: 1},
      },
    ]),
  );
  return {data, rules: {source, pokemon: {venusaur: {level: 84, sets: definitions}}}};
}

test('a unique revealed move identifies its set and fixed Tera without percentages', () => {
  const {data, rules} = inferenceFixture();
  assert.equal(narrowSets(data, 'Venusaur', 84, {}, rules).count, 2);
  const match = narrowSets(data, 'Venusaur', 84, {moves: [{id: 'leechseed'}]}, rules);
  assert.equal(match.identified, true);
  assert.equal(match.role, 'Stall');
  assert.equal(match.teraType, 'Steel');
  assert.deepEqual(
    match.sets[0].roles.map(role => role.name),
    ['Stall'],
  );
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
  const page = rolePages({snapshot}, 'Solgaleo', 74, '', narrowSets(snapshot, 'Solgaleo', 74, {}), {
    certain: certainMoves(snapshot, narrowSets(snapshot, 'Solgaleo', 74, {})),
  })[0].content;
  assert.match(page, /data-move="sunsteelstrike"[^>]*data-revealed="false" data-certain="true" data-candidate="false"/);
  assert.match(page, /data-move="flamecharge"[^>]*data-revealed="false" data-certain="false" data-candidate="true"/);
});

test('one role with multiple Tera options does not invent a fixed Tera', () => {
  const {data, rules} = inferenceFixture();
  rules.pokemon.venusaur.sets[0].teraTypes.push('Water');
  const match = narrowSets(data, 'Venusaur', 84, {moves: [{id: 'leechseed'}]}, rules);
  assert.equal(match.identified, true);
  assert.equal(match.teraType, '');
  assert.deepEqual(Object.keys(match.sets[0].roles[0].teraTypes), ['Steel', 'Water']);
  rules.pokemon.venusaur.sets[1].role = 'Stall';
  const ambiguous = narrowSets(data, 'Venusaur', 84, {moves: [{id: 'sludgebomb'}]}, rules);
  assert.equal(ambiguous.identified, false);
  assert.equal(ambiguous.count, 2);
});

test('only natural moves, original ability and revealed Tera constrain definitions', () => {
  const {data, rules} = inferenceFixture();
  assert.equal(
    narrowSets(
      data,
      'Venusaur',
      84,
      {moves: [{id: 'leechseed', copied: true}, {id: 'struggle'}], ability: 'Overgrow', item: 'Choice Specs'},
      rules,
    ).count,
    2,
  );
  assert.equal(narrowSets(data, 'Venusaur', 84, {baseAbility: 'Chlorophyll'}, rules).role, 'Slow attacker');
  assert.equal(narrowSets(data, 'Venusaur', 84, {teraType: 'Steel'}, rules).role, 'Stall');
  assert.equal(
    narrowSets(data, 'Venusaur', 84, {transformed: true, moves: [{id: 'leechseed'}]}, rules).identified,
    false,
  );
});

test('incompatible reveals or stale definitions retain the full list without certainty', () => {
  const {data, rules} = inferenceFixture();
  const match = narrowSets(data, 'Venusaur', 84, {moves: [{id: 'leechseed'}, {id: 'leafstorm'}]}, rules);
  assert.equal(match.status, 'unmatched');
  assert.equal(match.sets[0].roles.length, 2);
  assert.equal(match.teraType, '');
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
      assert.ok(
        result.sets.some(set => set.roles.some(candidate => candidate.name === role)),
        `${name}: missing ${role}`,
      );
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
  assert.deepEqual(
    possibleSets(snapshot, 'Zacian-Crowned', 64).map(s => s.name),
    ['Zacian-Crowned'],
  );
  assert.deepEqual(
    possibleSets(snapshot, 'Zacian', 64).map(s => s.name),
    ['Zacian-Crowned'],
  );
  assert.equal(possibleSets(snapshot, 'Zacian', 1).length, 2);
  assert.ok(possibleSets(snapshot, 'Raikou', 1)[0].levelMismatch);
  assert.equal(possibleSets(snapshot, 'Gastrodon-East', 80)[0].name, 'Gastrodon');
});

test('a form the generator hands out at random gets its base species sets', () => {
  const forms = {
    'Maushold-Four': 'Maushold',
    'Magearna-Original': 'Magearna',
    'Dudunsparce-Three-Segment': 'Dudunsparce',
    'Polteageist-Antique': 'Polteageist',
    'Sinistcha-Masterpiece': 'Sinistcha',
    'Zarude-Dada': 'Zarude',
    'Basculin-Blue-Striped': 'Basculin',
  };
  for (const [form, base] of Object.entries(forms)) {
    const level = snapshot.pokemon[base].level,
      sets = possibleSets(snapshot, form, level);
    assert.deepEqual(
      sets.map(set => [set.name, set.levelMismatch]),
      [[base, false]],
      form,
    );
    assert.deepEqual(sets, possibleSets(snapshot, base, level), form);
    assert.deepEqual(narrowSets(snapshot, form, level), narrowSets(snapshot, base, level), form);
    assert.notEqual(narrowSets(snapshot, form, level).status, 'unavailable', form);
  }
  // A form outside that list is not guessed.
  assert.deepEqual(possibleSets(snapshot, 'Basculin-White-Striped', snapshot.pokemon.Basculin.level), []);
});

test('malformed metadata, counts and missing role fields are rejected', () => {
  for (const mutate of [
    s => (s.format = 'gen8randombattle'),
    s => (s.source.commit = 'main'),
    s => (s.source.updatedAt = 'yesterday'),
    s => (s.pokemon.Raikou.roles['Fast Support'].weight = 3402),
    s => (s.pokemon.Raikou.roles['Fast Support'].moves.Thunderbolt = -1),
    s => delete s.pokemon.Raikou.roles['Fast Support'].teraTypes,
  ]) {
    const changed = structuredClone(snapshot);
    mutate(changed);
    assert.throws(() => validateSnapshot(changed));
  }
});

test('failed fetch, invalid JSON and malformed snapshot remain recoverable without credentials', async () => {
  for (const fail of [
    async () => {
      throw new Error('offline');
    },
    async () => ({ok: false}),
    async () => ({
      ok: true,
      json: async () => {
        throw new Error('invalid');
      },
    }),
    async () => ({ok: true, json: async () => ({})}),
  ]) {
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
  let resolve,
    calls = 0;
  const store = new PossibleSets({
    fetcher: () => {
      calls++;
      return new Promise(r => (resolve = r));
    },
  });
  const a = store.load(),
    b = store.load();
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
  assert.match(html, /Thunderbolt/);
  assert.match(html, /Electric/);
  assert.doesNotMatch(html, /base PP|2 \/ 24|Power|Accuracy|button|data-nav|data-info-move/);
  const changed = structuredClone(snapshot);
  changed.pokemon.Raikou.roles['<img src=x onerror=alert(1)>'] = changed.pokemon.Raikou.roles['Fast Support'];
  const rendered = rolePages({snapshot: changed}, 'Raikou', 82)
    .map(p => p.content)
    .join('');
  assert.doesNotMatch(rendered, /<img/);
  assert.equal(percent(0), '0% observed');
  assert.equal(percent(0.0001), '<0.1%');
});

test('every sampled Pokémon gets one page with every candidate move listed once, in the two sections', () => {
  for (const [name, pokemon] of Object.entries(snapshot.pokemon)) {
    const pages = rolePages({snapshot}, name, pokemon.level);
    assert.equal(pages.length, 1);
    // v1.52.0: no heading per role any more. v1.54.0: both headings are on every Pokémon's page, on one page.
    const headings = [...pages[0].content.matchAll(/<h3 class="role-heading">([^<]*)/g)].map(match => match[1]);
    assert.equal(headings.join('|'), '✅ Definitely has|❓ Could have', name);
    for (const move of possibleMoves(possibleSets(snapshot, name, pokemon.level))) {
      assert.equal(
        pages[0].content.split(`data-move="${move.id}"`).length - 1,
        1,
        `${name}: ${move.name} is listed exactly once`,
      );
    }
  }
});

// v1.52.0 (Martin, 2026-12-03): one move list in two sections instead of one list per role, and no fifth possible move.
test('the role page sorts moves into "Definitely has" and "Could have", and drops possible moves once four are known', () => {
  // The moves of each section that has any; a section that reads "None" has no list and is left out.
  const sections = content =>
    Object.fromEntries(
      [...content.matchAll(/<div class="role-group" data-section="(\w+)">(.*?)<\/div>/gs)]
        .filter(([, , body]) => body.includes('<ul class="compact-moves">'))
        .map(([, kind, body]) => [kind, [...body.matchAll(/data-move="(\w+)"/g)].map(match => match[1])]),
    );
  const page = (name, moves) => {
    const level = snapshot.pokemon[name].level,
      inference = narrowSets(snapshot, name, level, {moves});
    return rolePages({snapshot}, name, level, '', inference, {
      revealed: new Set(moves.map(move => move.id)),
      certain: certainMoves(snapshot, inference),
      types: Dex.species.get(name).types,
    })[0];
  };
  // Dragonite has three roles that all have Dragon Dance, Earthquake and Outrage; the fourth move is Roost, Iron Head or Tera Blast.
  // Both sections stand in the order of move-order.mjs (v1.101.0; Martin, 2026-12-29): the STAB move Outrage, then
  // Earthquake, then Dragon Dance; Iron Head and Tera Blast before Roost, which heals and so stands in the last group.
  const dragonite = page('Dragonite', []);
  assert.deepEqual(sections(dragonite.content), {
    always: ['outrage', 'earthquake', 'dragondance'],
    could: ['ironhead', 'terablast', 'roost'],
  });
  assert.doesNotMatch(
    dragonite.content,
    /Bulky Setup|Setup Sweeper|Tera Blast user/,
    'no role names in the move lists',
  );
  assert.equal(dragonite.roleLabel, '❓ 3 possible roles');
  assert.equal(dragonite.identified, false);
  assert.match(
    dragonite.content,
    /data-move="outrage"[^>]*data-revealed="false" data-certain="true" data-candidate="false"/,
  );
  assert.match(
    dragonite.content,
    /data-move="roost"[^>]*data-revealed="false" data-certain="false" data-candidate="true"/,
  );
  // Roost is seen: the role is identified, four moves are known, and nothing is left to list as possible.
  const roosted = page('Dragonite', [{id: 'roost'}]);
  assert.deepEqual(sections(roosted.content), {always: ['outrage', 'earthquake', 'dragondance', 'roost']});
  assert.equal(roosted.title, `Dragonite · Lv ${snapshot.pokemon.Dragonite.level} · ✅ Bulky Setup`);
  assert.equal(`${roosted.titleLead}${roosted.roleLabel}`, roosted.title);
  assert.equal(roosted.identified, true);
  assert.match(roosted.content, /data-move="roost"[^>]*data-revealed="true"/);
  // Martin's Vileplume: Sleep Powder, Sludge Bomb, Giga Drain and Strength Sap were out, and Leech Seed was still listed.
  const vileplume = page('Vileplume', [
    {id: 'sleeppowder'},
    {id: 'sludgebomb'},
    {id: 'gigadrain'},
    {id: 'strengthsap'},
  ]);
  // Its two STAB moves stand first, the weaker one before the stronger, then the sleep move, then the healing move.
  assert.deepEqual(sections(vileplume.content), {always: ['gigadrain', 'sludgebomb', 'sleeppowder', 'strengthsap']});
  assert.doesNotMatch(vileplume.content, /leechseed/);
  // v1.54.0 (Martin, 2026-12-04): a section with no move keeps its heading and prints "None" under it.
  const emptySection = (content, kind) =>
    new RegExp(
      `data-section="${kind}"><h3 class="role-heading">[^<]*(<small>[^<]*</small>)?</h3><p class="no-moves">None</p></div>`,
    ).test(content);
  assert.ok(
    emptySection(roosted.content, 'could') && emptySection(vileplume.content, 'could'),
    'four known moves: "Could have" reads None',
  );
  assert.ok(
    !emptySection(roosted.content, 'always') &&
      !emptySection(dragonite.content, 'could') &&
      !emptySection(dragonite.content, 'always'),
  );
  // Mew's three roles share no move, so nothing is known before it moves: "Definitely has" reads None over all 20 possible moves.
  const mew = page('Mew', []);
  assert.ok(
    emptySection(mew.content, 'always') && sections(mew.content).could.length === 20,
    'Mew: "Definitely has" reads None',
  );
  // Before the fourth move is known, both of Vileplume's last-slot moves are still possible.
  assert.deepEqual(sections(page('Vileplume', [{id: 'sludgebomb'}]).content), {
    always: ['gigadrain', 'sludgebomb', 'strengthsap'],
    could: ['sleeppowder', 'leechseed'],
  });
  // The four-move count: seen moves and moves every remaining set has, without copied moves and Struggle.
  assert.equal(knowsFourMoves([{id: 'roost'}, {id: 'outrage'}], new Set(['dragondance', 'earthquake'])), true);
  assert.equal(
    knowsFourMoves([{id: 'roost'}, {id: 'outrage'}], new Set(['outrage', 'earthquake'])),
    false,
    'a move counts once',
  );
  assert.equal(
    knowsFourMoves([{id: 'roost'}, {id: 'outrage'}, {id: 'earthquake'}, {id: 'surf', copied: true}], new Set()),
    false,
  );
  assert.equal(
    knowsFourMoves([{id: 'roost'}, {id: 'outrage'}, {id: 'earthquake'}, {id: 'struggle'}], new Set()),
    false,
  );
  assert.equal(knowsFourMoves(undefined, new Set()), false);
});

// v1.53.0 (Martin, 2026-12-03): the app carries on with a Pokémon the sets data does not know, and says that the data is out of date.
test('a Pokémon is new to the sets data only when the snapshot has none of its species', () => {
  assert.equal(newToSets(snapshot, 'Newmon'), true, 'a Pokémon Showdown added after the snapshot was taken');
  // An old Pokémon newly added to random battles counts too: without Stantler in the snapshot, Stantler is new, and Wyrdeer is not.
  const before = structuredClone(snapshot);
  delete before.pokemon.Stantler;
  assert.equal(newToSets(before, 'Stantler'), true);
  assert.equal(newToSets(before, 'Wyrdeer'), false);
  // No Pokémon of the snapshot is new, at any level: a changed level says nothing.
  for (const name of Object.keys(snapshot.pokemon)) assert.equal(newToSets(snapshot, name), false, name);
  // A form the snapshot lists under its species is not new.
  assert.equal(newToSets(snapshot, 'Vivillon-Fancy'), false);
  assert.equal(newToSets(snapshot, 'Mimikyu-Busted'), false);
  // Nothing is said without the data or without a name.
  assert.equal(newToSets(null, 'Raichu'), false);
  assert.equal(newToSets(snapshot, ''), false);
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

// v1.70.0: what the battle's lines say about an item narrows the roles and their items (item-clues.mjs).
test('item clues take ruled-out items out of the roles and drop a role with no item left', () => {
  const no = (...items) => items.map(item => ({item, has: false, unless: ['klutz']}));
  const items = result => [...new Set(result.sets.flatMap(set => set.roles.flatMap(role => Object.keys(role.items))))];
  const level = name => snapshot.pokemon[name].level;
  // Gengar: a Wallbreaker holds Choice Specs or a Life Orb, a Fast Attacker a Life Orb.
  const gengar = clues =>
    narrowSets(snapshot, 'Gengar', level('Gengar'), {moves: [{id: 'shadowball'}], itemClues: clues});
  assert.deepEqual(items(gengar()).sort(), ['Choice Specs', 'Life Orb']);
  assert.equal(gengar().item, '');
  const free = gengar(no('choiceband', 'choicescarf', 'choicespecs'));
  assert.deepEqual(items(free), ['Life Orb']);
  assert.equal(free.item, 'Life Orb', 'one item is left, so it is known');
  assert.equal(free.count, gengar().count, 'both roles can still hold the Life Orb');
  // Without a Life Orb only the Wallbreaker with Choice Specs is left, so the role is known too.
  const specs = gengar(no('lifeorb'));
  assert.equal(specs.item, 'Choice Specs');
  assert.equal(specs.identified, true);
  assert.equal(specs.role, 'Wallbreaker');
  assert.deepEqual(
    specs.sets.flatMap(set => set.roles.map(role => role.name)),
    ['Wallbreaker'],
  );
  // Tyranitar: a status move rules the Assault Vest out, which leaves the Bulky Support its Leftovers.
  const tyranitar = clues =>
    narrowSets(snapshot, 'Tyranitar', level('Tyranitar'), {moves: [{id: 'thunderwave'}], itemClues: clues});
  assert.deepEqual(items(tyranitar()).sort(), ['Assault Vest', 'Leftovers']);
  assert.equal(tyranitar(no('assaultvest')).item, 'Leftovers');
});

test('a proven item is the only item left, and a role that cannot hold it is dropped', () => {
  const level = snapshot.pokemon.Gengar.level;
  const proven = narrowSets(snapshot, 'Gengar', level, {
    moves: [{id: 'shadowball'}],
    itemClues: [{item: 'choicespecs', has: true, unless: ['klutz']}],
  });
  assert.equal(proven.item, 'Choice Specs');
  assert.equal(proven.role, 'Wallbreaker');
});

test('item clues that fit no role, or that an ability explains, are set aside', () => {
  const level = name => snapshot.pokemon[name].level;
  const all = narrowSets(snapshot, 'Gengar', level('Gengar'), {moves: [{id: 'shadowball'}]});
  // Nothing in the sets data holds Heavy-Duty Boots on Gengar: an Illusion, or data older than the battle.
  const boots = narrowSets(snapshot, 'Gengar', level('Gengar'), {
    moves: [{id: 'shadowball'}],
    itemClues: [{item: 'heavydutyboots', has: true, unless: ['klutz', 'magicguard']}],
  });
  assert.deepEqual(boots, all);
  // Every item ruled out leaves no role, so the clues are set aside whole.
  const none = narrowSets(snapshot, 'Gengar', level('Gengar'), {
    moves: [{id: 'shadowball'}],
    itemClues: ['choicespecs', 'lifeorb'].map(item => ({item, has: false, unless: ['klutz']})),
  });
  assert.deepEqual(none, all);
  // Clefable can have Magic Guard, which takes no Life Orb recoil: the clue does not count until Unaware is shown.
  const lifeOrb = [{item: 'lifeorb', has: false, unless: ['klutz', 'magicguard', 'sheerforce']}];
  const clefable = reveals =>
    narrowSets(snapshot, 'Clefable', level('Clefable'), {moves: [{id: 'moonblast'}], ...reveals});
  assert.equal(clefable({itemClues: lifeOrb}).item, '');
  assert.equal(clefable({itemClues: lifeOrb, baseAbility: 'Unaware'}).item, 'Leftovers');
  assert.equal(clefable({itemClues: lifeOrb, baseAbility: 'Magic Guard'}).item, '');
  // Once the battle has shown the item, or shown it lost, the clues are not read.
  const clues = ['choiceband', 'choicescarf', 'choicespecs'].map(item => ({item, has: false, unless: ['klutz']}));
  for (const shown of [{item: 'Choice Specs'}, {previousItem: 'Choice Specs'}])
    assert.deepEqual(
      narrowSets(snapshot, 'Gengar', level('Gengar'), {moves: [{id: 'shadowball'}], itemClues: clues, ...shown}),
      all,
    );
});
