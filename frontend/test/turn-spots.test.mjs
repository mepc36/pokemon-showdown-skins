import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {turnSpotter, spotPieces, moveBracket, END_SPOT} from '../src/turn-spots.mjs';

// A line of the protocol as the battle hands it to its log: the parts, and the named parts ("[from] ability: Dancer").
const parse = line => {
  // Showdown's parser hands the server's empty line on as the command "done" (battle-text-parser.ts).
  if (line === '|') return {args: ['done'], kwArgs: {}};
  const parts = line.slice(1).split('|'),
    args = [],
    kwArgs = {};
  for (const part of parts) {
    const named = part.match(/^\[([a-z]+)\] ?(.*)$/);
    if (named && args.length > 1) kwArgs[named[1]] = named[2] || '.';
    else args.push(part);
  }
  return {args, kwArgs};
};
// The section Showdown's text parser gives the few lines that open a Pokémon's action (battle-text-parser.ts).
const sectionOf = ({args, kwArgs}) =>
  args[0] === 'faint' ||
  (args[0] === '-activate' && /confusion|attract/.test(args[2] || '')) ||
  (args[0] === '-curestatus' && /Natural Cure/.test(kwArgs.from || ''))
    ? 'preMajor'
    : '';
const doubles = [
  {key: 'p1a', name: 'Rillaboom', species: 'Rillaboom'},
  {key: 'p1b', name: 'Starmie', species: 'Starmie'},
  {key: 'p2a', name: 'Inteleon', species: 'Inteleon'},
  {key: 'p2b', name: 'Sandaconda', species: 'Sandaconda'},
];
// Reads a turn's lines and answers, for each line that is not empty, "spot" or "spot!fainted key".
const turn = (lines, active = doubles, priority = null) => {
  const spotter = turnSpotter({priority});
  if (active) spotter.start(active);
  else spotter.open();
  const spots = [];
  let endSince = false;
  for (const line of lines) {
    const parsed = parse(line),
      read = spotter.read(parsed.args, parsed.kwArgs, sectionOf(parsed));
    if (read.endSince) endSince = true;
    if (!read.gap && parsed.args[0] !== 'upkeep')
      spots.push(`${parsed.args[0]}>${read.spot}${read.faint ? `!${read.faint}` : ''}`);
  }
  return {spots, cells: spotter.cells(), endSince};
};
const row = cells =>
  cells
    .map(cell => (cell.empty ? '—' : `${cell.name}${cell.fainted ? ' fainted' : ''}${cell.acted ? '' : ' waits'}`))
    .join(', ');

test('a turn the real server sent: a switch by hand, three moves, a faint, and the replacement at the end', async () => {
  const fixture = JSON.parse(await readFile(new URL('./doubles-fixture.json', import.meta.url), 'utf8'));
  // The third packet of the first battle is turn 2, and the packet after it brings the replacement.
  const lines = fixture.battles['1'][3]
    .flatMap(packet => packet.split('\n'))
    .filter(line => /^\|(switch|move|faint|upkeep|-|$)/.test(line) || line === '|');
  const read = turn(lines);
  // Feraligatr comes in for Starmie by hand: the spot is the place's, and it shows Feraligatr.
  assert.equal(read.spots[0], 'switch>p1b');
  assert.equal(row(read.cells), 'Feraligatr, Inteleon fainted, Rillaboom, Sandaconda');
  // Each move and what it caused stand under the Pokémon that moved; Inteleon faints under Rillaboom's move.
  const spotOf = command => read.spots.filter(spot => spot.startsWith(`${command}>`));
  assert.deepEqual(spotOf('move'), ['move>p2a', 'move>p1a', 'move>p2b']);
  assert.deepEqual(spotOf('faint'), ['faint>p1a!p2a']);
  // Farfetch’d replaces Inteleon after the end of the turn: no spot of its own, the line stands under the end.
  assert.equal(read.spots.at(-1), `switch>${END_SPOT}`);
  assert.equal(read.endSince, true);
  assert.ok(!read.cells.some(cell => cell.name === 'Farfetch’d'));
});

test('the end of the turn starts at the server’s last empty line before upkeep', () => {
  const read = turn([
    '|',
    '|move|p1a: Rillaboom|Fake Out|p2a: Inteleon',
    '|-damage|p2a: Inteleon|80/100',
    '|move|p1b: Starmie|Surf|p2a: Inteleon|[spread] p2a,p2b',
    '|-damage|p2a: Inteleon|40/100',
    '|',
    '|-heal|p2a: Inteleon|46/100|[from] item: Leftovers',
    '|-weather|Sandstorm|[upkeep]',
    '|upkeep',
    '|',
    '|switch|p2b: Malamar|Malamar, L50|100/100',
  ]);
  // The two end-of-turn lines were read before "upkeep" said what they are: they still carry the last mover's spot
  // here, and `endSince` tells the renderer to move every line since the empty line under the end of the turn.
  assert.deepEqual(read.spots, [
    'move>p1a',
    '-damage>p1a',
    'move>p1b',
    '-damage>p1b',
    '-heal>p1b',
    '-weather>p1b',
    `switch>${END_SPOT}`,
  ]);
  assert.equal(read.endSince, true);
  // Inteleon and Sandaconda did not act: they stand after the two that did, and each still has its spot.
  assert.equal(row(read.cells), 'Rillaboom, Starmie, Inteleon waits, Sandaconda waits');
});

test('a Mega Evolution, a Terastallization and a confused Pokémon do not start the end of the turn', () => {
  // v1.66.1 took the first small line after a big one for the end of the turn, so all of these moves stood under it.
  const read = turn([
    '|',
    '|switch|p2b: Malamar|Malamar, L50|100/100',
    '|detailschange|p1a: Rillaboom|Rillaboom-Mega, L50',
    '|-mega|p1a: Rillaboom|Rillaboom|Rillaboomite',
    '|-terastallize|p2a: Inteleon|Water',
    '|move|p2a: Inteleon|Protect|p2a: Inteleon',
    '|-activate|p1b: Starmie|confusion',
    '|move|p1b: Starmie|Surf|p2a: Inteleon',
    '|move|p1a: Rillaboom|Wood Hammer|p2b: Malamar',
    '|',
    '|upkeep',
  ]);
  assert.deepEqual(read.spots, [
    'switch>p2b',
    'detailschange>p1a',
    '-mega>p1a',
    '-terastallize>p2a',
    'move>p2a',
    '-activate>p1b',
    'move>p1b',
    'move>p1a',
  ]);
  // The row follows the order they acted in: the switch, then the moves. The Mega Evolution came before every move
  // and says nothing about that order. Rillaboom shows its Mega for the whole turn.
  assert.equal(row(read.cells), 'Malamar, Inteleon, Starmie, Rillaboom');
  assert.equal(read.cells.find(cell => cell.key === 'p1a').species, 'Rillaboom-Mega');
});

test('a Pokémon that comes in during the turn gets no spot', () => {
  const read = turn([
    '|',
    '|move|p1a: Rillaboom|U-turn|p2a: Inteleon',
    '|-damage|p2a: Inteleon|60/100',
    '|',
    '|switch|p1a: Wyrdeer|Wyrdeer, L50|100/100',
    '|move|p2a: Inteleon|Roar|p1b: Starmie',
    '|drag|p1b: Feraligatr|Feraligatr, L50, F|171/171',
    '|move|p2b: Sandaconda|Earthquake|p1a: Wyrdeer|[spread] p1a,p1b',
    '|-damage|p1a: Wyrdeer|0 fnt',
    '|faint|p1a: Wyrdeer',
    '|',
    '|upkeep',
  ]);
  assert.deepEqual(read.spots, [
    'move>p1a',
    '-damage>p1a',
    // U-turn brings Wyrdeer in: the line stays under Rillaboom's spot, and the spot still shows Rillaboom.
    'switch>p1a',
    'move>p2a',
    // Roar drags Feraligatr in: the line stays under the Pokémon that used Roar.
    'drag>p2a',
    'move>p2b',
    '-damage>p2b',
    // Wyrdeer faints on Rillaboom's place. Rillaboom's spot is not marked: it is not Rillaboom that fainted.
    'faint>p2b',
  ]);
  // Starmie was dragged out before it could move, so it stands after the three that acted.
  assert.equal(row(read.cells), 'Rillaboom, Inteleon, Sandaconda, Starmie waits');
});

test('Ally Switch, a move called by another move, and a Pokémon that cannot move', () => {
  const read = turn([
    '|',
    '|move|p1a: Rillaboom|Ally Switch|p1a: Rillaboom',
    '|swap|p1a: Rillaboom|1|[from] move: Ally Switch',
    // Starmie now stands on the left, and it is still Starmie's own spot that its move goes under.
    '|move|p1a: Starmie|Instruct|p1b: Rillaboom',
    '|move|p1b: Rillaboom|Ally Switch|p1b: Rillaboom|[from] move: Instruct',
    '|cant|p2a: Inteleon|flinch',
    '|move|p2b: Sandaconda|Outrage|p1a: Starmie|[from] lockedmove',
    '|',
    '|upkeep',
  ]);
  assert.deepEqual(read.spots, ['move>p1a', 'swap>p1a', 'move>p1b', 'move>p1b', 'cant>p2a', 'move>p2b']);
  assert.equal(row(read.cells), 'Rillaboom, Starmie, Inteleon, Sandaconda');
});

test('a Pokémon that fainted keeps its spot, and an empty position keeps its cell', () => {
  const read = turn(
    [
      '|',
      '|move|p2a: Inteleon|Hydro Pump|p1a: Rillaboom',
      '|-damage|p1a: Rillaboom|0 fnt',
      '|faint|p1a: Rillaboom',
      '|move|p2b: Sandaconda|Explosion|p2a: Inteleon',
      '|faint|p2b: Sandaconda',
      '|',
      '|upkeep',
    ],
    [doubles[0], {key: 'p1b', empty: true}, doubles[2], doubles[3]],
  );
  assert.deepEqual(read.spots, ['move>p2a', '-damage>p2a', 'faint>p2a!p1a', 'move>p2b', 'faint>p2b!p2b']);
  // Rillaboom fainted before it could act: it stands after the two that acted. The empty position's cell is last.
  assert.equal(row(read.cells), 'Inteleon, Sandaconda fainted, Rillaboom fainted waits, —');
});

test('nothing is marked before a turn has started', () => {
  const spotter = turnSpotter();
  assert.deepEqual(spotter.read(['switch', 'p1a: Rillaboom', 'Rillaboom, L50', '100/100']), {});
  assert.deepEqual(spotter.cells(), []);
});

test('the pieces of a turn are sorted under their spots', () => {
  const keys = ['p2a', 'p1a', 'p1b', 'p2b', END_SPOT];
  const pieces = [
    {kind: 'small', spot: '', id: 'Quick Claw'},
    {kind: 'big', spot: 'p2a', id: 'Hydro Pump'},
    {kind: 'small', spot: 'p2a', id: 'lost 100%'},
    {kind: 'gap'},
    {kind: 'big', spot: 'p2a', faint: 'p1a', id: 'Rillaboom fainted'},
    {kind: 'gap'},
    {kind: 'big', spot: 'p1b', id: 'Surf'},
    {kind: 'other', spot: '', id: 'a line nobody marked'},
    {kind: 'gap'},
    {kind: 'small', spot: END_SPOT, id: 'Leftovers'},
    {kind: 'gap'},
    {kind: 'big', spot: END_SPOT, id: 'Go! Wyrdeer!'},
  ];
  const under = spotPieces(pieces, keys);
  const ids = key => under.get(key).map(piece => piece.id || 'gap');
  // A line with no spot and no marked line before it goes with the next line that has one. The empty line the log
  // had between two lines of one spot stays between them.
  assert.deepEqual(ids('p2a'), ['Quick Claw', 'Hydro Pump', 'lost 100%', 'gap', 'Rillaboom fainted']);
  // Rillaboom fainted before it acted: the line that says so is the one line under its own spot.
  assert.deepEqual(ids('p1a'), ['Rillaboom fainted']);
  // A line with no spot goes with the last marked line before it.
  assert.deepEqual(ids('p1b'), ['Surf', 'a line nobody marked']);
  assert.deepEqual(ids('p2b'), []);
  assert.deepEqual(ids(END_SPOT), ['Leftovers', 'gap', 'Go! Wyrdeer!']);
  // A turn nobody marked is not sorted at all.
  assert.equal(spotPieces([{kind: 'big', spot: ''}, {kind: 'gap'}, {kind: 'small', spot: ''}], keys), null);
});

test('the battle’s first lines have a row of the leads, and an entry ability stands under its Pokémon', async () => {
  const fixture = JSON.parse(await readFile(new URL('./doubles-fixture.json', import.meta.url), 'utf8'));
  // What the real server sent when the first test battle started.
  const lines = fixture.battles['1'][1]
    .flatMap(packet => packet.split('\n'))
    .filter(line => /^\|(switch|-)/.test(line));
  const read = turn(lines, null);
  assert.deepEqual(read.spots, ['switch>p1a', 'switch>p1b', 'switch>p2a', 'switch>p2b', '-fieldstart>p1a']);
  // The leads stand in the order they came out.
  assert.equal(row(read.cells), 'Rillaboom, Starmie, Inteleon, Sandaconda');
  // Intimidate names its Pokémon first, and the stat it lowered stands under the same spot.
  const intimidate = turn(
    [
      '|switch|p1a: Rillaboom|Rillaboom, L50, M|186/186',
      '|switch|p2a: Landorus|Landorus-Therian, L50, M|100/100',
      '|-ability|p2a: Landorus|Intimidate|boost',
      '|-unboost|p1a: Rillaboom|atk|1',
    ],
    null,
  );
  assert.deepEqual(intimidate.spots, ['switch>p1a', 'switch>p2a', '-ability>p2a', '-unboost>p2a']);
  assert.equal(intimidate.cells.find(cell => cell.key === 'p2a').species, 'Landorus-Therian');
});

test('what a Pokémon does before the moves, a reflected move, a form change and the winner', () => {
  const read = turn([
    '|',
    '|switch|p2b: Malamar|Malamar, L50|100/100',
    // Focus Punch's first line comes before every move: it stands under its own Pokémon, not under the switch.
    '|-singleturn|p1a: Rillaboom|move: Focus Punch',
    '|move|p1b: Starmie|Stealth Rock|p2a: Inteleon',
    // Magic Bounce sends the move back: the line stays under the move it reflected.
    '|move|p2a: Inteleon|Stealth Rock|p1b: Starmie|[from] ability: Magic Bounce',
    '|move|p2a: Inteleon|Shadow Sneak|p1a: Rillaboom',
    // The Pokémon behind an Illusion: the spot takes its name and its picture.
    '|replace|p2a: Zoroark|Zoroark, L50',
    '|-formechange|p1a: Rillaboom|Rillaboom-Gmax',
    '|move|p1a: Rillaboom|Focus Punch|p2a: Zoroark',
    '|-damage|p2a: Zoroark|0 fnt',
    '|faint|p2a: Zoroark',
    '|',
    '|win|mepc36363636',
  ]);
  assert.deepEqual(read.spots, [
    'switch>p2b',
    '-singleturn>p1a',
    'move>p1b',
    'move>p1b',
    'move>p2a',
    'replace>p2a',
    '-formechange>p2a',
    'move>p1a',
    '-damage>p1a',
    'faint>p1a!p2a',
    `win>${END_SPOT}`,
  ]);
  assert.equal(row(read.cells), 'Malamar, Starmie, Zoroark fainted, Rillaboom');
  assert.equal(read.cells.find(cell => cell.key === 'p1a').species, 'Rillaboom-Gmax');
});

// v1.105.0 (Martin, 2026-12-30: "Add ordinal nubmers 1st 2nd 3rd etc. above sprites in caht", "Can we also indicate
// priroity bracket?"). A cell as "name nth bracket", with "-" for a Pokémon that has no number.
const marks = cells =>
  cells
    .filter(cell => !cell.empty)
    .map(
      cell => `${cell.name} ${cell.nth || '-'}${cell.bracket ? ` ${cell.bracket > 0 ? '+' : ''}${cell.bracket}` : ''}`,
    )
    .join(', ');
const BRACKETS = {'Fake Out': 3, 'Grassy Glide': 1, 'Shadow Ball': 0, Roar: -6, Protect: 4};
const bracketOf = move => BRACKETS[move] ?? 0;

test('each Pokémon that acted has its place in the order, and its move’s bracket when that is not 0', () => {
  const read = turn(
    [
      '|move|p1a: Rillaboom|Fake Out|p2a: Inteleon',
      '|-damage|p2a: Inteleon|80/100',
      '|move|p2b: Sandaconda|Grassy Glide|p1b: Starmie',
      '|cant|p2a: Inteleon|flinch',
      '|move|p1b: Starmie|Shadow Ball|p2b: Sandaconda',
      '|',
      '|upkeep',
    ],
    doubles,
    bracketOf,
  );
  // The cells stand in the order the Pokémon acted in. A turn lost to a flinch is an action with no bracket.
  assert.equal(marks(read.cells), 'Rillaboom 1 +3, Sandaconda 2 +1, Inteleon 3, Starmie 4');
  // A Pokémon that has not acted yet has no number, and stands after the ones that have.
  const partway = turn(['|move|p2a: Inteleon|Roar|p1a: Rillaboom'], doubles, bracketOf);
  assert.equal(marks(partway.cells), 'Inteleon 1 -6, Rillaboom -, Starmie -, Sandaconda -');
  // Without a way to ask for a move's bracket the cells have their numbers and no bracket.
  const plain = turn(['|move|p1a: Rillaboom|Fake Out|p2a: Inteleon'], doubles);
  assert.equal(marks(plain.cells), 'Rillaboom 1, Starmie -, Inteleon -, Sandaconda -');
});

test('a switch by hand is the first action, a called move has no bracket, and the leads have no number', () => {
  const read = turn(
    [
      '|switch|p1b: Feraligatr|Feraligatr, L50, M|100/100',
      '|move|p2a: Inteleon|Protect|p2a: Inteleon',
      // Sleep Talk calls Grassy Glide: the bracket is Sleep Talk's own, which is 0.
      '|move|p1a: Rillaboom|Sleep Talk|p1a: Rillaboom',
      '|move|p1a: Rillaboom|Grassy Glide|p2b: Sandaconda|[from] move: Sleep Talk',
    ],
    doubles,
    bracketOf,
  );
  assert.equal(marks(read.cells), 'Feraligatr 1, Inteleon 2 +4, Rillaboom 3, Sandaconda -');
  // The battle's first lines: the leads come out in the order the server lists them, which is no order of Speed.
  const leads = turn(
    ['|switch|p1a: Rillaboom|Rillaboom, L50, M|100/100', '|switch|p2a: Inteleon|Inteleon, L50, M|100/100'],
    null,
    bracketOf,
  );
  assert.equal(marks(leads.cells), 'Rillaboom -, Inteleon -');
});

test('a move’s bracket is its own priority, changed by Grassy Terrain and by a known ability', () => {
  const glide = {id: 'grassyglide', priority: 0, category: 'Physical', type: 'Grass', flags: {}};
  assert.equal(moveBracket(glide), 0);
  assert.equal(moveBracket(glide, {grassyTerrain: true, grounded: true}), 1);
  assert.equal(moveBracket(glide, {grassyTerrain: true, grounded: false}), 0, 'a user off the ground');
  assert.equal(moveBracket({id: 'protect', priority: 4, category: 'Status', type: 'Normal', flags: {}}), 4);
  assert.equal(moveBracket({id: 'roar', priority: -6, category: 'Status', type: 'Normal', flags: {}}), -6);
  const wave = {id: 'thunderwave', priority: 0, category: 'Status', type: 'Electric', flags: {}};
  assert.equal(moveBracket(wave, {ability: 'Prankster'}), 1);
  assert.equal(moveBracket(wave, {ability: ''}), 0, 'an ability nobody has seen changes nothing');
  assert.equal(moveBracket({...glide, id: 'shadowball', category: 'Special'}, {ability: 'Prankster'}), 0);
  const bird = {id: 'bravebird', priority: 0, category: 'Physical', type: 'Flying', flags: {}};
  assert.equal(moveBracket(bird, {ability: 'Gale Wings', fullHp: true}), 1);
  assert.equal(moveBracket(bird, {ability: 'Gale Wings', fullHp: false}), 0);
  const drain = {id: 'drainingkiss', priority: 0, category: 'Special', type: 'Fairy', flags: {heal: 1}};
  assert.equal(moveBracket(drain, {ability: 'Triage'}), 3);
  assert.equal(moveBracket(drain, {ability: 'Comfey'}), 0);
});
