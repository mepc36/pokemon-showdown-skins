import test from 'node:test';
import assert from 'node:assert/strict';
import {itemClues} from '../src/item-clues.mjs';

// Your side is p1, theirs p2. Every battle below starts with both leads out and turn 1.
const leads = (own = 'Blissey, L85, F', theirs = 'Gengar, L81, M') => [
  `|switch|p1a: ${own.split(',')[0]}|${own}|300/300`,
  `|switch|p2a: ${theirs.split(',')[0]}|${theirs}|100/100`,
  '|turn|1',
];
const endOfTurn = (turn, ...lines) => ['|', ...lines, '|upkeep', `|turn|${turn}`];
const found = (lines, options = {}) => itemClues(lines, {theirs: 'p2', ...options});
// The clues of one of their Pokémon as "item: yes" or "item: no", sorted. Nearly every Pokémon that comes in gets
// "airballoon: no", so that clue is left out here and read by `balloon` in its own test.
const about = (lines, name, options) =>
  (found(lines, options).get(`p2: ${name}`) || [])
    .filter(clue => clue.item !== 'airballoon')
    .map(clue => `${clue.item}: ${clue.has ? 'yes' : 'no'}`)
    .sort();
const balloon = (lines, name) =>
  (found(lines).get(`p2: ${name}`) || []).filter(clue => clue.item === 'airballoon').map(clue => clue.has);
const unless = (lines, name, item, options) =>
  found(lines, options)
    .get(`p2: ${name}`)
    ?.find(clue => clue.item === item)?.unless;
const NO_CHOICE = ['choiceband: no', 'choicescarf: no', 'choicespecs: no'];

test('two different moves in one stay on the field rule every Choice item out', () => {
  const ball = '|move|p2a: Gengar|Shadow Ball|p1a: Blissey',
    wave = '|move|p2a: Gengar|Sludge Wave|p1a: Blissey';
  assert.deepEqual(about([...leads(), ball], 'Gengar'), [], 'one move says nothing');
  assert.deepEqual(about([...leads(), ball, '|turn|2', ball], 'Gengar'), [], 'the same move twice says nothing');
  assert.deepEqual(about([...leads(), ball, '|turn|2', wave], 'Gengar'), NO_CHOICE);
  assert.deepEqual(unless([...leads(), ball, '|turn|2', wave], 'Gengar', 'choicescarf'), ['klutz']);
  // A switch ends a Choice lock, so two moves across a switch prove nothing.
  const away = '|switch|p2a: Tauros|Tauros, L81, M|100/100',
    back = '|switch|p2a: Gengar|Gengar, L81, M|100/100';
  assert.deepEqual(about([...leads(), ball, '|turn|2', away, '|turn|3', back, '|turn|4', wave], 'Gengar'), []);
  // The clue stays with the Pokémon after it leaves the field.
  assert.deepEqual(about([...leads(), ball, '|turn|2', wave, '|turn|3', away], 'Gengar'), NO_CHOICE);
});

test('a move the Pokémon did not choose is not read as its choice', () => {
  const ball = '|move|p2a: Gengar|Shadow Ball|p1a: Blissey';
  for (const forced of [
    '|move|p2a: Gengar|Sludge Wave|p1a: Blissey|[from] move: Sleep Talk',
    '|move|p2a: Gengar|Quiver Dance|p2a: Gengar|[from] ability: Dancer',
    '|move|p2a: Gengar|Stealth Rock|p1a: Blissey|[from] ability: Magic Bounce',
    '|move|p2a: Gengar|Struggle|p1a: Blissey',
  ])
    assert.deepEqual(about([...leads(), ball, '|turn|2', forced], 'Gengar'), [], forced);
  // Its own move going on is the same move.
  const outrage = '|move|p2a: Gengar|Outrage|p1a: Blissey';
  assert.deepEqual(about([...leads(), outrage, '|turn|2', `${outrage}|[from]lockedmove`], 'Gengar'), []);
  // A Choice-locked Pokémon made to dance by Dancer writes the move's line and fails. A simulated battle showed this.
  const dance = [
    '|-activate|p2a: Gengar|ability: Dancer',
    '|move|p2a: Gengar|Quiver Dance||[still]',
    '|-fail|p2a: Gengar',
  ];
  assert.deepEqual(about([...leads(), ball, ...dance], 'Gengar'), []);
});

test('Transform ends a Choice lock, so a move after it is the first of a new moveset', () => {
  // A Choice Scarf Ditto in a simulated battle: locked into Transform, then free once Transform had left its moves.
  const lines = [
    ...leads('Hawlucha, L86, M', 'Ditto, L87'),
    '|move|p2a: Ditto|Transform|p1a: Hawlucha',
    '|-transform|p2a: Ditto|p1a: Hawlucha',
    '|turn|2',
    '|move|p2a: Ditto|Close Combat|p1a: Hawlucha',
  ];
  // Transform is a status move, so the Assault Vest is ruled out. No Choice item is.
  assert.deepEqual(about(lines, 'Ditto'), ['assaultvest: no']);
  assert.deepEqual(about([...lines, '|turn|3', '|move|p2a: Ditto|Brave Bird|p1a: Hawlucha'], 'Ditto'), [
    'assaultvest: no',
    ...NO_CHOICE,
  ]);
});

test('a status move it chose rules the Assault Vest out', () => {
  const wisp = '|move|p2a: Gengar|Will-O-Wisp|p1a: Blissey';
  assert.deepEqual(about([...leads(), wisp], 'Gengar'), ['assaultvest: no']);
  assert.deepEqual(about([...leads(), `${wisp}|[from] ability: Magic Bounce`], 'Gengar'), []);
  assert.deepEqual(about([...leads(), '|move|p2a: Gengar|Shadow Ball|p1a: Blissey'], 'Gengar'), []);
});

test('Magic Room switches items off, so no line is read while it is up', () => {
  const ball = '|move|p2a: Gengar|Shadow Ball|p1a: Blissey',
    wisp = '|move|p2a: Gengar|Will-O-Wisp|p1a: Blissey';
  assert.deepEqual(about([...leads(), '|-fieldstart|move: Magic Room', ball, '|turn|2', wisp], 'Gengar'), []);
  assert.deepEqual(
    about(
      [...leads(), '|-fieldstart|move: Magic Room', ball, '|-fieldend|move: Magic Room', '|turn|2', wisp],
      'Gengar',
    ),
    ['assaultvest: no'],
  );
});

test('the end of a turn below full HP with no heal rules Leftovers out', () => {
  const hit = ['|move|p1a: Blissey|Seismic Toss|p2a: Gengar', '|-damage|p2a: Gengar|60/100'];
  assert.deepEqual(about([...leads(), ...endOfTurn(2)], 'Gengar'), [], 'at full HP Leftovers heals nothing');
  // Gengar is a Poison type, and Black Sludge heals one as Leftovers does.
  assert.deepEqual(about([...leads(), ...hit, ...endOfTurn(2)], 'Gengar'), ['blacksludge: no', 'leftovers: no']);
  assert.deepEqual(
    about(
      [
        ...leads('Blissey, L85, F', 'Tauros, L81, M'),
        ...hit.map(line => line.replaceAll('Gengar', 'Tauros')),
        ...endOfTurn(2),
      ],
      'Tauros',
    ),
    ['leftovers: no'],
  );
  // The heal came.
  const heal = '|-heal|p2a: Gengar|66/100|[from] item: Leftovers';
  assert.deepEqual(about([...leads(), ...hit, ...endOfTurn(2, heal)], 'Gengar'), []);
  // The turn has not ended yet: nothing is missing so far.
  assert.deepEqual(about([...leads(), ...hit, '|'], 'Gengar'), []);
  // The empty line that starts a new part of a turn is followed by the time, and is not the end of the turn.
  assert.deepEqual(about([...leads(), ...hit, '|', '|t:|1797622117', '|upkeep'], 'Gengar'), []);
  // It fainted, so nothing was left to heal.
  assert.deepEqual(about([...leads(), ...hit, '|faint|p2a: Gengar', ...endOfTurn(2)], 'Gengar'), []);
});

test('Heal Block and a heal to full HP explain a missing Leftovers heal', () => {
  const hit = ['|move|p1a: Blissey|Seismic Toss|p2a: Gengar', '|-damage|p2a: Gengar|60/100'];
  const block = '|-start|p2a: Gengar|move: Heal Block';
  assert.deepEqual(about([...leads(), ...hit, block, ...endOfTurn(2)], 'Gengar'), []);
  // Heal Block ends later in the end of a turn than Leftovers heals. Simulated battles showed this order.
  assert.deepEqual(
    about([...leads(), ...hit, block, ...endOfTurn(2, '|-end|p2a: Gengar|move: Heal Block')], 'Gengar'),
    [],
  );
  // Wish filled it up before Leftovers' place in the end of the turn.
  const wish = '|-heal|p2a: Gengar|100/100|[from] move: Wish|[wisher] Blissey';
  assert.deepEqual(about([...leads(), ...hit, ...endOfTurn(2, wish)], 'Gengar'), []);
});

test('an attack that hurt your Pokémon and cost nothing rules the Life Orb out', () => {
  const ball = '|move|p2a: Gengar|Shadow Ball|p1a: Blissey',
    hurt = '|-damage|p1a: Blissey|200/300',
    recoil = '|-damage|p2a: Gengar|91/100|[from] item: Life Orb';
  assert.deepEqual(about([...leads(), ball, hurt, '|turn|2'], 'Gengar'), ['lifeorb: no']);
  assert.deepEqual(unless([...leads(), ball, hurt, '|turn|2'], 'Gengar', 'lifeorb'), [
    'klutz',
    'magicguard',
    'sheerforce',
  ]);
  assert.deepEqual(about([...leads(), ball, hurt, recoil, '|turn|2'], 'Gengar'), []);
  // The lines of the move have not all been played yet: the recoil may still come.
  assert.deepEqual(about([...leads(), ball, hurt], 'Gengar'), []);
  // No damage to your Pokémon itself: a miss, an immunity, a Substitute.
  assert.deepEqual(about([...leads(), ball, '|-immune|p1a: Blissey', '|turn|2'], 'Gengar'), []);
  assert.deepEqual(
    about([...leads(), ball, '|-activate|p1a: Blissey|move: Substitute|[damage]', '|turn|2'], 'Gengar'),
    [],
  );
  // A Red Card forces the attacker out before the recoil.
  const card = ['|-enditem|p1a: Blissey|Red Card|[of] p2a: Gengar', '|drag|p2a: Tauros|Tauros, L81, M|100/100'];
  assert.deepEqual(about([...leads(), ball, hurt, ...card], 'Gengar'), []);
  // The attacker fainted (Rocky Helmet, Rough Skin) before the recoil.
  assert.deepEqual(about([...leads(), ball, hurt, '|faint|p2a: Gengar', '|turn|2'], 'Gengar'), []);
  // Your own Illusion ending in the middle of the move does not hide the recoil. A simulated battle showed this.
  const ends = ['|replace|p1a: Zoroark|Zoroark, L83, F', '|-end|p1a: Zoroark|Illusion'];
  assert.deepEqual(about([...leads(), ball, hurt, ...ends, recoil, '|turn|2'], 'Gengar'), []);
});

test('a contact move that hurt their Pokémon and cost nothing rules the Rocky Helmet out', () => {
  const start = leads('Tauros, L81, M', 'Garchomp, L74, M'),
    slam = '|move|p1a: Tauros|Body Slam|p2a: Garchomp',
    hurt = '|-damage|p2a: Garchomp|70/100',
    helmet = '|-damage|p1a: Tauros|250/300|[from] item: Rocky Helmet|[of] p2a: Garchomp';
  const own = facts => ({own: () => facts});
  const plain = own({ability: 'Intimidate', item: 'Life Orb'});
  assert.deepEqual(about([...start, slam, hurt, '|turn|2'], 'Garchomp', plain), ['rockyhelmet: no']);
  assert.deepEqual(about([...start, slam, hurt, helmet, '|turn|2'], 'Garchomp', plain), []);
  assert.deepEqual(about([...start, slam, hurt, '|turn|2'], 'Garchomp'), [], 'nothing is known about your Pokémon');
  // A move without contact, a Substitute in the way, and what keeps your Pokémon from the helmet.
  assert.deepEqual(
    about([...start, '|move|p1a: Tauros|Earthquake|p2a: Garchomp', hurt, '|turn|2'], 'Garchomp', plain),
    [],
  );
  assert.deepEqual(
    about([...start, slam, '|-activate|p2a: Garchomp|move: Substitute|[damage]', '|turn|2'], 'Garchomp', plain),
    [],
  );
  for (const facts of [
    {ability: 'Long Reach', item: ''},
    {ability: 'Magic Guard', item: ''},
    {ability: 'Intimidate', item: 'Protective Pads'},
  ])
    assert.deepEqual(about([...start, slam, hurt, '|turn|2'], 'Garchomp', own(facts)), [], JSON.stringify(facts));
  // Protective Pads your Pokémon lost later still kept it from the helmet then.
  const lost = '|-enditem|p1a: Tauros|Protective Pads|[from] move: Knock Off|[of] p2a: Garchomp';
  assert.deepEqual(
    about([...start, slam, hurt, '|turn|2', lost], 'Garchomp', own({ability: 'Intimidate', item: ''})),
    [],
  );
  // A Punching Glove takes the contact out of a punch only.
  const glove = own({ability: 'Intimidate', item: 'Punching Glove'});
  assert.deepEqual(
    about([...start, '|move|p1a: Tauros|Ice Punch|p2a: Garchomp', hurt, '|turn|2'], 'Garchomp', glove),
    [],
  );
  assert.deepEqual(about([...start, slam, hurt, '|turn|2'], 'Garchomp', glove), ['rockyhelmet: no']);
});

test('coming in onto hazards with no damage proves Heavy-Duty Boots', () => {
  const rocks = '|-sidestart|p2: Foe|move: Stealth Rock',
    spikes = '|-sidestart|p2: Foe|Spikes',
    tauros = '|switch|p2a: Tauros|Tauros, L81, M|100/100',
    bird = '|switch|p2a: Talonflame|Talonflame, L84, F|100/100';
  assert.deepEqual(about([...leads(), rocks, '|turn|2', tauros, '|turn|3'], 'Tauros'), ['heavydutyboots: yes']);
  assert.deepEqual(unless([...leads(), rocks, '|turn|2', tauros, '|turn|3'], 'Tauros', 'heavydutyboots'), [
    'klutz',
    'magicguard',
  ]);
  const hurt = '|-damage|p2a: Tauros|88/100|[from] Stealth Rock';
  assert.deepEqual(about([...leads(), rocks, '|turn|2', tauros, hurt, '|turn|3'], 'Tauros'), []);
  assert.deepEqual(about([...leads(), rocks, '|turn|2', tauros], 'Tauros'), [], 'the damage line may still come');
  assert.deepEqual(about([...leads(), '|turn|2', tauros, '|turn|3'], 'Tauros'), [], 'no hazards');
  // The battle ended as it came in, before the rocks could hurt it. A simulated battle showed this.
  assert.deepEqual(about([...leads(), rocks, '|turn|2', tauros, '|faint|p1a: Blissey', '|', '|win|Foe'], 'Tauros'), []);
  // The rocks are gone again.
  const spin = '|-sideend|p2: Foe|Stealth Rock|[from] move: Rapid Spin|[of] p2a: Gengar';
  assert.deepEqual(about([...leads(), rocks, spin, '|turn|2', tauros, '|turn|3'], 'Tauros'), []);
  // Hazards on your own side say nothing about them.
  assert.deepEqual(
    about([...leads(), '|-sidestart|p1: Own|move: Stealth Rock', '|turn|2', tauros, '|turn|3'], 'Tauros'),
    [],
  );
  // Court Change moves them over.
  assert.deepEqual(
    about(
      [...leads(), '|-sidestart|p1: Own|move: Stealth Rock', '|-swapsideconditions', '|turn|2', tauros, '|turn|3'],
      'Tauros',
    ),
    ['heavydutyboots: yes'],
  );
  // Spikes hurt only a Pokémon on the ground: Levitate explains no damage, and a Flying type is not read at all.
  assert.deepEqual(unless([...leads(), spikes, '|turn|2', tauros, '|turn|3'], 'Tauros', 'heavydutyboots'), [
    'klutz',
    'magicguard',
    'levitate',
  ]);
  assert.deepEqual(about([...leads(), spikes, '|turn|2', bird, '|turn|3'], 'Talonflame'), []);
  assert.deepEqual(about([...leads(), rocks, '|turn|2', bird, '|turn|3'], 'Talonflame'), ['heavydutyboots: yes']);
  // Toxic Spikes and Sticky Web are not read.
  assert.deepEqual(
    about([...leads(), '|-sidestart|p2: Foe|move: Toxic Spikes', '|turn|2', tauros, '|turn|3'], 'Tauros'),
    [],
  );
  // An Air Balloon is announced as it comes in: the item is then known, and no clue is kept.
  const balloon = '|-item|p2a: Tauros|Air Balloon';
  assert.deepEqual(about([...leads(), spikes, '|turn|2', tauros, balloon, '|turn|3'], 'Tauros'), []);
});

test('moving first while slower without a Scarf proves the Choice Scarf', () => {
  const start = leads('Tauros, L81, M', 'Garchomp, L74, M'),
    quake = '|move|p2a: Garchomp|Earthquake|p1a: Tauros',
    slam = '|move|p1a: Tauros|Body Slam|p2a: Garchomp';
  const own = {own: () => ({ability: 'Intimidate', item: 'Life Orb'})};
  const at = start.length; // the place of their move line
  const speeds = seen => ({...own, speeds: line => (line === at ? seen : null)});
  const faster = {own: 250, theirs: 200, trickRoom: false};
  assert.deepEqual(about([...start, quake, slam], 'Garchomp', speeds(faster)), ['choicescarf: yes']);
  assert.deepEqual(unless([...start, quake, slam], 'Garchomp', 'choicescarf', speeds(faster)), ['klutz']);
  assert.deepEqual(about([...start, quake, slam], 'Garchomp', own), [], 'no Speeds were noted for the line');
  assert.deepEqual(about([...start, quake, slam], 'Garchomp', speeds({...faster, own: 200})), [], 'a Speed tie');
  assert.deepEqual(
    about([...start, quake, slam], 'Garchomp', speeds({...faster, own: 150})),
    [],
    'they are faster anyway',
  );
  assert.deepEqual(about([...start, quake, slam], 'Garchomp', speeds({...faster, trickRoom: true})), []);
  assert.deepEqual(about([...start, slam, quake], 'Garchomp', speeds(faster)), [], 'your Pokémon moved first');
  assert.deepEqual(about([...start, quake], 'Garchomp', speeds(faster)), [], 'your Pokémon has not moved');
  // A different priority decides the order before Speed does.
  const quick = '|move|p2a: Garchomp|Extreme Speed|p1a: Tauros';
  assert.deepEqual(about([...start, quick, slam], 'Garchomp', speeds(faster)), []);
  // What is announced before the move and puts it first.
  for (const first of ['|-activate|p2a: Garchomp|item: Quick Claw', '|-activate|p2a: Garchomp|ability: Quick Draw'])
    assert.deepEqual(about([...start, first, quake, slam], 'Garchomp', {...own, speeds: () => faster}), [], first);
  // A switch on either side comes before every move, so the turn's order says nothing.
  const away = '|switch|p1a: Blissey|Blissey, L85, F|300/300';
  assert.deepEqual(about([...start, away, quake], 'Garchomp', {...own, speeds: () => faster}), []);
  // Your own Pokémon moves late for a reason of its own.
  for (const facts of [
    {ability: 'Stall', item: ''},
    {ability: 'Mycelium Might', item: ''},
    {ability: 'Intimidate', item: 'Lagging Tail'},
  ])
    assert.deepEqual(about([...start, quake, slam], 'Garchomp', {...speeds(faster), own: () => facts}), []);
  // An ability of theirs that raises the move's priority explains it: the clue says so. Roost is a status move
  // (Prankster), of the Flying type (Gale Wings), and heals (Triage).
  const roost = '|move|p2a: Garchomp|Roost|p2a: Garchomp',
    dance = '|move|p1a: Tauros|Swords Dance|p1a: Tauros';
  assert.deepEqual(unless([...start, roost, dance], 'Garchomp', 'choicescarf', speeds(faster)), [
    'klutz',
    'prankster',
    'galewings',
    'triage',
  ]);
});

test('an item the log shows changing hands ends the clues, which are about the item before', () => {
  const ball = '|move|p2a: Gengar|Shadow Ball|p1a: Blissey',
    wave = '|move|p2a: Gengar|Sludge Wave|p1a: Blissey',
    two = [...leads(), ball, '|turn|2', wave];
  assert.deepEqual(about(two, 'Gengar'), NO_CHOICE);
  for (const change of [
    '|-item|p2a: Gengar|Choice Scarf|[from] move: Trick',
    '|-enditem|p2a: Gengar|Life Orb|[from] move: Knock Off|[of] p1a: Blissey',
    // A stolen item's line names the thief first.
    '|-item|p1a: Blissey|Life Orb|[from] move: Thief|[of] p2a: Gengar',
  ])
    assert.deepEqual(about([...two, change], 'Gengar'), [], change);
  // After a Choice item is handed over, the next move is the first one under it.
  const trick = '|-item|p2a: Gengar|Choice Scarf|[from] move: Trick';
  assert.deepEqual(about([...two, '|turn|3', trick, '|turn|4', ball], 'Gengar'), []);
  // Pickpocket handed a Weavile an Assault Vest in a simulated battle, and it went on to use the Swords Dance it had chosen.
  const vest = [
    ...leads('Mienshao, L86, M', 'Weavile, L79, F'),
    '|move|p1a: Mienshao|Knock Off|p2a: Weavile',
    '|-damage|p2a: Weavile|44/100',
    '|-enditem|p2a: Weavile|Heavy-Duty Boots|[from] move: Knock Off|[of] p1a: Mienshao',
    '|-item|p2a: Weavile|Assault Vest|[from] ability: Pickpocket|[of] p1a: Mienshao',
    '|move|p2a: Weavile|Swords Dance|p2a: Weavile',
  ];
  assert.deepEqual(about(vest, 'Weavile'), []);
});

test('no clue is kept for a Pokémon their Zoroark has been seen disguised as', () => {
  // Zoroark came in looking like Tauros and used two moves.
  const disguised = [
    ...leads('Blissey, L85, F', 'Tauros, L81, M'),
    '|move|p2a: Tauros|Sludge Bomb|p1a: Blissey',
    '|turn|2',
    '|move|p2a: Tauros|Flamethrower|p1a: Blissey',
  ];
  assert.deepEqual(about(disguised, 'Tauros'), NO_CHOICE, 'nothing tells the two apart before the Illusion ends');
  const ended = [...disguised, '|replace|p2a: Zoroark|Zoroark, L84, F', '|-end|p2a: Zoroark|Illusion'];
  assert.deepEqual(about(ended, 'Tauros'), []);
  // The next Pokémon that looks like Tauros can be Zoroark again.
  const again = [
    ...ended,
    '|turn|3',
    '|switch|p2a: Tauros|Tauros, L81, M|100/100',
    '|move|p2a: Tauros|Body Slam|p1a: Blissey',
    '|turn|4',
    '|move|p2a: Tauros|Earthquake|p1a: Blissey',
  ];
  assert.deepEqual(about(again, 'Tauros'), []);
  // Once Zoroark has fainted, Tauros is itself.
  const gone = [
    ...ended,
    '|faint|p2a: Zoroark',
    '|switch|p2a: Tauros|Tauros, L81, M|100/100',
    '|turn|3',
    '|move|p2a: Tauros|Body Slam|p1a: Blissey',
    '|turn|4',
    '|move|p2a: Tauros|Earthquake|p1a: Blissey',
  ];
  assert.deepEqual(about(gone, 'Tauros'), NO_CHOICE);
});

test('their side can be either player', () => {
  const lines = [
    '|switch|p2a: Blissey|Blissey, L85, F|300/300',
    '|switch|p1a: Gengar|Gengar, L81, M|100/100',
    '|turn|1',
    '|move|p1a: Gengar|Will-O-Wisp|p2a: Blissey',
  ];
  assert.deepEqual(
    (itemClues(lines, {theirs: 'p1'}).get('p1: Gengar') || []).map(clue => clue.item),
    ['airballoon', 'assaultvest'],
  );
  // With the sides the other way round, Gengar's status move says nothing about Blissey.
  assert.deepEqual(
    [...itemClues(lines, {theirs: 'p2'})].map(([ident, clues]) => [ident, clues.map(clue => clue.item)]),
    [['p2: Blissey', ['airballoon']]],
  );
});

test('coming in with no line about an Air Balloon rules the Air Balloon out', () => {
  const heatran = 'Heatran, L79, M';
  // Nothing is said while the lines that follow the switch can still come.
  assert.deepEqual(balloon(leads('Blissey, L85, F', heatran).slice(0, 2), 'Heatran'), []);
  assert.deepEqual(balloon(leads('Blissey, L85, F', heatran), 'Heatran'), [false]);
  assert.deepEqual(unless(leads('Blissey, L85, F', heatran), 'Heatran', 'airballoon'), ['klutz']);
  // The balloon's own line: the log names the item, so no clue is kept.
  const floats = '|-item|p2a: Heatran|Air Balloon';
  assert.deepEqual(balloon([...leads('Blissey, L85, F', heatran).slice(0, 2), floats, '|turn|1'], 'Heatran'), []);
  // Two Pokémon that come in together write both switch lines first: theirs before yours, the balloon's line after.
  assert.deepEqual(
    balloon(
      [
        '|switch|p2a: Heatran|Heatran, L79, M|100/100',
        '|switch|p1a: Blissey|Blissey, L85, F|300/300',
        floats,
        '|turn|1',
      ],
      'Heatran',
    ),
    [],
  );
  // A switch in the middle of a turn is read when the next move starts.
  const comesIn = '|switch|p2a: Heatran|Heatran, L79, M|100/100',
    yourMove = '|move|p1a: Blissey|Seismic Toss|p2a: Heatran';
  assert.deepEqual(balloon([...leads(), comesIn], 'Heatran'), []);
  assert.deepEqual(balloon([...leads(), comesIn, yourMove], 'Heatran'), [false]);
  assert.deepEqual(balloon([...leads(), comesIn, floats, yourMove], 'Heatran'), []);
  // Under Gravity or in a Magic Room a balloon is not announced, so nothing is said.
  for (const field of ['move: Gravity', 'move: Magic Room']) {
    const lines = [...leads(), `|-fieldstart|${field}`, '|turn|2', comesIn, yourMove, '|turn|3'];
    assert.deepEqual(balloon(lines, 'Heatran'), [], field);
    // Once the field is back to normal, the next time it comes in is read again.
    const again = [
      ...lines,
      `|-fieldend|${field}`,
      '|switch|p2a: Gengar|Gengar, L81, M|100/100',
      '|turn|4',
      comesIn,
      '|turn|5',
    ];
    assert.deepEqual(balloon(again, 'Heatran'), [false], field);
  }
  // A Pokémon that fainted as it came in wrote none of its lines.
  assert.deepEqual(
    balloon(
      [...leads(), comesIn, '|-damage|p2a: Heatran|0 fnt|[from] Stealth Rock', '|faint|p2a: Heatran', '|turn|2'],
      'Heatran',
    ),
    [],
  );
  // A balloon it is handed later is named by the log, which drops the clue.
  assert.deepEqual(
    balloon(
      [...leads('Blissey, L85, F', heatran), '|-item|p2a: Heatran|Air Balloon|[from] move: Trick', '|turn|2'],
      'Heatran',
    ),
    [],
  );
});
