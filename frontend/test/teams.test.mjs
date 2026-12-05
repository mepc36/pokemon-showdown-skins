import test from 'node:test';
import assert from 'node:assert/strict';
import {pickVgcFormat, shortFormatName, parseTeamList, parseTeamPage, teamProblems, parseSets} from '../src/teams.mjs';
import {isBattleRoom, isRandomRoom, isDoublesRoom, isVgcFormat, roomFormat} from '../src/protocol.mjs';

// The Champions section of the list a Showdown server sent on 2026-11-29 (config/formats.ts at 118e8f7).
const FORMATS =
  ',LL|,1|S/V Singles|[Gen 9] Random Battle,4f|[Gen 9] OU,e|,1|Champions|[Gen 9 Champions] Random Battle,4f|[Gen 9 Champions] OU,1e|[Gen 9 Champions] Doubles,1c|[Gen 9 Champions] BSS Reg M-C,5e|[Gen 9 Champions] Random Doubles Battle,4f|[Gen 9 Champions] VGC 2026 Reg M-C,5e|[Gen 9 Champions] VGC 2026 Reg M-C (Bo3),1e|[Gen 9 Champions] VGC 2026 Reg M-B,5c|[Gen 9 Champions] VGC 2026 Reg M-B (Bo3),1c|[Gen 9 Champions] Custom Game,c';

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
test('battle rooms: random battles, VGC regulations, and nothing else', () => {
  assert.equal(roomFormat('battle-gen9championsvgc2026regmc-2472123'), 'gen9championsvgc2026regmc');
  for (const room of ['battle-gen9randombattle-12345', 'battle-gen9randombattle-2472123456-abcpw'])
    assert.ok(isBattleRoom(room) && isRandomRoom(room) && !isDoublesRoom(room), room);
  for (const room of ['battle-gen9championsvgc2026regmc-1', 'battle-gen9championsvgc2027regmd-88-pw'])
    assert.ok(isBattleRoom(room) && isDoublesRoom(room) && !isRandomRoom(room), room);
  for (const room of [
    'battle-gen9championsvgc2026regmcbo3-1',
    'battle-gen9ou-1',
    'battle-gen9championsrandomdoublesbattle-4',
    'lobby',
    '',
    undefined,
  ])
    assert.ok(!isBattleRoom(room) && !isDoublesRoom(room), String(room));
  assert.ok(
    isVgcFormat('gen9championsvgc2026regmc') &&
      !isVgcFormat('gen9championsvgc2026regmcbo3') &&
      !isVgcFormat('gen9vgc2026regi'),
  );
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
    },
    {
      id: 1931733,
      title: 'round-team',
      format: 'gen9championsvgc2026regmb',
      formatName: '[Gen 9 Champions] VGC 2026 Reg M-B',
    },
    {id: 77, title: 'ou stall', format: 'gen9ou', formatName: '[Gen 9] OU'},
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
