import {defineConfig} from 'vite';
import {readFileSync} from 'node:fs';
import {ASSETS_BASE} from './src/assets.mjs';
const {version} = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
// Upstream builds these circular modules together. ESM needs aliases evaluated
// lazily; keep the pinned vendor files untouched and adapt only at build time.
//
// The same step points the renderer at the assets bucket (v1.55.0; src/assets.mjs). The pinned files name Showdown's
// server in four ways, and each is replaced here. `swap` stops the build when a line it expects is gone, so an update
// of the pinned files can never quietly send the app back to Showdown's server.
const swap = (source, from, to, file) => {
  if (!source.includes(from)) throw new Error(`vite.config.js: ${file} no longer has the line "${from}"`);
  return source.replaceAll(from, to);
};
export const upstreamEsm = {
  name: 'upstream-animation-aliases',
  enforce: 'pre',
  transform(source, id) {
    if (!id.includes('/vendor/pokemon-showdown/')) return;
    // Bundlers can inject a require shim; that must not activate Node-only globals.
    source = source.replaceAll("if (typeof require === 'function')", 'if (false)');
    if (id.endsWith('/battle-dex.ts')) {
      // Every sprite, icon sheet, type picture, trainer and background address starts with one of these two.
      source = swap(
        source,
        "return `${prefix}//${window.Config ? Config.routes.client : 'play.pokemonshowdown.com'}/`;",
        `return ${JSON.stringify(ASSETS_BASE)};`,
        'battle-dex.ts',
      );
      source = swap(
        source,
        "return `${protocol}//${window.Config ? Config.routes.client : 'play.pokemonshowdown.com'}/fx/`;",
        `return ${JSON.stringify(`${ASSETS_BASE}fx/`)};`,
        'battle-dex.ts',
      );
    }
    if (id.endsWith('/battle-animations.ts')) {
      // Upstream prefixes effect sprite URLs only if window.Dex exists while this module evaluates.
      // In our ESM graph battle-dex is still in its import cycle at that point, so prefix unconditionally.
      source = swap(source, 'if (!window.Dex || !Dex.resourcePrefix) return;', '', 'battle-animations.ts');
      source = swap(
        source,
        'BattleEffects[id].url = Dex.fxPrefix + BattleEffects[id].url;',
        `BattleEffects[id].url = ${JSON.stringify(`${ASSETS_BASE}fx/`)} + BattleEffects[id].url;`,
        'battle-animations.ts',
      );
      // Upstream writes this one address with two slashes. Showdown's server reads that as one; a bucket does not.
      source = swap(
        source,
        '${Dex.resourcePrefix}/sprites/misc/',
        '${Dex.resourcePrefix}sprites/misc/',
        'battle-animations.ts',
      );
    }
    if (id.endsWith('/battle-animations-moves.ts')) {
      source = source.replace(
        /(anim|prepareAnim): (BattleOtherAnims\.\w+\.anim),/g,
        '$1(...args) { return $2(...args); },',
      );
      // The backgrounds some moves flash (space, weather, caves) are written with Showdown's server in each line.
      source = swap(source, 'https://${Config.routes.client}/', ASSETS_BASE, 'battle-animations-moves.ts');
    }
    return source;
  },
};
export default defineConfig({
  base: './',
  define: {__APP_VERSION__: JSON.stringify(version)},
  plugins: [upstreamEsm],
  // TEST_SERVER=1 is set for the dev server the browser tests run against. It switches off the connection Vite's own
  // code in the page keeps to the dev server. Over that connection the page is told to load itself again when a file
  // changes, and it loads itself again when the connection is lost and comes back. A test page must never be loaded
  // again under a test: CI run #288 failed three WebKit tests that way on 2026-12-05 (v1.55.6).
  server: {allowedHosts: ['terminal.local'], ...(process.env.TEST_SERVER ? {ws: false} : {})},
  // The damage calculator is loaded on its own while the app runs (views/calc.js). Named here, the dev server gets it
  // ready when it starts, and never has to stop a page that asks for it later.
  optimizeDeps: {include: ['@smogon/calc']},
  build: {target: 'es2020'},
});
