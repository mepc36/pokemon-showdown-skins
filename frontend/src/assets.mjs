// Where the app's pictures and sounds come from (v1.55.0; Martin, 2026-12-05: "uncouple as much as possible").
// They were read from Showdown's server, play.pokemonshowdown.com. They now come from Martin's own S3 bucket, which
// the workflow .github/workflows/sync-assets.yml fills from Showdown's server. The bucket keeps Showdown's paths, so
// "sprites/ani/pikachu.gif" there is the same file as on Showdown's server.
//
// This is the only place the bucket's address is written as code. These read it:
//   - vite.config.js puts it into the pinned renderer when the app is built (sprites, move effects, backgrounds);
//   - scripts/fetch-vendor.mjs puts it into the two pinned stylesheets it downloads (weather pictures, type icons);
//   - src/music.js builds the address of every tune and cry from it (v1.56.0).
// Two files hold the address as plain text, because nothing builds them: public/vendor/battle.css and
// public/vendor/sim-types.css, plus one line of src/styles.css (the item icons). test/assets.test.mjs fails when any
// of them names another address.
// To move to another bucket: change the line below, replace the old address in those files, and update the two
// stylesheets' checksums in vendor/manifest.json.
export const ASSETS_BASE = 'https://showdownpro-assets.s3.amazonaws.com/';

// Showdown's server, as the pinned files name it. Only the build and the tests use this, to find what to replace.
export const SHOWDOWN_BASE = 'https://play.pokemonshowdown.com/';

// The path of a bucket file inside the bucket ("sprites/ani/pikachu.gif"), or null for any other address.
export function assetPath(address) {
  if (typeof address !== 'string' || !address.startsWith(ASSETS_BASE)) return null;
  const path = address.slice(ASSETS_BASE.length).split(/[?#]/)[0];
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

// The line the Errors view shows when a file does not load from the bucket. The app has no second place to load it
// from: a new Pokémon's sprite reaches the bucket only when the sync workflow runs.
export const missingAssetWarning = path =>
  `Could not load ${path} from the assets bucket. If Showdown has added it, run "Sync assets to the bucket" on GitHub.`;
