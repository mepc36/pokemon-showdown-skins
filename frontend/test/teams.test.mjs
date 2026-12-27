import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickVgcFormat,
  pickVgcBo3Format,
  formatNames,
  shortFormatName,
  parseTeamList,
  parseTeamPage,
  teamProblems,
  parseSets,
  rememberNatures,
  sentNatures,
  NATURES_KEY,
  teamsByLastUse,
  lastUsedLabel,
} from '../src/teams.mjs';
import {
  isBattleRoom,
  isRandomRoom,
  isDoublesRoom,
  isVgcFormat,
  isVgcBo3Format,
  isVgcTeamFormat,
  isSeriesRoom,
  isSeriesGameRoom,
  seriesFormat,
  roomFormat,
} from '../src/protocol.mjs';

// The Champions section of the list a Showdown server sent on 2026-11-29 (config/formats.ts at 118e8f7).
const FORMATS =
  ',LL|,1|S/V Singles|[Gen 9] Random Battle,4f|[Gen 9] OU,e|,1|Champions|[Gen 9 Champions] Random Battle,4f|[Gen 9 Champions] OU,1e|[Gen 9 Champions] Doubles,1c|[Gen 9 Champions] BSS Reg M-C,5e|[Gen 9 Champions] Random Doubles Battle,4f|[Gen 9 Champions] VGC 2026 Reg M-C,5e|[Gen 9 Champions] VGC 2026 Reg M-C (Bo3),1e|[Gen 9 Champions] VGC 2026 Reg M-B,5c|[Gen 9 Champions] VGC 2026 Reg M-B (Bo3),1c|[Gen 9 Champions] Custom Game,c';

test("every format of the server's list is named by its id, and a section's name is not a format", () => {
  const names = formatNames(FORMATS);
  assert.equal(names.gen9ou, '[Gen 9] OU');
  assert.equal(names.gen9championsvgc2026regmbbo3, '[Gen 9 Champions] VGC 2026 Reg M-B (Bo3)');
  assert.equal(Object.keys(names).length, 12);
  assert.equal(names.champions, undefined);
  assert.deepEqual(formatNames(''), {});
  assert.deepEqual(formatNames(undefined), {});
});
test("the VGC format is the first searchable Champions VGC regulation in the server's list", () => {
  assert.deepEqual(pickVgcFormat(FORMATS), {
    id: 'gen9championsvgc2026regmc',
    name: '[Gen 9 Champions] VGC 2026 Reg M-C',
  });
  // A new regulation takes over as soon as the server lists it as searchable; the old one is no longer searchable.
  const next = FORMATS.replace('VGC 2026 Reg M-C,5e', 'VGC 2027 Reg M-D,5e|[Gen 9 Champions] VGC 2026 Reg M-C,5c');
  assert.deepEqual(pickVgcFormat(next), {id: 'gen9championsvgc2027regmd', name: '[Gen 9 Champions] VGC 2027 Reg M-D'});
  assert.equal(
    pickVgcFormat(FORMATS.replace('VGC 2026 Reg M-C,5e', 'VGC 2026 Reg M-C,5c')),
    null,
    'a regulation that cannot be searched for is not offered',
  );
  assert.equal(pickVgcFormat(''), null);
  assert.equal(shortFormatName('[Gen 9 Champions] VGC 2026 Reg M-C'), 'VGC Reg M-C');
});
// v1.73.0: best-of-three is a format of its own on Showdown, listed right after its regulation.
test("the best-of-three format is the first searchable Champions VGC best-of-three in the server's list", () => {
  assert.deepEqual(pickVgcBo3Format(FORMATS), {
    id: 'gen9championsvgc2026regmcbo3',
    name: '[Gen 9 Champions] VGC 2026 Reg M-C (Bo3)',
  });
  assert.equal(
    pickVgcBo3Format(FORMATS.replace('VGC 2026 Reg M-C (Bo3),1e', 'VGC 2026 Reg M-C (Bo3),1c')),
    null,
    'a best-of-three that cannot be searched for is not offered',
  );
  assert.equal(pickVgcBo3Format(''), null);
  assert.equal(shortFormatName('[Gen 9 Champions] VGC 2026 Reg M-C (Bo3)'), 'VGC Reg M-C Bo3');
});
test('battle rooms: random battles, VGC regulations with their best-of-three, and nothing else', () => {
  assert.equal(roomFormat('battle-gen9championsvgc2026regmc-2472123'), 'gen9championsvgc2026regmc');
  for (const room of ['battle-gen9randombattle-12345', 'battle-gen9randombattle-2472123456-abcpw'])
    assert.ok(isBattleRoom(room) && isRandomRoom(room) && !isDoublesRoom(room), room);
  for (const room of ['battle-gen9championsvgc2026regmc-1', 'battle-gen9championsvgc2027regmd-88-pw'])
    assert.ok(isBattleRoom(room) && isDoublesRoom(room) && !isRandomRoom(room), room);
  // A game of a best-of-three series is an ordinary battle room whose format id ends in "bo3".
  for (const room of ['battle-gen9championsvgc2026regmcbo3-1', 'battle-gen9championsvgc2027regmdbo3-88-pw'])
    assert.ok(isBattleRoom(room) && isDoublesRoom(room) && isSeriesGameRoom(room) && !isRandomRoom(room), room);
  assert.equal(isSeriesGameRoom('battle-gen9championsvgc2026regmc-1'), false);
  for (const room of ['battle-gen9ou-1', 'battle-gen9championsrandomdoublesbattle-4', 'lobby', '', undefined])
    assert.ok(!isBattleRoom(room) && !isDoublesRoom(room), String(room));
  assert.ok(
    isVgcFormat('gen9championsvgc2026regmc') &&
      !isVgcFormat('gen9championsvgc2026regmcbo3') &&
      !isVgcFormat('gen9vgc2026regi'),
  );
  assert.ok(isVgcBo3Format('gen9championsvgc2026regmcbo3') && !isVgcBo3Format('gen9championsvgc2026regmc'));
  assert.ok(isVgcTeamFormat('gen9championsvgc2026regmc') && isVgcTeamFormat('gen9championsvgc2026regmcbo3'));
  assert.equal(isVgcTeamFormat('gen9ou'), false);
});
// The series has a room of its own: "game-bestof3-FORMATID-NUMBER" (server/rooms.ts).
test('the room of a series is recognised by its name and its format', () => {
  assert.equal(seriesFormat('game-bestof3-gen9championsvgc2026regmcbo3-2481632760'), 'gen9championsvgc2026regmcbo3');
  assert.equal(isSeriesRoom('game-bestof3-gen9championsvgc2026regmcbo3-2481632760'), true);
  assert.equal(isSeriesRoom('game-bestof3-gen9championsvgc2026regmcbo3-2481632760-abcpw'), true);
  assert.equal(isBattleRoom('game-bestof3-gen9championsvgc2026regmcbo3-2481632760'), false);
  for (const room of [
    'game-bestof3-gen9ou-5',
    'game-bestof3-gen9championsvgc2026regmc-5',
    'battle-gen9championsvgc2026regmcbo3-1',
    'lobby',
    '',
    undefined,
  ])
    assert.equal(isSeriesRoom(room), false, String(room));
});

// The two pages as server/chat-plugins/teams.ts builds them (preview() and renderTeam()), with a private team.
const HEAD = team =>
  `<strong>${team.title}${team.pw ? ' (Private)' : ''}</strong><br /><small>Uploaded by: <strong>mepc36363636</strong></small><br /><small>Uploaded on: 2026-11-25 11:49:05pm</small><br /><small>Format: ${team.format}</small><br /><small>Views: 0</small><br /><a class="subtle" href="/view-team-${team.id}${team.pw ? `-${team.pw}` : ''}"><psicon pokemon="Greninja" /> <psicon pokemon="Audino" /></a><br /><a href="https://psim.us/t/${team.id}">View full team</a> <small>(https://psim.us/t/${team.id})</small><br /> <small>(you can also copy/paste <code>&lt;&lt;view-team-${team.id}&gt;&gt;</code> to share on-site)</small><br /><details class="readmore"><summary>Manage (edit/delete/change privacy/etc)</summary><button class="button" name="send" value="/teams delete ${team.id}">Delete team</button></details>`;
const LIST =
  `<div class="ladder pad"><h2>mepc36363636's last 30 teams</h2><button class="button" name="send" value="/j view-teams-all" style="float: right"> Refresh</button><br /><a class="button" href="/view-teams-upload">Upload new</a><br />See more at <a href="//teams.pokemonshowdown.com">teams.pokemonshowdown.com!</a><hr />` +
  [
    {
      id: 2097516,
      title: 'Mega &amp; friends',
      pw: 'abcdefghij0123456789',
      format: '[Gen 9 Champions] VGC 2026 Reg M-C',
    },
    {id: 1931733, title: 'round-team', pw: 'zyxwvutsrq9876543210', format: '[Gen 9 Champions] VGC 2026 Reg M-B'},
    {id: 77, title: 'ou stall', pw: '', format: '[Gen 9] OU'},
  ]
    .map(team => HEAD(team) + '<hr />')
    .join('');
const TEAM = `<div class="ladder pad">${HEAD({id: 1931733, title: 'round-team', pw: 'zyxwvutsrq9876543210', format: '[Gen 9 Champions] VGC 2026 Reg M-B'})}<hr /><psicon pokemon="Greninja" /> <br />Greninja @ Focus Sash <psicon item="Focus Sash" />  <br />Ability: Protean  <br />Level: 50  <br />EVs: 2 HP / 32 SpA / 32 Spe  <br />Timid Nature  <br />- Round  <br />- Water Shuriken  <br />- Hyper Beam  <br />- Protect  <br /><hr /><psicon pokemon="Farfetch’d" /> <br />Sir (Farfetch’d) (M) @ Leek <psicon item="Leek" />  <br />Ability: Defiant  <br />Level: 50  <br />Relaxed Nature  <br />- Protect  <br />- Close Combat  <br /></div>`;

test("the list of uploaded teams gives each team's number, name and format", () => {
  assert.deepEqual(parseTeamList(LIST), [
    {
      id: 2097516,
      title: 'Mega & friends',
      format: 'gen9championsvgc2026regmc',
      formatName: '[Gen 9 Champions] VGC 2026 Reg M-C',
      pokemon: ['Greninja', 'Audino'],
    },
    {
      id: 1931733,
      title: 'round-team',
      format: 'gen9championsvgc2026regmb',
      formatName: '[Gen 9 Champions] VGC 2026 Reg M-B',
      pokemon: ['Greninja', 'Audino'],
    },
    // The team's Pokémon are the ones the list shows as icons inside the team's link.
    {id: 77, title: 'ou stall', format: 'gen9ou', formatName: '[Gen 9] OU', pokemon: ['Greninja', 'Audino']},
  ]);
  assert.deepEqual(
    parseTeamList('<div class="pad"><p class="message-error">The teams database is currently disabled.</p></div>'),
    [],
  );
});
test("a team's page becomes the teambuilder's export text, without icons or the page's heading", () => {
  const page = parseTeamPage(TEAM);
  assert.equal(page.title, 'round-team');
  assert.equal(page.format, 'gen9championsvgc2026regmb');
  assert.equal(page.error, '');
  assert.equal(
    page.text,
    'Greninja @ Focus Sash\nAbility: Protean\nLevel: 50\nEVs: 2 HP / 32 SpA / 32 Spe\nTimid Nature\n- Round\n- Water Shuriken\n- Hyper Beam\n- Protect\n\nSir (Farfetch’d) (M) @ Leek\nAbility: Defiant\nLevel: 50\nRelaxed Nature\n- Protect\n- Close Combat',
  );
  const refused = parseTeamPage('<div class="pad"><p class="message-error">No team with the ID 5 was found.</p></div>');
  assert.equal(refused.text, '');
  assert.equal(refused.error, 'No team with the ID 5 was found.');
});
test("a rejected team gives the server's reasons, one per line", () => {
  assert.deepEqual(
    teamProblems(
      'Your team was rejected for the following reasons:||||- You must bring at least 6 Pokémon (your team has 1).||- Ho-Oh is tagged Restricted Legendary, which is banned by Flat Rules.',
    ),
    [
      'You must bring at least 6 Pokémon (your team has 1).',
      'Ho-Oh is tagged Restricted Legendary, which is banned by Flat Rules.',
    ],
  );
  assert.equal(teamProblems("The user 'Rival' was not found."), null);
});

test("a team's export text becomes one entry per Pokémon, with nicknames and genders set aside", () => {
  const sets = parseSets(
    'Rillaboom @ Miracle Seed\nAbility: Grassy Surge\nLevel: 50\nEVs: 2 HP / 32 Atk / 32 Spe\nAdamant Nature\n- Grassy Glide\n- Fake Out\n- Wood Hammer\n- U-turn\n\nStar (Starmie) (F) @ Starminite\nAbility: Natural Cure\n- Protect\n\nDitto',
  );
  assert.deepEqual(sets[0], {
    species: 'Rillaboom',
    item: 'Miracle Seed',
    ability: 'Grassy Surge',
    spread: '2 HP / 32 Atk / 32 Spe',
    nature: 'Adamant',
    moves: ['Grassy Glide', 'Fake Out', 'Wood Hammer', 'U-turn'],
  });
  assert.deepEqual(sets[1], {
    species: 'Starmie',
    item: 'Starminite',
    ability: 'Natural Cure',
    spread: '',
    nature: '',
    moves: ['Protect'],
  });
  assert.deepEqual(sets[2], {species: 'Ditto', item: '', ability: '', spread: '', nature: '', moves: []});
  assert.deepEqual(parseSets(''), []);
});

// v1.72.0: a VGC battle's side panel shows your Pokémon's nature. The server's request never tells it, so the natures of
// the team the app sends are kept in this browser, where a reload during the battle still finds them.
test('the natures of a sent team are kept by species and read back, and a Pokémon with no nature line is left out', () => {
  const values = new Map(),
    storage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
  assert.deepEqual(sentNatures(storage), [], 'nothing is kept before a team was sent');
  rememberNatures(
    storage,
    'Rillaboom @ Miracle Seed\nAbility: Grassy Surge\nAdamant Nature\n- Grassy Glide\n\nStar (Starmie) (F) @ Starminite\nTimid Nature\n- Protect\n\nDitto',
  );
  assert.deepEqual(sentNatures(storage), [
    ['Rillaboom', 'Adamant'],
    ['Starmie', 'Timid'],
  ]);
  rememberNatures(storage, 'Hawlucha\nJolly Nature');
  assert.deepEqual(sentNatures(storage), [['Hawlucha', 'Jolly']], 'the next team replaces the one before');
  values.set(NATURES_KEY, 'not json');
  assert.deepEqual(sentNatures(storage), []);
  values.set(NATURES_KEY, '{"a":1}');
  assert.deepEqual(sentNatures(storage), []);
});

// v1.67.0 (Martin, 2026-12-14: "Relist it in terms of most recently used. Most recently used at top, least recently
// used at bottom").
test('the team list has the most recently used team first, and the teams never used last in alphabetical order', () => {
  const teams = [
    {id: 1, title: 'Team 10'},
    {id: 2, title: 'rain'},
    {id: 3, title: 'Team 2'},
    {id: 4, title: 'Sun'},
    {id: 5, title: 'old reg team'},
  ];
  const titles = (used, chosen) => teamsByLastUse(teams, used, chosen).map(team => team.title);
  // Nothing was ever marked: alphabetical, whatever the case of the letters, with numbers in their order.
  assert.deepEqual(titles({}, null), ['old reg team', 'rain', 'Sun', 'Team 2', 'Team 10']);
  // Sun was marked last and Team 10 before it: they stand first, the later one at the top.
  assert.deepEqual(titles({1: 1000, 4: 2000}, 4), ['Sun', 'Team 10', 'old reg team', 'rain', 'Team 2']);
  // The team that is marked now, from before the times were kept, stands after the teams with a time.
  assert.deepEqual(titles({1: 1000}, 2), ['Team 10', 'rain', 'old reg team', 'Sun', 'Team 2']);
  assert.deepEqual(titles({}, 3), ['Team 2', 'old reg team', 'rain', 'Sun', 'Team 10']);
  // A time that is no number counts as never used, and the list handed in is not changed.
  assert.deepEqual(titles({2: 'yesterday', 3: null}, null), ['old reg team', 'rain', 'Sun', 'Team 2', 'Team 10']);
  assert.deepEqual(titles(undefined, undefined), ['old reg team', 'rain', 'Sun', 'Team 2', 'Team 10']);
  assert.equal(teams[0].title, 'Team 10');
});

test("a team's button says the day the team was last used", () => {
  const now = new Date(2026, 11, 20, 9).getTime();
  // The day, in the reader's own time zone, without the year while it is this year.
  assert.equal(lastUsedLabel(new Date(2026, 11, 14, 23, 59).getTime(), now), 'Dec 14');
  assert.equal(lastUsedLabel(new Date(2026, 0, 3, 0, 1).getTime(), now), 'Jan 3');
  assert.equal(lastUsedLabel(new Date(2025, 11, 31, 12).getTime(), now), 'Dec 31, 2025');
  // A team that was never marked.
  for (const never of [0, undefined, null, NaN, -5, 'yesterday']) assert.equal(lastUsedLabel(never, now), 'Never');
});
