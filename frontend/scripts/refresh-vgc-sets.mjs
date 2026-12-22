import {mkdir, writeFile, rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {vgcSnapshot, VGC_SETS_PATH} from '../src/vgc-sets.mjs';

// Writes public/data/champions-vgc-sets.json, the copy of the VGC sets data shipped with the app (src/vgc-sets.mjs):
// Smogon's Champions sets file as it stood at its last change, or at a given commit of smogon/damage-calc.
// The app keeps the data up to date by itself in the browser, so this is only needed to ship a newer copy.
//   node scripts/refresh-vgc-sets.mjs [full commit SHA]
const ref = process.argv[2] || '';
if (ref && !/^[a-f0-9]{40}$/.test(ref)) throw new Error('Use a full upstream commit SHA');
const get = async url => {
  const response = await fetch(url, {credentials: 'omit', signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error(`Snapshot fetch failed: ${response.status}`);
  return response;
};
const api = 'https://api.github.com/repos/smogon/damage-calc';
// The last change to the sets file itself, at or before the given commit.
const [latest] = await (
  await get(`${api}/commits?path=${encodeURIComponent(VGC_SETS_PATH)}&per_page=1${ref ? `&sha=${ref}` : ''}`)
).json();
if (!/^[a-f0-9]{40}$/.test(latest?.sha || '')) throw new Error('Invalid upstream commit');
const text = await (
  await get(`https://raw.githubusercontent.com/smogon/damage-calc/${latest.sha}/${VGC_SETS_PATH}`)
).text();
const snapshot = vgcSnapshot({
  text,
  commit: latest.sha,
  updatedAt: latest.commit.committer.date,
  retrievedAt: new Date().toISOString(),
  sha256: createHash('sha256').update(text).digest('hex'),
});
const directory = new URL('../public/data/', import.meta.url);
await mkdir(directory, {recursive: true});
const target = new URL('champions-vgc-sets.json', directory);
await writeFile(new URL('champions-vgc-sets.json.tmp', directory), JSON.stringify(snapshot) + '\n');
await rename(new URL('champions-vgc-sets.json.tmp', directory), target);
console.log(
  `Saved the VGC sets of ${Object.keys(snapshot.pokemon).length} Pokémon from ${latest.sha} to ${fileURLToPath(target)}`,
);
