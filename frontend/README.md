# Showdown controller — minimal example

A static frontend for one **Gen 9 Random Battle** at a time, using the official Pokémon Showdown server and the existing account `mepc36363636`. It owns its controls and WebSocket connection; it does not query or modify the official site's DOM.

## What you can test now

The app opens in a clearly labelled offline display fixture. It shows the official battlefield and sprites, four moves, six slots for either team, and the controller focus behavior. Selecting something in the fixture shows a local confirmation; **no opponent, battle, or matchmaking request is created**.

The implemented live path is connect → authorize on Showdown → confirm identity → block registered bots → search → answer battle requests → finish → replay locally or search again. The live acceptance test is **not yet verified**: the owner confirmed OAuth login works on November 4, 2026; a complete controller battle and disconnect recovery still need acceptance testing.

Authentication configuration and the documented [userscript fallback](docs/authentication.md) are described separately. OAuth remains the active approach; no userscript or backend is needed for it.

## Hosted testing

Main deployment: https://mepc36.github.io/pokemon-showdown-skins/

1. Open it in Safari on the iPad and tap the page once for music.
2. Try the D-pad, A, B, and X in the offline fixture.
3. Open **Controller check** and press each button. Save any button numbers the app should ignore.
4. Both teams stay visible beneath the battlefield; use **More controls** for occasional actions.

The light controls, pink focus outline, type colors, icons, HP strips, and Grumpig/Landorus preview follow the supplied userscript and screenshot. The active Pokémon’s **Tera type** is always visible beside its HP, with a direct toggle when Terastallize is available. **Cancel** appears beside the move heading while a submitted choice can be cancelled. **More controls** expands one row with timer, rating, forfeit, setup, controller check and source; Replay appears after battle end. All six of your Pokémon can receive focus, including active or fainted slots; A opens details when switching is unavailable, and R3 opens details for the focused slot. Both teams have permanent six-slot rows. Every opponent slot is navigable, including fainted and unrevealed Pokémon; A or R3 opens details. The inspector reads public reveals from the pinned renderer, stays in sync with playback, and resets when a battle is rebuilt or replaced. Unknown slots, moves, abilities, items and Tera types are not filled from random-team sets. See [the component map](docs/showdown-components.md) for the inspected official HTML and its equivalents here.

Highlight one of the four battle moves and press **R3 / I** for power, accuracy, PP, priority, contact, target and effects. This is the only move-detail entry point. **B / Escape** closes directly to that move. Long descriptions use left/right sibling pages, never scrolling. Pokémon move lists contain only names and types; they cannot open nested details. The redundant **Team info**, **All moves**, and **Move info** buttons are removed.

Pokémon details now include **Speed**. Your unmodified stat comes from the latest private team request. For your current active Pokémon, **Speed (modified)** reuses Showdown's calculation for boosts, paralysis, items, abilities and field effects. It appears only when playback has caught up and the request and displayed active Pokémon agree. Bench, fainted and replay states do not get a misleading modified value. Missing private stats stay unknown; Transform uses Showdown's estimate instead of claiming the original stat is current.

Opponents show **Speed (estimate)** using the pinned Showdown tooltip calculator: for example, level 82 Raikou displays **193 or 236**, before external modifiers. This is a species/level estimate, not a revealed stat or a prediction of turn order. Unrevealed slots stay unknown. Both teams are always visible. Highlight a slot, then press **R3 / I**; **A / Enter** also opens opponent details. No extension, backend, new network dependency, or live Showdown DOM access is needed. See [the component map](docs/showdown-components.md#speed-and-possible-random-battle-sets) for the source and possible-set follow-up.

The fixture is deliberately small. It does not simulate a battle or prove live login, reconnect, iPad audio, or hardware mapping.

Validation includes automated protocol/input/information tests, a production build, and the landscape browser checks described below, including renderer integration assertions. These cover public reveals, snapshot/room resets, both player perspectives, the Raikou Speed example, boosts/Choice Scarf/paralysis rounding, Tailwind, and replay guards. Earlier connection testing reached Showdown's anonymous login challenge. The owner has confirmed OAuth login. A complete authenticated battle and physical-controller acceptance test have not been verified.

## Enable live login

An existing Showdown player account is separate from an application's public client ID. Do not copy another application's ID, scrape login cookies, or put your password in this project.

1. Use the approved ID `884f404fc4be81e1d3eb`. It is configured in this branch's `public/config.json`; on the current live site, paste it into **Setup → Public application ID → Save setup**. No merge is required for that browser-local setting.
2. Press **Connect to Showdown**, then **Sign in with Showdown**. Keep the app tab open. Sign in to `mepc36363636` on Showdown's own page and authorize **showdown_skins**.
3. Confirm **Signed in as mepc36363636**, then reload before matchmaking to check that authorization is reused.
4. Press **Find Random Battle** only when ready to finish a real ladder match.

Showdown's authorization page recognizes this ID as **showdown_skins by mepc36363636**, and its API permits the `https://mepc36.github.io` origin. This checks the registration; it does not prove an authenticated battle. The primary [OAuth documentation](https://github.com/smogon/pokemon-showdown-loginserver/blob/master/OAUTH.md) describes the callback and token flow.

The callback is `auth-callback.html` beside `index.html`. Its query string is cleared immediately. The app verifies callback origin, popup source, and a random state value. Passwords never enter this app. An OAuth token is saved in this browser's local storage to reconnect and refresh authorization; **Clear saved sign-in** removes it locally. Tokens are not committed or logged. Showdown's authorization settings can revoke the authorization itself.

## Controller mapping

This follows the actual mappings in `console-skin.user.js`, not the stale header comment. Different controller connection modes may report different indices.

| Button index | Action |
| --- | --- |
| 12 / 13 / 14 / 15 | Up / down / left / right |
| 1 | Confirm (A in the existing setup) |
| 0 | Undo / close dialog (B) |
| 3 | Toggle Terastallize (X) |
| 8 | Unbound (music is always enabled) |
| 9 | Forfeit confirmation (Start) |
| 10 | Reveal controls and focus the single Timer toggle (L3); A toggles |
| 11 | Focused battle move or Pokémon information (R3) |
| 5 | Unbound (R1) |

Arrow keys and Enter work too. Escape cancels; X toggles the visible Tera control; T reveals the timer toggle; I opens information. In a Pokémon panel, left/right changes pages and up/down cycles the six slots on the current team, resetting to Overview. B closes directly to the original battle-screen control. R3 does nothing inside a panel. Directional inputs repeat; confirm acts once per press. The diagnostics screen reports received keys, button edges, and stick directions. Ignoring a button only disables **this app's** reaction; it cannot suppress iPadOS-reserved actions.

## Cancel while waiting for the opponent

Move and switch selections are submitted immediately, as on the official Showdown client. While a choice is pending and the request allows cancellation, **Cancel** is visible beside the move heading. Selecting a choice focuses Cancel; **A / Enter** on that button or **B / Escape** sends the existing Showdown `/undo` command with the current request ID. No extra confirmation step or local selection state is added.

This uses Showdown's existing cancellation behavior: the choice has already been sent, but can be withdrawn before the turn proceeds if the server still permits it. The server may reject a late cancellation. Cancel is hidden when there is no pending choice, when `noCancel` applies, during recovery, or after battle end. Cancelling restores focus to the selected move where possible. The offline fixture never sends choices, so it has no live Cancel state.

## Reconnect behavior

- Retain only the current battle room ID across reloads; do not persist a choice to resend.
- Reconnect with backoff, request an assertion for the **new** challenge, wait for `updateuser`, and rejoin the room.
- Rebuild the renderer from server history. Lock choices until a current `request` arrives.
- Process `request` and `sentchoice` within the same packet before rendering controls. A previously submitted choice remains pending.
- Send choices with their current `rqid`. Never automatically replay a move or start another search after a connection drop.
- A successful undo has no dedicated acknowledgement; unlock locally, as the official client does. The server can still reject a late undo or choice.
- If iPadOS suspends Safari long enough for the battle timer to expire, reconnect cannot restore the lost time or undo the result.

## Run and build

Node 22+ and Python 3 are needed for the build. The deployed output needs only static HTTPS hosting.

```sh
cd frontend
npm ci
npm test
npm run dev
```

For a standalone source ZIP, run the commands from the extracted directory and omit `cd frontend`.

For a local Cancel UI check, open `/test/cancel.html`, choose **Connect to Showdown**, select a move, then use **Cancel** or **B / Escape**. This explicitly labelled fixture replaces only the WebSocket transport with a simulation and displays the emitted `/choose` and `/undo` commands; it never opens a live match.

For the real renderer integration checks and tablet/phone layout fixtures, open `/test/renderer.html` on the local dev server and press **Run renderer checks**. This test page is not included in the production app.

`npm run build` creates `dist/`, including a downloadable source archive. `npm ci` downloads exact upstream revisions and checks their SHA-256 hashes. Downloads are skipped when the checked files already exist. `package-lock.json` pins npm dependencies.

In the existing skins repository, the app lives under `frontend/`; the original userscripts remain in `skins/`. The Pages workflow belongs at the repository root as `.github/workflows/controller-frontend.yml`. It tests PRs and uploads a static-build artifact. Frontend changes merged into `main` are tested, built, and deployed to Pages automatically. Manual **Controller frontend → Run workflow → deploy** remains available. Pages is already enabled through **Settings → Pages → GitHub Actions**, and the owner made this repository public. The same `dist/` can be hosted by the existing martinconnor.com pipeline.

## Acceptance test on the actual iPad

With the approved client ID configured:

1. Log in as `mepc36363636`; verify that Find Random Battle is available.
2. Start a Random Battle and complete it using the controller, including a normal move, switch, forced switch, and Terastallize when available.
3. While waiting for an opponent, briefly interrupt and restore the connection. Confirm the submitted choice stays pending and is not resent.
4. Briefly disable and restore Wi-Fi; recover the same battle. Also reload the page and sign back in. Do this with the battle timer in mind.
5. Try undo, timer on/off, forfeit confirmation, and end-of-battle replay. Confirm all controls can be reached without touch.
6. After the initial tap, check music through a second battle. Test Safari backgrounding and both portrait and landscape.

## Deliberate limits of this first version

- Gen 9 Random Battle singles only; one room at a time. No teambuilder, chat, challenges, doubles, or battle automation.
- `/blockbots` excludes registered ladder bots. It does not establish that every other account is a human.
- Official renderer, move effects, backgrounds, and static sprite fallback. The full animated-sprite metadata and uncommon icon variants are not packaged yet. Trainer-name avatars work; only the fixture's two legacy numeric avatars are mapped.
- Music uses one decoded Showdown track with Web Audio loop points. Track selection and sound effects are not included. Physical iPad autoplay and interruption behavior still require device testing.
- Move details use Gen 9 reference values; damage and battle-adjusted move properties are not computed. Speed uses the pinned Showdown calculator as described above. Opponent information reflects public events through the displayed turn, with approximate HP and unknown values left unknown; Speed estimates are separately labelled.
- Replay plays the current battle locally. Publishing to Showdown's replay service is not included.
- The current layout uses the supplied screenshot's large-field / move-row / team-row structure, but is not a pixel-accurate reproduction.
- Browser suspensions, networking, popup behavior, and OS-reserved buttons require actual-device testing. Automated protocol fixtures are not a substitute for completing a live human battle.

## Dependencies and architecture

`src/session.mjs` owns the wire protocol. `src/auth.mjs` handles authorization. `src/controller.mjs` handles focus and button edges. `src/renderer.js` is the small boundary around the pinned upstream renderer. `src/information.mjs` adapts its public opponent state and provides move reference data. `src/main.js` starts the app and wires buttons and events to the views in `src/views/`, which draw the UI with the stylesheet; `docs/code-map.md` says which file holds what. The full official frontend is not embedded or forked.

`vendor/manifest.json` records exact file URLs and checksums; `vendor/upstream.json` records repository revisions. Two tiny local bridge modules supply renderer configuration. A Vite transform defers circular animation aliases for ESM and removes Node-only global exports from the browser build. Copied battle CSS uses absolute official asset URLs. These are the only integration adaptations; there are no selectors aimed at the live Showdown client.

Useful primary references: [wire protocol](https://github.com/smogon/pokemon-showdown/blob/master/PROTOCOL.md), [simulator protocol](https://github.com/smogon/pokemon-showdown/blob/master/sim/SIM-PROTOCOL.md), [official client](https://github.com/smogon/pokemon-showdown-client), and [login protocol](https://github.com/smogon/pokemon-showdown-loginserver/blob/master/OAUTH.md).

See `THIRD_PARTY_NOTICES.md` for source and asset notices.

## Flat Pokémon inspection

The supported play layout is **landscape iPad**, including Safari's visible bars and AirPlay mirroring. Every battle control and inspection page must fit the visible viewport. There is **no scrolling and only one menu level**. Panels have fixed headers/footers and bounded content, not scroll containers; directional navigation never calls `scrollIntoView`.

**R3 on a roster slot** opens Overview. Your own Pokémon show known information only; possible sets are hidden. For opponents, **left/right** selects sibling pages: Overview, then each remaining possible role. **Up/down** changes Pokémon within the same team (all six slots, including fainted/unknown), wrapping and resetting to Overview. **B** closes in one press and restores the original roster focus. The page buttons also work by touch. No page opens a child menu.

Name, level, gender, type badges and known/possible ability remain in the header. Speed sits at the left of Overview’s stats and below the opponent possible-role options; estimates and current modifiers remain labelled. Overview shows HP/status, item, Tera, exact own stats, and compact known/revealed moves. Possible abilities remain explicitly labelled until revealed; they come from the matching random-battle roles or species abilities when the snapshot is unavailable. Inferred information is labelled separately and never written into the renderer's confirmed battle state.

Each opponent possible-role page shows abilities, items, Tera types and a compact move pool with names and colored type badges. Detailed move stats, effects and percentages are omitted. Expanded datasets get same-level continuation pages (at most ten moves, three abilities, three items and four Tera types per page); extended revealed move histories also get Overview continuation pages.

The bundled `public/data/gen9randombattle.json` snapshot comes from [pkmn/randbats](https://github.com/pkmn/randbats), sampled from 100,000 teams per format. Its item options remain candidates, not proof. The companion `src/set-rules.json` contains Showdown's actual role/movepool/ability/Tera definitions at the generator revision used by that snapshot. Revealed natural moves, original ability and revealed Tera eliminate incompatible definitions without using percentages. Current/changed abilities, copied moves, Transform and held items do not supply unsupported elimination evidence.

One remaining definition gives the opponent a green roster border and **Role identified** indicator in R3. If every remaining definition permits exactly the same Tera type, Overview shows **Tera · inferred** with a green border. Identifying a role does not reveal its remaining moves or select one of several permitted Tera types. All remaining role pages stay inspectable. A source-version/level mismatch disables inference; contradictory reveals restore the complete snapshot list and remove inferred certainty. Illusion can still make the displayed identity misleading. The renderer's public state remains the source of observations and resets naturally on replay/reconnect.

Refresh both data files deliberately with `npm run refresh:sets` or `npm run refresh:sets -- <full-upstream-commit-sha>`. The script verifies the immutable metadata/statistics/license and schema before replacement, and follows that revision's Showdown submodule to fetch the matching generator definitions. The snapshot carries source commit, UTC dates and SHA-256; builds do not refresh it silently. Browser fetches are same-origin with credentials omitted. Generator definitions use the existing Showdown MIT license in `vendor/SERVER-LICENSE`.

## Music continuity

The original 150-second MP3 was looping end-to-end. The pinned Showdown renderer instead loops **14.629–110.109 seconds**. `src/music.js` now decodes that same track once and uses a native looping Web Audio buffer source with those upstream boundaries: the intro plays once, then the musical segment repeats. One active source survives repeated turn updates and reconnect authentication changes. Battle end and backgrounding stop it and retain position; the next battle or foreground return resumes there if the audio context is running. Explicitly stopping the session also silences music.

A touch or trusted keypress resumes the audio context before any asynchronous download. Loading/resume completion checks current activity so late promises cannot restart an ended battle. Music is always enabled in the application, including on devices with an old saved mute setting. Any touch or trusted keypress can retry startup or recover after an OS interruption; use the TV/device volume to mute. The 19 tunes and the Pokémon cries are fetched while the app runs, from the assets bucket (`ASSETS_BASE` in `src/assets.mjs`), each when it is first needed. The bucket supplies the cross-origin allow-origin header that Web Audio fetch requires; Showdown's own audio host does not. The MP3s are not committed to Git and are not part of the build: `.github/workflows/sync-assets.yml` copies them from Showdown's host into the bucket, and `npm ci` downloads no sound. A tune or cry that does not load adds a ⚠️ warning line that names the file. A full decoded track is retained in memory for the page lifetime to avoid streaming gaps. The renderer's separate audio remains muted. Each battle plays one of the 19 tunes, and the next battle plays a different one. Safari may still require a fresh tap after an OS interruption; desktop automated tests do not establish seamless playback on a physical iPad.

## Browser regression checks

Run `npx playwright install chromium webkit`, start `npm run dev -- --host 127.0.0.1 --port 4173`, then run `npm run test:browser` and `TEST_BROWSER=webkit npm run test:browser`. `CHROMIUM_PATH` optionally selects a system browser; `TEST_BASE_URL` optionally selects the dev server. The PR workflow checks layout/navigation in Chromium and WebKit (Safari’s engine), keeps the existing audio regression in Chromium, and preserves screenshots as an Actions artifact. Tests exercise a simulated Gamepad API at 1024×650, 1180×700 and 1024×540, direct B exit, sibling pages, six-slot cycling, exact stats, unknown/fainted slots, all bundled role layouts, long move descriptions, data failure/retry, the existing renderer and real Cancel UI fixtures, a native OfflineAudioContext loop boundary, and fetching/decoding the real packaged MP3. All battle traffic in these checks is simulated.

## Prioritized follow-up TODOs

1. **Music on physical iPad/AirPlay:** reproduce startup, interruption/recovery and looping on current main. Always-enabled music and passing automated tests do not close the reported device issue.
2. **Hit/HP animation order:** trace the pinned renderer's animation queue and packet scheduling so attack impact precedes HP drain. This remains an explicit priority; set inference does not change sequencing.

**Tabled:** species base stats, ability descriptions, and exploring removal of the renderer's trainer side panels. Base stats and ability descriptions already exist in the bundled `@pkmn/dex` data; if resumed, use sibling R3 pages with no nesting/scrolling. General extra visual indicators and skipping redundant CI runs were assistant suggestions and are removed from the backlog.

`controller-frontend.yml` runs unit tests, the production build, Chromium/WebKit browser checks and screenshot uploads for PRs. Main runs the same checks and then deploys the checked build to GitHub Pages. The build job uses the official Playwright image with browsers and Linux dependencies already installed, avoiding the per-run `apt`/browser installation bottleneck. Keep its image version aligned with Playwright in `package-lock.json`; Node 22 and Python 3.12 are configured explicitly. A 15-minute job limit prevents indefinite setup/test hangs. No checks are skipped.

## Your stats and rating

The Overview page for one of **your** Pokémon shows exact Attack, Defense, Special Attack and Special Defense from the private team request, alongside Speed in the same stats section and HP above it. These values include the Pokémon’s IVs, EVs and nature; they are labelled **before battle modifiers**. Missing values stay unknown. During Transform the panel explicitly labels the original stats, rather than presenting them as the copied opponent’s stats. No opponent stat spread is inferred.

**More controls → Rating** shows the account’s Gen 9 Random Battle Elo, GXE, wins and losses. This uses the documented public `https://pokemonshowdown.com/users/<userid>.json` API with credentials omitted; no OAuth token, browser extension or backend is required. Successful results are cached in memory for up to one minute and show the time checked. **Refresh rating** bypasses that cache; use it after a rated battle, allowing time for ladder updates. Missing format entries are labelled unrated, and fetch/schema failures show a retry instead of inventing 1000 Elo. Late responses never reopen a closed information dialog.

The public OAuth **client ID** is checked into `public/config.json`, which the app fetches at startup; Setup may override it in `localStorage` under `ps-mve-client-id`. It is an application identifier, not a secret, and is not injected from GitHub Secrets. The authorization token is separate and sensitive: it stays in browser `localStorage` under `ps-mve-auth` and is used only by the Showdown authorization flow. It is not included in the repository, snapshot or rating request.


## Compact battle controls and color cues

The header contains the matchmaking button at left and a large black hourglass timer at right. Server time warnings (60/30/15/10/5 seconds and other short countdown reports) appear in red next to it. Only our own time updates set our countdown; opponent warnings are labelled separately. The clock pauses while a choice is pending, during recovery and after battle end. The single Timer toggle waits for the server to confirm the state.

Both six-slot teams stay visible below the four compact move buttons. There are no team-toggle tabs, controller reminders, permanent account/format labels, or duplicate winner banner. Setup, Controller check, Source, Timer, Rating and Forfeit share one expandable **More controls** row; Rating is immediately before Forfeit. Replay appears there after a battle. Display, Skip animation, Reconnect and Music controls are removed. Automatic reconnect is preserved; the battlefield always uses wide display.

Tera controls and inspector values use the move palette. Item icons accompany readable names in Overview and possible sets. Speed is the leftmost stat under **Stats (before battle modifiers)**; a changed current Speed appears separately. The highest of Attack/Defense/Sp. Atk/Sp. Def/Speed is green, the next distinct value yellow and the lowest red. Ties share a rank, all-equal stats are uncolored, and lowest takes precedence when only two values exist. HP is not ranked against the other stats.

Own roster borders compare modified Speed with the opposing active Pokémon: green faster, yellow an established tie, red slower. Opponent estimates include the snapshot's possible hidden items/abilities and public battle modifiers. Overlapping ranges, missing data, Transform and replay stay uncolored. Bench comparisons reflect current field effects before switch-in effects; this is a Speed comparison, not a guarantee of moving first (priority and Trick Room still apply).

Move borders reuse the pinned Showdown tooltip's current move-type and effectiveness calculations: green above 1×, yellow 1×, red immune/blocked. Opponent-targeted status moves are red when blocked by known information, otherwise yellow; Protect/self/field moves and resisted damage moves have no added border. They appear on the four actionable moves and on every own Pokémon's compact R3 move list. Hidden opponent information remains hidden; these are advisory matchups against the displayed opponent, not damage or success predictions. Tera selection updates variable move types without mutating battle state.

`src/showdown-ui-data.json` supplements fields omitted by `@pkmn/dex`: item sprite indices and non-damage type immunities. These fields are extracted from `data/items.ts` and `data/typechart.ts` at the same server revision as `vendor/upstream.json`, with provenance in the JSON and the existing MIT license in `vendor/SERVER-LICENSE`. Item icons use the official complete sprite sheet; no inferred filenames or copied mechanics are needed. Refresh this small extract deliberately when updating the pinned server data.

### Deferred UI exploration

- Explore removing the official renderer's left/right trainer-name and six-Pokémon side panels, now redundant with the permanent roster rows. **Do not change them in this batch.**
- Keep the existing unresolved physical iPad/AirPlay music and attack-impact-before-HP-drain reports open.

### Branch and merge workflow

Start every feature branch from current `main` and target `main` in its PR. Do not stack feature branches. Use squash merges; refresh any other open branch from `main` after an earlier PR merges. The owner handles merges/deployment unless explicitly authorized.
