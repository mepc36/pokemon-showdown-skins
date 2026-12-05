// Writes src/champions-moves.json: every move whose numbers differ in Pokémon Champions from plain Gen 9.
// Run it against a built checkout of the Showdown server (github.com/smogon/pokemon-showdown, after `node build`):
//   node scripts/refresh-champions.cjs /path/to/pokemon-showdown
// The server's own data is the source (data/mods/champions). Only the fields a move page shows are kept, and only
// where they differ: power, accuracy, base PP, type, category, priority, target and the two descriptions.
const {writeFileSync} = require('node:fs');
const {execSync} = require('node:child_process');
const path = require('node:path');
const root = process.argv[2];
if (!root) {
  console.error('Give the path of a built pokemon-showdown checkout.');
  process.exit(1);
}
const {Dex} = require(path.join(path.resolve(root), 'dist/sim'));
const base = Dex.mod('gen9'),
  champions = Dex.mod('champions');
const fields = ['basePower', 'accuracy', 'pp', 'type', 'category', 'priority', 'target', 'shortDesc', 'desc'];
const moves = {};
for (const move of base.moves.all()) {
  const changed = champions.moves.get(move.id);
  if (!changed.exists || (move.id.startsWith('hiddenpower') && move.id !== 'hiddenpower')) continue;
  const differs = fields.filter(field => JSON.stringify(move[field]) !== JSON.stringify(changed[field]));
  if (differs.length) moves[move.id] = Object.fromEntries(differs.map(field => [field, changed[field]]));
}
let commit = '';
try {
  commit = execSync('git rev-parse HEAD', {cwd: root}).toString().trim();
} catch {}
const target = path.join(__dirname, '../src/champions-moves.json');
writeFileSync(
  target,
  JSON.stringify({
    source: {repository: 'https://github.com/smogon/pokemon-showdown', commit, path: 'data/mods/champions'},
    moves,
  }) + '\n',
);
console.log(`${Object.keys(moves).length} moves written to ${target}`);
