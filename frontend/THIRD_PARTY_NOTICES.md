# Third-party notices

This independent example is not an official Pokémon Showdown product.

- Pokémon Showdown client: https://github.com/smogon/pokemon-showdown-client. Exact revision in `vendor/upstream.json`. The client is AGPL-3.0; battle replay/animation source files carry MIT/CC0 notices and specific exceptions. Upstream notices are preserved. The full client license is in `vendor/CLIENT-LICENSE` and the source distribution's `LICENSE`. This example is distributed under AGPL-3.0, with these upstream notices preserved.
- Pokémon Showdown simulator text data: https://github.com/smogon/pokemon-showdown, exact revision in `vendor/upstream.json`; MIT license in `vendor/SERVER-LICENSE`.
- `@pkmn/dex` 0.10.11: https://github.com/pkmn/ps, MIT; incorporates Pokémon Showdown data.
- pkmn/randbats simulation statistics: https://github.com/pkmn/randbats, MIT license in `vendor/RANDBATS-LICENSE`; exact source revision and dates in `public/data/gen9randombattle.json`.
- `@smogon/calc` 0.12.0: https://github.com/smogon/damage-calc, MIT. The damage calc view's numbers come from it.
- Smogon's Pokémon Champions VGC sets: the sets file of https://github.com/smogon/damage-calc (`src/js/data/sets/champions.js`); exact source revision and dates in `public/data/champions-vgc-sets.json`. The sets named after a regulation are Smogon's written sets and are copyrighted by Smogon and its contributors; they are used with Smogon's permission, which Martin asked for and got (2026-12-22).
- jQuery 3.7.1: https://jquery.com, MIT.
- The upstream Caja HTML/CSS sanitizers retain their upstream terms. See the upstream client repository and the original Google Caja project (Apache-2.0).
- Sprites, trainer artwork, backgrounds and effects are requested at runtime from the S3 bucket `showdownpro-assets` (`https://showdownpro-assets.s3.amazonaws.com/`), which holds unchanged copies of the files that `play.pokemonshowdown.com` serves; `.github/workflows/sync-assets.yml` copies them from that host. The battle tunes and Pokémon cries (MP3) are requested at runtime from the same bucket, as the pictures are; they are not included in the static output or the source archive. These assets are not relicensed as original artwork. Pokémon characters and artwork remain the property of their respective rights holders. The renderer's source-code license does not cover all visual/audio assets. Effect-specific exceptions are preserved in the header of `battle-animations.ts`.
- Google Fonts serves DM Sans and Space Grotesk under the fonts' respective open font licenses.

The downloadable source archive includes the pinned vendored code used to build this app. The build-time adapters are documented in `README.md` and `vite.config.js`.
