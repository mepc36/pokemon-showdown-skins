import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ASSETS_BASE, SHOWDOWN_BASE, assetPath, missingAssetWarning} from '../src/assets.mjs';
import {TRACKS, cryFile} from '../src/music.js';
import {upstreamEsm} from '../vite.config.js';

// v1.55.0 (Martin, 2026-12-05): the app's pictures and sounds come from his own S3 bucket, not from Showdown's server.
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
// A picture or sound address at Showdown's server, in any of the ways the pinned files write it.
const atShowdown =
  /play\.pokemonshowdown\.com\/(sprites|fx|audio)\b|\$\{Config\.routes\.client\}\/(sprites|fx|audio)\b/;
const built = async name =>
  upstreamEsm.transform(await read(`vendor/pokemon-showdown/${name}`), `/app/vendor/pokemon-showdown/${name}`);

test('the bucket address is one https address that ends with a slash', () => {
  assert.match(ASSETS_BASE, /^https:\/\/[a-z0-9.-]+\.amazonaws\.com\/$/);
  assert.notEqual(ASSETS_BASE, SHOWDOWN_BASE);
});

test('assetPath gives the path of a bucket file and null for any other address', () => {
  assert.equal(assetPath(`${ASSETS_BASE}sprites/ani/pikachu.gif`), 'sprites/ani/pikachu.gif');
  assert.equal(assetPath(`${ASSETS_BASE}sprites/itemicons-sheet.png?v1`), 'sprites/itemicons-sheet.png');
  assert.equal(assetPath(`${ASSETS_BASE}sprites/types/Tera%20Fire.png`), 'sprites/types/Tera Fire.png');
  assert.equal(assetPath(`${ASSETS_BASE}sprites/ani/100%.gif`), 'sprites/ani/100%.gif');
  assert.equal(assetPath(`${SHOWDOWN_BASE}sprites/ani/pikachu.gif`), null);
  assert.equal(assetPath(`${ASSETS_BASE}audio/cries/pikachu.mp3`), 'audio/cries/pikachu.mp3');
  assert.equal(assetPath('http://127.0.0.1:4173/audio/cries/pikachu.mp3'), null);
  assert.equal(assetPath(undefined), null);
  assert.equal(assetPath(''), null);
});

test('the warning line names the file and the workflow that fetches it', () => {
  const line = missingAssetWarning('sprites/ani/newmon.gif');
  assert.ok(line.includes('sprites/ani/newmon.gif') && line.includes('Sync assets to the bucket'), line);
});

test('the built renderer reads sprites, icons, effects and backgrounds from the bucket', async () => {
  const dex = await built('battle-dex.ts');
  assert.ok(
    dex.includes(`return ${JSON.stringify(ASSETS_BASE)};`) &&
      dex.includes(`return ${JSON.stringify(`${ASSETS_BASE}fx/`)};`),
    'resourcePrefix and fxPrefix are the bucket',
  );
  const animations = await built('battle-animations.ts');
  assert.ok(
    animations.includes(`BattleEffects[id].url = ${JSON.stringify(`${ASSETS_BASE}fx/`)} + BattleEffects[id].url;`),
    'every effect sprite is prefixed with the bucket',
  );
  // A bucket reads "//sprites" as a different file name than "/sprites".
  assert.ok(
    !animations.includes('${Dex.resourcePrefix}/'),
    'no address is built with two slashes after the bucket address',
  );
  const moves = await built('battle-animations-moves.ts');
  assert.ok(!moves.includes('Config.routes.client'), "no move background is read from Showdown's server");
  assert.ok(
    moves.split(`url('${ASSETS_BASE}fx/`).length > 20 &&
      moves.includes(`url('${ASSETS_BASE}sprites/gen6bgs/bg-icecave.jpg')`),
    'move backgrounds are bucket addresses',
  );
  for (const [name, source] of [
    ['battle-dex.ts', dex],
    ['battle-animations.ts', animations],
    ['battle-animations-moves.ts', moves],
  ]) {
    assert.ok(!atShowdown.test(source), `${name} names no picture or sound at Showdown's server after the build step`);
  }
  // The other renderer files build their addresses from Dex.resourcePrefix and Dex.fxPrefix, or play no sound (the app mutes
  // Showdown's own player and plays its own files, src/music.js).
  assert.ok(!atShowdown.test(await built('battle-tooltips.ts')) && !atShowdown.test(await built('battle.ts')));
});

test('the build stops when a pinned file no longer has a line that is replaced', () => {
  assert.throws(
    () => upstreamEsm.transform('export const nothing = 1;', '/app/vendor/pokemon-showdown/battle-dex.ts'),
    /battle-dex\.ts no longer has the line/,
  );
  assert.throws(
    () => upstreamEsm.transform('export const nothing = 1;', '/app/vendor/pokemon-showdown/battle-animations-moves.ts'),
    /no longer has the line/,
  );
  assert.equal(upstreamEsm.transform('export const nothing = 1;', '/app/src/main.js'), undefined);
});

test('the stylesheets name their pictures at the bucket, and the manifest has their checksums', async () => {
  const manifest = JSON.parse(await read('vendor/manifest.json'));
  for (const [path, count] of [
    ['public/vendor/battle.css', 14],
    ['public/vendor/sim-types.css', 20],
  ]) {
    const sheet = await read(path),
      entry = manifest.find(file => file.output === path);
    assert.ok(!sheet.includes('play.pokemonshowdown.com'), `${path} names nothing at Showdown's server`);
    assert.equal(sheet.split(`url(${ASSETS_BASE}`).length - 1, count, `${path} has ${count} bucket addresses`);
    assert.equal(entry.absoluteAssetUrls, true, `${path} is marked for the address replacement at download`);
    assert.equal(createHash('sha256').update(sheet).digest('hex'), entry.sha256, `${path} matches its checksum`);
  }
  const own = await read('src/styles.css');
  assert.ok(
    !own.includes('play.pokemonshowdown.com') && own.includes(`url(${ASSETS_BASE}sprites/itemicons-sheet.png?v1)`),
    "the app's own stylesheet reads the item icons from the bucket",
  );
});

// v1.56.0 (Martin, 2026-12-05): tunes and cries are loaded from the bucket while the app runs, as pictures are. Before,
// an install downloaded 471 of them, each checked against a checksum in the manifest, and the build packed them.
test('an install downloads no sound: the manifest pins the 25 code and text files only', async () => {
  const manifest = JSON.parse(await read('vendor/manifest.json'));
  assert.equal(manifest.length, 25);
  for (const file of manifest) {
    assert.ok(file.url.startsWith('https://raw.githubusercontent.com/smogon/'), file.output);
    assert.ok(!/\.mp3$|^public\/audio\//.test(file.output) && !file.binary, file.output);
  }
  assert.ok(!(await read('scripts/fetch-vendor.mjs')).includes('arrayBuffer'), 'the installer reads text files only');
});

test('every tune and every cry is addressed at the bucket, in the two folders the sync workflow fills', async () => {
  for (const track of TRACKS) assert.match(assetPath(track.url) || '', /^audio\/[a-z0-9-]+\.mp3$/, track.url);
  for (const species of [
    {baseSpecies: 'Raichu', formeid: ''},
    {baseSpecies: 'Landorus', formeid: '-therian'},
    {baseSpecies: 'Charizard', formeid: '-megay', isMega: true},
  ])
    assert.match(assetPath(cryFile(species)) || '', /^audio\/cries\/[a-z0-9-]+\.mp3$/, species.baseSpecies);
  const workflow = await readFile(new URL('../../.github/workflows/sync-assets.yml', import.meta.url), 'utf8');
  assert.match(workflow, /for folder in audio audio\/cries; do/);
  assert.ok(workflow.includes('--include "*.mp3" --ignore-existing'), 'a sound the bucket has is never replaced');
  // The sounds are fetched by the page's own code, so nothing may name them at the app's own address any more.
  const music = await read('src/music.js');
  assert.ok(!music.includes('./audio/'), 'music.js builds no address at the app itself');
});

test('the sync workflow copies every folder the app reads pictures from', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/sync-assets.yml', import.meta.url), 'utf8');
  const sheets = [
    await read('public/vendor/battle.css'),
    await read('public/vendor/sim-types.css'),
    await read('src/styles.css'),
  ].join('\n');
  const folders = new Set(
    [...sheets.matchAll(new RegExp(`url\\(${ASSETS_BASE.replaceAll('.', '\\.')}([a-z0-9/-]+)/[^/)]+\\)`, 'g'))].map(
      match => match[1],
    ),
  );
  assert.deepEqual([...folders].sort(), ['fx', 'sprites', 'sprites/typeicons']);
  for (const folder of [
    'fx',
    'sprites/typeicons',
    'sprites/ani',
    'sprites/ani-back',
    'sprites/gen5',
    'sprites/gen5-back',
    'sprites/gen6bgs',
    'sprites/types',
    'sprites/categories',
    'sprites/misc',
    'sprites/trainers',
  ]) {
    assert.match(workflow, new RegExp(`for folder in[^;]*\\s${folder}[\\s;]`), `${folder} is in the workflow's list`);
  }
  const only = workflow.match(/--only ([^\n|]+)/)?.[1] || '';
  for (const sheet of ['pokemonicons-sheet.png', 'pokemonicons-pokeball-sheet.png', 'itemicons-sheet.png'])
    assert.ok(only.split(/\s+/).includes(sheet) && workflow.includes(`--include "/${sheet}"`), sheet);
});

test("the sync workflow's AWS sign-in lasts as long as the job may run", async () => {
  // 2026-12-05: the first upload ran past the default one hour, and every copy after that failed with "ExpiredToken".
  const workflow = await readFile(new URL('../../.github/workflows/sync-assets.yml', import.meta.url), 'utf8');
  const minutes = Number(workflow.match(/^ {4}timeout-minutes: (\d+)$/m)?.[1]),
    seconds = Number(workflow.match(/^ {10}role-duration-seconds: (\d+)$/m)?.[1]);
  assert.ok(
    minutes > 0 && seconds >= minutes * 60,
    `the job may run ${minutes} minutes and the sign-in lasts ${seconds} seconds`,
  );
});

test('the stand-in pictures are named as their files are, each with the size of its picture', async () => {
  // src/battle-data.ts hands `frontInAni` to Showdown's renderer, which then reads sprites/ani/NAME.gif for the front
  // picture of each. The folder is in the sync workflow's list (the test above). src/renderer.js gives your own side
  // the front picture for these and for the Megas of `noBack`.
  const standIns = JSON.parse(await read('src/sprite-stand-ins.json'));
  assert.match(standIns.checked, /^\d{4}-\d{2}-\d{2}$/);
  const entries = Object.entries(standIns.frontInAni);
  assert.ok(entries.length > 0);
  for (const [name, size] of entries) {
    assert.match(name, /^[a-z0-9]+-[a-z0-9]+$/, `${name} is a picture's name: lower case, one dash before the form`);
    assert.deepEqual(Object.keys(size), ['w', 'h'], name);
    assert.ok(Number.isInteger(size.w) && Number.isInteger(size.h) && size.w > 0 && size.h > 0, name);
  }
  assert.deepEqual(standIns.frontInAni['staraptor-mega'], {w: 90, h: 87});
  assert.ok(standIns.noBack.length > 0);
  for (const name of standIns.noBack) {
    assert.match(name, /^[a-z0-9]+-[a-z0-9]+$/, name);
    assert.ok(!(name in standIns.frontInAni), `${name} is in one list only`);
  }
});
