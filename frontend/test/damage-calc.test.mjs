import test from 'node:test';
import assert from 'node:assert/strict';
import calcPackage from '@smogon/calc';
import {
  damageCalc,
  championsSpread,
  randomSpread,
  randomVariants,
  vgcVariants,
  natureWays,
  STATS,
} from '../src/damage-calc.mjs';

// v1.82.0 (Martin, 2026-12-22): the damage calc view. The numbers are @smogon/calc's; these tests check what the app
// hands it and what it makes of the answer.
const {calcStat} = calcPackage;
const SPECIES = {
  Rillaboom: {types: ['Grass'], baseStats: {hp: 100, atk: 125, def: 90, spa: 60, spd: 70, spe: 85}, weightkg: 90},
  Incineroar: {
    types: ['Fire', 'Dark'],
    baseStats: {hp: 95, atk: 115, def: 90, spa: 80, spd: 90, spe: 60},
    weightkg: 83,
  },
  Garchomp: {
    types: ['Dragon', 'Ground'],
    baseStats: {hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102},
    weightkg: 95,
  },
  Corviknight: {
    types: ['Flying', 'Steel'],
    baseStats: {hp: 98, atk: 87, def: 105, spa: 53, spd: 85, spe: 67},
    weightkg: 75,
  },
  Charizard: {
    types: ['Fire', 'Flying'],
    baseStats: {hp: 78, atk: 84, def: 78, spa: 109, spd: 85, spe: 100},
    weightkg: 90.5,
  },
  'Charizard-Mega-Y': {
    types: ['Fire', 'Flying'],
    baseStats: {hp: 78, atk: 104, def: 78, spa: 159, spd: 115, spe: 100},
    weightkg: 100.5,
  },
};
// The six stats a spread gives a Pokémon, as the server's request would tell them.
const championsStats = (name, nature, points) =>
  Object.fromEntries(
    STATS.map(stat => [stat, calcStat(0, stat, SPECIES[name].baseStats[stat], 31, points[stat] || 0, 50, nature)]),
  );
const randomStats = (name, level, evs = {}, ivs = {}) =>
  Object.fromEntries(
    STATS.map(stat => [
      stat,
      calcStat(9, stat, SPECIES[name].baseStats[stat], ivs[stat] ?? 31, evs[stat] ?? 85, level, 'Serious'),
    ]),
  );
const noField = {doubles: false, own: {}, foe: {}, abilities: []};
const doubles = {doubles: true, own: {}, foe: {}, abilities: [], standing: {own: 2, foe: 2}};
const cells = (data, label) => data.rows.find(row => row.label === label).cells.map(cell => cell.text);

test('a nature is the stat it raises and the stat it lowers', () => {
  assert.deepEqual(natureWays('Adamant'), {plus: 'atk', minus: 'spa'});
  assert.deepEqual(natureWays('Careful'), {plus: 'spd', minus: 'spa'});
  for (const name of ['Hardy', 'Serious', '', 'Brave Bird'])
    assert.deepEqual(natureWays(name), {plus: '', minus: ''}, name);
});

test('your stat points in a VGC battle are worked out from your exact stats and your nature', () => {
  const spread = {hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0};
  const stats = championsStats('Rillaboom', 'Adamant', spread);
  assert.deepEqual(stats, {hp: 207, atk: 194, def: 110, spa: 72, spd: 92, spe: 105});
  assert.deepEqual(championsSpread(SPECIES.Rillaboom.baseStats, stats, 'Adamant'), {
    nature: 'Adamant',
    values: spread,
    exact: true,
  });
  // With no nature kept, the first nature that fits the stats is taken.
  const guessed = championsSpread(SPECIES.Rillaboom.baseStats, stats);
  assert.equal(guessed.exact, true);
  assert.deepEqual(championsStats('Rillaboom', guessed.nature, guessed.values), stats);
  // Every legal spread of every nature comes back as a spread that gives the same six stats.
  for (const nature of ['Jolly', 'Timid', 'Brave', 'Hardy', 'Sassy'])
    for (const points of [{hp: 32, spe: 32, atk: 2}, {hp: 4, atk: 13, def: 9, spa: 17, spd: 11, spe: 12}, {}]) {
      const exact = championsStats('Incineroar', nature, points);
      const found = championsSpread(SPECIES.Incineroar.baseStats, exact, nature);
      assert.equal(found.exact, true);
      assert.deepEqual(
        championsStats('Incineroar', nature, found.values),
        exact,
        `${nature} ${JSON.stringify(points)}`,
      );
      assert.ok(Object.values(found.values).reduce((sum, value) => sum + value, 0) <= 66);
    }
  // A lowered stat can fit two numbers of points; the one that uses all 66 is the team's own.
  const full = {hp: 32, atk: 0, def: 0, spa: 2, spd: 0, spe: 32};
  assert.deepEqual(
    championsSpread(SPECIES.Incineroar.baseStats, championsStats('Incineroar', 'Jolly', full), 'Jolly').values,
    full,
  );
  // A kept nature that the stats do not fit (another team's) gives way to one that does.
  const other = championsSpread(SPECIES.Rillaboom.baseStats, stats, 'Timid');
  assert.equal(other.exact, true);
  assert.deepEqual(championsStats('Rillaboom', other.nature, other.values), stats);
  // Stats no spread gives (a copied form) are said to be inexact.
  assert.deepEqual(championsSpread(SPECIES.Rillaboom.baseStats, {...stats, atk: 999}, 'Adamant'), {
    nature: 'Adamant',
    values: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0},
    exact: false,
  });
});

test('your EVs and IVs in a random battle are worked out from your exact stats', () => {
  const plain = randomSpread(SPECIES.Garchomp.baseStats, 76, randomStats('Garchomp', 76));
  assert.deepEqual(plain, {
    nature: '',
    values: {hp: 85, atk: 85, def: 85, spa: 85, spd: 85, spe: 85},
    ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31},
    exact: true,
  });
  // No physical move: 0 Atk EVs and IVs. Trick Room: 0 Speed. Weak to Stealth Rock: fewer HP EVs.
  const odd = randomSpread(
    SPECIES.Corviknight.baseStats,
    80,
    randomStats('Corviknight', 80, {atk: 0, spe: 0, hp: 77}, {atk: 0, spe: 0}),
  );
  assert.equal(odd.exact, true);
  assert.deepEqual(
    [odd.values.atk, odd.ivs.atk, odd.values.spe, odd.ivs.spe, odd.values.hp, odd.ivs.hp],
    [0, 0, 0, 0, 77, 31],
  );
  assert.equal(randomSpread(SPECIES.Garchomp.baseStats, 76, {...randomStats('Garchomp', 76), def: 5}).exact, false);
});

test("their random battle Pokémon has one variant a role, with the role's spread, items and abilities", () => {
  const roles = [
    {name: 'Bulky Support', items: {Leftovers: 0.5, 'Rocky Helmet': 0.5}, abilities: {Pressure: 1, 'Mirror Armor': 1}},
    {name: 'Bulky Attacker', items: {'Choice Band': 1}, abilities: {Pressure: 1}, evs: {hp: 81, atk: 0}, ivs: {atk: 0}},
  ];
  const variants = randomVariants(roles, {});
  assert.deepEqual(
    variants.map(variant => variant.label),
    ['Bulky Support', 'Bulky Attacker'],
  );
  assert.deepEqual(variants[0].items, ['Leftovers', 'Rocky Helmet']);
  assert.deepEqual(variants[0].abilities, ['Pressure', 'Mirror Armor']);
  assert.deepEqual(variants[0].values, {hp: 85, atk: 85, def: 85, spa: 85, spd: 85, spe: 85});
  assert.deepEqual(variants[1].values, {hp: 81, atk: 0, def: 85, spa: 85, spd: 85, spe: 85});
  assert.deepEqual(variants[1].ivs, {hp: 31, atk: 0, def: 31, spa: 31, spd: 31, spe: 31});
  // What the battle has shown is the only thing tried; a lost item means it holds nothing.
  const shown = randomVariants(roles, {item: 'Leftovers', ability: 'Mirror Armor'});
  assert.deepEqual([shown[1].items, shown[1].abilities], [['Leftovers'], ['Mirror Armor']]);
  assert.deepEqual(randomVariants(roles, {lostItem: true})[0].items, ['']);
  // A Pokémon the sets data does not have gets the generator's plain spread.
  assert.deepEqual(
    randomVariants([], {}).map(variant => [
      variant.label,
      variant.values.hp,
      variant.ivs.hp,
      variant.items,
      variant.abilities,
    ]),
    [['Standard', 85, 31, [''], ['']]],
  );
});

const SETS = [
  {
    label: 'Pivot Support',
    nature: 'Impish',
    points: {hp: 32, atk: 0, def: 0, spa: 0, spd: 11, spe: 23},
    item: 'Sitrus Berry',
    ability: 'Intimidate',
  },
  {
    label: 'Fake Out Pivot',
    nature: 'Careful',
    points: {hp: 32, atk: 0, def: 20, spa: 0, spd: 12, spe: 2},
    item: 'Sitrus Berry',
    ability: 'Intimidate',
  },
];
test("their VGC Pokémon has one variant for each of Smogon's sets, then 0 points and 32 points", () => {
  const closed = vgcVariants(SETS, {});
  assert.deepEqual(
    closed.map(variant => variant.label),
    ['Pivot Support', 'Fake Out Pivot', '0 points', '32 points'],
  );
  // Closed sheets: a set brings its own nature, item and ability.
  assert.deepEqual(
    [closed[0].nature, closed[0].items, closed[0].abilities],
    ['Impish', ['Sitrus Berry'], ['Intimidate']],
  );
  assert.deepEqual([closed[2].bound, closed[3].bound, closed[2].nature], [0, 32, '']);
  // Open sheets: the sheet gives the nature, the item and the ability, so a set changes the stat points alone.
  const open = vgcVariants(SETS, {nature: 'Adamant', item: 'Assault Vest', ability: 'Blaze'});
  for (const variant of open)
    assert.deepEqual([variant.nature, variant.items, variant.abilities], ['Adamant', ['Assault Vest'], ['Blaze']]);
  assert.deepEqual(open[0].values, SETS[0].points);
  // A Pokémon with no set has the two bounds alone.
  assert.deepEqual(
    vgcVariants([], {}).map(variant => variant.label),
    ['0 points', '32 points'],
  );
  assert.deepEqual(vgcVariants(SETS, {lostItem: true})[0].items, ['']);
});

const rillaboom = () => ({
  name: 'Rillaboom',
  level: 50,
  species: SPECIES.Rillaboom,
  ability: 'Grassy Surge',
  item: 'Miracle Seed',
  boosts: {atk: -1},
  hp: {current: 207, max: 207},
  spread: championsSpread(
    SPECIES.Rillaboom.baseStats,
    {hp: 207, atk: 194, def: 110, spa: 72, spd: 92, spe: 105},
    'Adamant',
  ),
});
const incineroar = () => ({name: 'Incineroar', level: 50, species: SPECIES.Incineroar, hp: {percent: 71}});
const grassy = {...doubles, terrain: 'Grassy'};

test('a VGC calc with open sheets: the sets change the stat points, and the two bounds stay legal spreads', () => {
  const answer = damageCalc({
    format: 'vgc',
    own: rillaboom(),
    theirs: incineroar(),
    theirsAttacks: false,
    move: {name: 'Wood Hammer'},
    field: grassy,
    variants: vgcVariants(SETS, {nature: 'Careful', item: 'Sitrus Berry', ability: 'Intimidate'}),
  });
  assert.equal(answer.kind, 'damage');
  assert.deepEqual(
    answer.buttons.map(button => [button.label, button.low, button.high]),
    [
      // Shares of the HP their Incineroar has left, 71% of its full HP (v1.105.0): 52 to 62 damage of 143 HP left
      // for the second set, where the share of its full 202 HP was 25.7 to 30.6.
      ['Pivot Support', 43.3, 51],
      ['Fake Out Pivot', 36.3, 43.3],
      ['0 points', 51.2, 60.3],
      ['32 points', 33.5, 39.8],
    ],
  );
  const fake = answer.buttons[1];
  // The words about the knockout count from the HP their Pokémon has now, 71%.
  assert.deepEqual(fake.kos, ['78.1% chance to 3HKO after Grassy Terrain recovery']);
  assert.deepEqual(fake.lines, [
    '-1 32+ Atk Miracle Seed Rillaboom Wood Hammer vs. 32 HP / 20 Def Incineroar in Grassy Terrain: 52-62 (25.7 - 30.6%) -- 78.1% chance to 3HKO after Grassy Terrain recovery',
  ]);
  // The two tables: the stats the calc reads, the points, and the nature as a "+" and a "−".
  assert.deepEqual([fake.attacker.read, fake.defender.read], [['atk'], ['hp', 'def']]);
  assert.deepEqual(cells(fake.attacker, 'Points'), ['32', '32', '0', '0', '2', '0']);
  assert.deepEqual(cells(fake.attacker, 'Nature'), ['', '+', '', '−', '', '']);
  assert.deepEqual(cells(fake.defender, 'Points'), ['32', '0', '20', '0', '12', '2']);
  assert.deepEqual(cells(fake.defender, 'Nature'), ['', '', '', '−', '+', '']);
  // "0 points" and "32 points" fill only the stats the calc reads: 64 points at most, of 66.
  assert.deepEqual(cells(answer.buttons[2].defender, 'Points'), ['0', '—', '0', '—', '—', '—']);
  assert.deepEqual(cells(answer.buttons[3].defender, 'Points'), ['32', '—', '32', '—', '—', '—']);
  assert.match(answer.buttons[3].lines[0], /vs\. 32 HP \/ 32 Def Incineroar/);
  // With a sheet the nature is known, so both of its halves show on the bounds too.
  assert.deepEqual(cells(answer.buttons[3].defender, 'Nature'), ['', '', '', '−', '+', '']);
});

test('a VGC calc with closed sheets: the bounds take the nature that lowers or raises the stat', () => {
  const answer = damageCalc({
    format: 'vgc',
    own: rillaboom(),
    theirs: incineroar(),
    theirsAttacks: true,
    move: {name: 'Flare Blitz'},
    field: doubles,
    variants: vgcVariants(SETS, {}),
  });
  const [, , least, most] = answer.buttons;
  assert.deepEqual([least.attacker.read, least.defender.read], [['atk'], ['hp', 'def']]);
  assert.match(least.lines[0], /^0- Atk Incineroar Flare Blitz vs\. 32 HP \/ 0 Def Rillaboom/);
  assert.match(most.lines[0], /^32\+ Atk Incineroar Flare Blitz vs\. 32 HP \/ 0 Def Rillaboom/);
  assert.deepEqual(cells(least.attacker, 'Points'), ['—', '0', '—', '—', '—', '—']);
  assert.deepEqual(cells(least.attacker, 'Nature'), ['', '−', '', '', '', '']);
  assert.deepEqual(cells(most.attacker, 'Nature'), ['', '+', '', '', '', '']);
  // The bounds lie outside every set's result: lower than the lowest and higher than the highest.
  for (const button of answer.buttons.slice(0, 2)) assert.ok(least.low < button.low && most.high > button.high);
  // Your own table is the same on every button.
  for (const button of answer.buttons)
    assert.deepEqual(cells(button.defender, 'Points'), ['32', '32', '0', '0', '2', '0']);
  // A set with closed sheets brings its own nature: Impish raises Def and lowers SpA.
  assert.deepEqual(cells(answer.buttons[0].attacker, 'Nature'), ['', '', '+', '−', '', '']);
});

test('a status move has no calc, and a move that does nothing says so with no line', () => {
  const common = {format: 'vgc', own: rillaboom(), theirs: incineroar(), field: doubles, variants: vgcVariants([], {})};
  assert.deepEqual(damageCalc({...common, theirsAttacks: true, move: {name: 'Parting Shot'}}), {kind: 'status'});
  const garchomp = {
    name: 'Garchomp',
    level: 76,
    species: SPECIES.Garchomp,
    ability: 'Rough Skin',
    item: '',
    hp: {current: 100, max: 281},
    spread: randomSpread(SPECIES.Garchomp.baseStats, 76, randomStats('Garchomp', 76)),
  };
  const bird = {name: 'Corviknight', level: 80, species: SPECIES.Corviknight, hp: {percent: 100}};
  const immune = damageCalc({
    format: 'random',
    own: garchomp,
    theirs: bird,
    theirsAttacks: false,
    move: {name: 'Earthquake'},
    field: noField,
    variants: randomVariants([], {}),
  });
  assert.deepEqual(
    immune.buttons.map(button => [button.label, button.low, button.high, button.kos, button.lines]),
    [['Standard', 0, 0, [], []]],
  );
});

test("a random battle calc runs from the lowest to the highest of a role's items and abilities", () => {
  const garchomp = {
    name: 'Garchomp',
    level: 76,
    species: SPECIES.Garchomp,
    ability: 'Rough Skin',
    item: 'Life Orb',
    hp: {current: 281, max: 281},
    spread: randomSpread(SPECIES.Garchomp.baseStats, 76, randomStats('Garchomp', 76)),
  };
  const bird = {name: 'Corviknight', level: 80, species: SPECIES.Corviknight, hp: {percent: 100}};
  const roles = [
    {name: 'Bulky Support', items: {Leftovers: 0.5, 'Rocky Helmet': 0.5}, abilities: {Pressure: 1}},
    {name: 'Bulky Attacker', items: {'Choice Band': 0.5, Leftovers: 0.5}, abilities: {Pressure: 1}, evs: {hp: 81}},
  ];
  const theirs = damageCalc({
    format: 'random',
    own: garchomp,
    theirs: bird,
    theirsAttacks: true,
    move: {name: 'Brave Bird'},
    field: noField,
    variants: randomVariants(roles, {}),
  });
  const [support, attacker] = theirs.buttons;
  // Neither of the first role's items changes Brave Bird, so it has one knockout and one line.
  assert.equal(support.kos.length, 1);
  assert.equal(support.lines.length, 1);
  assert.match(support.lines[0], /^Lvl 80 85 Atk Corviknight Brave Bird vs\. Lvl 76 85 HP \/ 85 Def Garchomp/);
  // The second role can hold a Choice Band: its result runs from Leftovers' lowest roll to the Band's highest.
  assert.equal(attacker.low, support.low);
  assert.ok(attacker.high > support.high);
  assert.equal(attacker.lines.length, 2);
  assert.match(attacker.lines[1], /Choice Band Corviknight Brave Bird/);
  // The tables of a random battle hold EVs and IVs.
  assert.deepEqual(cells(attacker.attacker, 'EVs'), ['81', '85', '85', '85', '85', '85']);
  assert.deepEqual(cells(attacker.attacker, 'IVs'), ['31', '31', '31', '31', '31', '31']);
  assert.deepEqual(cells(attacker.defender, 'EVs'), ['85', '85', '85', '85', '85', '85']);
  assert.deepEqual([attacker.attacker.read, attacker.defender.read], [['atk'], ['hp', 'def']]);
  // Body Press reads the attacker's Defense; Foul Play reads the defender's Attack.
  const press = damageCalc({
    format: 'random',
    own: garchomp,
    theirs: bird,
    theirsAttacks: true,
    move: {name: 'Body Press'},
    field: noField,
    variants: randomVariants([], {}),
  });
  assert.deepEqual([press.buttons[0].attacker.read, press.buttons[0].defender.read], [['def'], ['hp', 'def']]);
  const foul = damageCalc({
    format: 'random',
    own: garchomp,
    theirs: bird,
    theirsAttacks: true,
    move: {name: 'Foul Play'},
    field: noField,
    variants: randomVariants([], {}),
  });
  assert.deepEqual([foul.buttons[0].attacker.read, foul.buttons[0].defender.read], [[], ['hp', 'atk', 'def']]);
});

test('the board counts: HP, boosts, a status, weather, a screen, and a spread move with one Pokémon to hit', () => {
  const calc = (own, theirs, field, move = 'Wood Hammer', theirsAttacks = false) =>
    damageCalc({
      format: 'vgc',
      own,
      theirs,
      theirsAttacks,
      move: {name: move},
      field,
      variants: vgcVariants([], {nature: 'Careful'}),
    }).buttons[0];
  const plain = calc({...rillaboom(), boosts: {}}, incineroar(), doubles);
  // A boost, a burn and a screen each change the damage.
  assert.ok(calc({...rillaboom(), boosts: {atk: 1}}, incineroar(), doubles).high > plain.high);
  assert.ok(calc({...rillaboom(), boosts: {}, status: 'brn'}, incineroar(), doubles).high < plain.high);
  assert.ok(calc({...rillaboom(), boosts: {}}, incineroar(), {...doubles, foe: {reflect: true}}).high < plain.high);
  assert.ok(calc({...rillaboom(), boosts: {}}, incineroar(), {...doubles, terrain: 'Grassy'}).high > plain.high);
  // Rain weakens their Flare Blitz.
  const blitz = calc(rillaboom(), incineroar(), doubles, 'Flare Blitz', true);
  assert.ok(calc(rillaboom(), incineroar(), {...doubles, weather: 'Rain'}, 'Flare Blitz', true).high < blitz.high);
  // The damage is a share of the HP that is left (v1.105.0), and the knockout counts from the same HP: the same hit
  // is 71/30 times as large a share of a Pokémon with 30% left as of one with 71% left, which `plain` has.
  const hurt = calc({...rillaboom(), boosts: {}}, {...incineroar(), hp: {percent: 30}}, doubles);
  assert.ok(hurt.low > plain.low * 2.3 && hurt.low < plain.low * 2.45, `${hurt.low} against ${plain.low}`);
  assert.ok(hurt.high > plain.high * 2.3 && hurt.high < plain.high * 2.45, `${hurt.high} against ${plain.high}`);
  assert.ok(hurt.high >= 100);
  assert.match(hurt.kos[0], /OHKO/);
  // Earthquake hits every other Pokémon in doubles, at three quarters. With one Pokémon left to hit it is at full.
  const garchomp = {
    name: 'Garchomp',
    level: 50,
    species: SPECIES.Garchomp,
    ability: 'Rough Skin',
    item: '',
    hp: {current: 183, max: 183},
    spread: championsSpread(
      SPECIES.Garchomp.baseStats,
      championsStats('Garchomp', 'Jolly', {atk: 32, spe: 32}),
      'Jolly',
    ),
  };
  const spread = calc(garchomp, incineroar(), doubles, 'Earthquake');
  const alone = calc(garchomp, incineroar(), {...doubles, standing: {own: 1, foe: 1}}, 'Earthquake');
  assert.ok(alone.high > spread.high);
  const singles = damageCalc({
    format: 'vgc',
    own: garchomp,
    theirs: incineroar(),
    theirsAttacks: false,
    move: {name: 'Earthquake'},
    field: {...noField},
    variants: vgcVariants([], {nature: 'Careful'}),
  }).buttons[0];
  assert.deepEqual([alone.low, alone.high], [singles.low, singles.high]);
  // Their partner still standing keeps the spread cut for a move that only hits their side.
  const slide = calc(garchomp, incineroar(), {...doubles, standing: {own: 1, foe: 2}}, 'Rock Slide');
  assert.ok(slide.high < calc(garchomp, incineroar(), {...doubles, standing: {own: 2, foe: 1}}, 'Rock Slide').high);
});

test('a Pokémon the package does not know is calculated from the app’s own data, and so is a Mega before it Mega Evolves', () => {
  const stranger = {
    name: 'Brandnewmon',
    level: 50,
    species: {types: ['Fire'], baseStats: {hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100}, weightkg: 50},
    hp: {percent: 100},
  };
  const known = damageCalc({
    format: 'vgc',
    own: rillaboom(),
    theirs: stranger,
    theirsAttacks: false,
    move: {name: 'Wood Hammer'},
    field: doubles,
    variants: vgcVariants([], {nature: 'Hardy'}),
  });
  assert.match(known.buttons[0].lines[0], /vs\. 0 HP \/ 0 Def Brandnewmon/);
  assert.ok(known.buttons[0].high > 0);
  // A move the package does not know is a plain move of the power, type and category the app gives it.
  const move = damageCalc({
    format: 'vgc',
    own: rillaboom(),
    theirs: stranger,
    theirsAttacks: false,
    move: {name: 'Brandnewmove', basePower: 120, type: 'Grass', category: 'Physical'},
    field: doubles,
    variants: vgcVariants([], {nature: 'Hardy'}),
  });
  assert.deepEqual([move.buttons[0].low, move.buttons[0].high], [known.buttons[0].low, known.buttons[0].high]);
  // What Pokémon Champions changes about a move is written over the package's own copy when the two disagree.
  const weaker = damageCalc({
    format: 'vgc',
    own: rillaboom(),
    theirs: stranger,
    theirsAttacks: false,
    move: {name: 'Wood Hammer', changes: {basePower: 60}},
    field: doubles,
    variants: vgcVariants([], {nature: 'Hardy'}),
  });
  assert.ok(weaker.buttons[0].high < known.buttons[0].high);
  // Their Charizard that holds Charizardite Y is calculated as Mega Charizard Y: a variant's `form`.
  const charizard = {name: 'Charizard', level: 50, species: SPECIES.Charizard, hp: {percent: 100}};
  const variants = vgcVariants([], {nature: 'Timid', item: 'Charizardite Y', ability: 'Blaze'});
  const base = damageCalc({
    format: 'vgc',
    own: rillaboom(),
    theirs: charizard,
    theirsAttacks: true,
    move: {name: 'Heat Wave'},
    field: doubles,
    variants,
  });
  const mega = damageCalc({
    format: 'vgc',
    own: rillaboom(),
    theirs: charizard,
    theirsAttacks: true,
    move: {name: 'Heat Wave'},
    field: doubles,
    variants: variants.map(variant => ({
      ...variant,
      form: {name: 'Charizard-Mega-Y', species: SPECIES['Charizard-Mega-Y'], types: []},
      abilities: ['Drought'],
    })),
  });
  assert.match(mega.buttons[1].lines[0], /Charizard-Mega-Y Heat Wave/);
  assert.ok(mega.buttons[1].high > base.buttons[1].high);
});
