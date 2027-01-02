import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {
  FORMATS,
  RANDOM,
  VGC,
  VGC_BO3,
  formatOf,
  vgcRegulation,
  randomChallengeFormat,
  isRandomChallenge,
} from '../src/formats.mjs';
import {isBattleRoom, isDoublesRoom, isRandomRoom, isVgcFormat, hasTotalClock} from '../src/protocol.mjs';

test('every format has its own key, and an id belongs to one format at most', () => {
  assert.equal(new Set(FORMATS.map(format => format.key)).size, FORMATS.length);
  for (const id of [
    'gen9randombattle',
    'gen9championsvgc2026regmc',
    'gen9championsvgc2026regmcbo3',
    'gen9championsvgc2027regb',
    'gen9ou',
    '',
  ])
    assert.ok(FORMATS.filter(format => format.matches(id)).length <= 1, id);
});

test('Gen 9 Random Battle is one fixed id; a VGC regulation is any year and letters; its best-of-three is a format of its own', () => {
  assert.equal(formatOf('gen9randombattle'), RANDOM);
  assert.equal(RANDOM.matches(RANDOM.id), true);
  assert.equal(formatOf('gen9championsvgc2026regmc'), VGC);
  assert.equal(formatOf('gen9championsvgc2027regb'), VGC);
  assert.equal(formatOf('gen9championsvgc2026regmcbo3'), VGC_BO3);
  assert.equal(formatOf('gen9championsvgc2027regbbo3'), VGC_BO3);
  for (const id of [
    'gen9championsvgc2026regmcbo5',
    'gen9vgc2026regf',
    'gen9randomdoublesbattle',
    'gen8randombattle',
    '',
    null,
    undefined,
  ])
    assert.equal(formatOf(id), null, String(id));
});

test('a battle room is recognised by the format in its id', () => {
  assert.equal(isBattleRoom('battle-gen9randombattle-2481632759'), true);
  assert.equal(isRandomRoom('battle-gen9randombattle-2481632759'), true);
  assert.equal(isDoublesRoom('battle-gen9randombattle-2481632759'), false);
  assert.equal(isBattleRoom('battle-gen9championsvgc2026regmc-2481632760'), true);
  assert.equal(isRandomRoom('battle-gen9championsvgc2026regmc-2481632760'), false);
  assert.equal(isDoublesRoom('battle-gen9championsvgc2026regmc-2481632760'), true);
  assert.equal(isVgcFormat('gen9championsvgc2026regmc'), true);
  assert.equal(isBattleRoom('battle-gen9championsvgc2026regmcbo3-1'), true);
  assert.equal(isDoublesRoom('battle-gen9championsvgc2026regmcbo3-1'), true);
  for (const room of ['battle-gen9ou-1', 'lobby', '', null]) {
    assert.equal(isBattleRoom(room), false, String(room));
    assert.equal(isRandomRoom(room), false, String(room));
    assert.equal(isDoublesRoom(room), false, String(room));
  }
});

test('the facts the app asks for are filled in', () => {
  assert.equal(RANDOM.doubles, false);
  assert.equal(VGC.doubles, true);
  assert.equal(RANDOM.label, 'Random Battle');
  assert.equal(RANDOM.ladderName, 'Gen 9 Random Battle');
  assert.match(RANDOM.setsRulesPath, /^data\/random-battles\/gen\d+\/sets\.json$/);
  // The server names the VGC regulation, so the app holds no id, label or ladder name for it.
  assert.deepEqual([VGC.id, VGC.label, VGC.ladderName, VGC.setsRulesPath], [null, null, null, null]);
  assert.deepEqual([VGC_BO3.id, VGC_BO3.label, VGC_BO3.ladderName, VGC_BO3.setsRulesPath], [null, null, null, null]);
  assert.equal(VGC_BO3.doubles, true);
  // Only a best-of-three is played as a series of games.
  assert.deepEqual([RANDOM.series, VGC.series, VGC_BO3.series], [0, 0, 3]);
});

test('a VGC format tells its regulation: the year and the letters, in best-of-one and in best-of-three', () => {
  assert.deepEqual(vgcRegulation('gen9championsvgc2026regmd'), {year: 2026, letters: 'md'});
  assert.deepEqual(vgcRegulation('gen9championsvgc2026regmdbo3'), {year: 2026, letters: 'md'});
  assert.deepEqual(vgcRegulation('gen9championsvgc2027regb'), {year: 2027, letters: 'b'});
  for (const id of ['gen9randombattle', 'gen9vgc2026regf', '', null, undefined]) assert.equal(vgcRegulation(id), null);
});

test('formats.mjs is the only source file whose code writes a format id', async () => {
  // A line that is only a comment may name a format; code may not. This keeps a change of generation to one file.
  const written = [];
  for (const [folder, files] of [
    ['../src/', await readdir(new URL('../src/', import.meta.url))],
    ['../src/views/', await readdir(new URL('../src/views/', import.meta.url))],
    ['../scripts/', await readdir(new URL('../scripts/', import.meta.url))],
  ]) {
    for (const file of files.filter(name => /\.(js|mjs|cjs)$/.test(name) && name !== 'formats.mjs')) {
      const lines = (await readFile(new URL(`${folder}${file}`, import.meta.url), 'utf8')).split('\n');
      lines.forEach((line, at) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        if (/gen\d+randombattle|gen\d+championsvgc|random-battles\/gen\d+/.test(line.replace(/\/\/.*$/, '')))
          written.push(`${file}:${at + 1}`);
      });
    }
  }
  assert.deepEqual(written, []);
});

// v1.96.0: the clock of a Random Battle challenge, as custom rules after "@@@" (Dex.formats.validate on the server).
test('a Random Battle challenge writes its clock as three timer rules, and only timer rules keep it a Random Battle', () => {
  assert.equal(
    randomChallengeFormat(150),
    'gen9randombattle@@@Timer Starting = 150,Timer Max Per Turn = 150,Timer Max First Turn = 150',
  );
  for (const format of [
    'gen9randombattle',
    randomChallengeFormat(90),
    'gen9randombattle@@@Timer Starting=300',
    '[Gen 9] Random Battle@@@Timer Grace = 30,DC Timer,!Timer Accelerate,Timeout Auto Choose',
  ])
    assert.equal(isRandomChallenge(format), true, format);
  for (const format of [
    '',
    null,
    'gen9ou',
    'gen9ou@@@Timer Starting = 150',
    'gen9randombattle@@@Dynamax Clause',
    'gen9randombattle@@@Timer Starting = 150,-Pikachu',
    'gen9randombattle@@@',
    'gen9randombattle@@@Timer Starting = 150@@@Dynamax Clause',
    'gen9championsvgc2026regmc@@@Timer Starting = 150',
  ])
    assert.equal(isRandomChallenge(format), false, String(format));
});

// v1.108.0: a VGC format's turn clock is shorter than the player's total time, so its battle view shows both.
test('every VGC format has a total clock beside the turn clock, and a Random Battle has one clock', () => {
  assert.equal(hasTotalClock('battle-gen9randombattle-1'), false);
  assert.equal(hasTotalClock('battle-gen9championsvgc2026regmc-1'), true);
  assert.equal(hasTotalClock('battle-gen9championsvgc2026regmdbo3-1'), true);
  assert.equal(hasTotalClock(''), false);
  assert.equal(hasTotalClock('battle-gen9ou-1'), false);
  for (const format of FORMATS) assert.equal(typeof format.totalClock, 'boolean', format.key);
});
