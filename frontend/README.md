# Showdown Pro+: a controller frontend for Pokémon Showdown

- This is a static web app for playing Pokémon Showdown with a game controller, made for an iPad in landscape.
- It talks to the official Showdown server over its own WebSocket connection, as the account in `public/config.json` (`mepc36363636`).
- It never reads or changes the official site's page. The battlefield is Showdown's own renderer, pinned in `vendor/`.
- It plays Gen 9 Random Battle and the current Pokémon Champions VGC regulation, which is a doubles format. `src/formats.mjs` lists the formats.
- This page was reviewed against the code at v1.58.0. `docs/code-map.md` says which file holds what, and it is the page to keep current when files change.
- `docs/authentication.md` and `docs/showdown-components.md` are notes from the first version. They were not reviewed with this page.

## Open it

- The live app is https://mepc36.github.io/pokemon-showdown-skins/. A merge into `main` deploys it.
- The version badge at the bottom left of the battle view says which build is loaded.
- `fresh.html` beside the app opens the app under a new address each time, which gets past a cached copy.
- The app opens in an offline preview: a test battle on the real battlefield. A choice there shows "Offline preview; nothing was sent." and sends nothing.
- Sound starts after one touch or key press. A browser does not let a page play sound before that.
- The Start menu connects: Connect to Showdown, then Sign in with Showdown, then Find Battle.

## Controls

- The Controls view in the Select menu shows this list in the app. `CONTROLS` in `src/views/select-menu.js` and `BUTTONS` in `src/controller.mjs` hold it.
- D-pad or left stick, or the arrow keys: move the cursor, and turn pages inside a view.
- A, or Enter: press the button under the cursor.
- B, or Escape: close a view, take back a sent choice, or go to your first move.
- Top left bumper, or 1: go to your active Pokémon's first move and show your team row.
- Top right bumper, or 2: go to their active Pokémon and show their team row.
- Y, or I: open or close the page of the move or Pokémon under the cursor.
- X, or C: open or close the chat.
- Select, or Tab: open the Select menu.
- Start, or Space: open the Start menu.
- An incoming challenge takes every button until it is answered: A or B picks Accept or Decline, and A again confirms.
- Buttons 6, 7, 10 and 11 do nothing.
- Controller check in the Select menu shows what each press reports, and saves button numbers the app should ignore. Ignoring a button only stops this app's reaction to it.

## What the app shows

- The battle view: the field, a side panel on each side of it, the move row with the Tera button, and one team row at a time.
- Your side panel compares your Pokémon with theirs: stats, who is faster, items, Tera type, and how well each move hits. Their panel does the same from their side. A random battle fills unknown values from the sets data and marks them.
- The version badge and the two timers stand at the bottom of your side panel. Your name, "vs." and their name stand on three lines at the bottom of theirs.
- Nothing on the battle view changes size or place when something appears, disappears or changes.
- A ⚠️ mark over the field counts warnings, and a 💬 mark names the turn of an unread chat message.
- A move's page shows its power, accuracy, PP, priority, target and effect on one page.
- Your Pokémon's page shows its exact stats, item, ability, Tera type and moves.
- Their Pokémon's page shows what the battle has revealed, then two lists of moves, "Definitely has" and "Could have", and its ability on a second page. The page takes the roomiest sizes at which it fits its one screen, so only a Pokémon with very many moves gets a small page, and room that is left enlarges it, up to 1.5 times.
- The Select menu holds Ladder stats, Controls, Errors, Setup, Controller check, GitHub, Type chart and Options.
- The Start menu holds connecting and signing in, Find Battle and Cancel search, Challenge a user, the format, the VGC team, and Forfeit.
- After a battle a replay row steps through the battle turn by turn, and opens the saved replay on Showdown's site once the server has its link.
- In a VGC battle `src/doubles-view.js` draws the controls: team preview, a move, a target, and Mega Evolution where Tera sits in a random battle.

## Signing in

- A Showdown player account is separate from an application's public client ID. Do not copy another application's ID, scrape login cookies, or put a password into this project.
- The approved client ID `884f404fc4be81e1d3eb` is in `public/config.json`, which the app fetches when it starts. Setup in the Select menu can override it in this browser (`ps-mve-client-id` in local storage). It is an identifier, not a secret.
- Sign in with Showdown opens Showdown's own page in a popup. Sign in there as `mepc36363636` and authorize **showdown_skins**. Keep the app's tab open.
- The popup comes back to `auth-callback.html` beside `index.html`, which clears its address at once. The app checks the popup's origin, that the message came from the popup it opened, and a random state value. Passwords never enter this app.
- The sign-in's token is saved in this browser (`ps-mve-auth` in local storage) to sign in again after a reload, and is renewed when it is older than a week. It is not in the repository or in any log. **Clear saved sign-in** in Setup removes it. Showdown's own settings can revoke the authorization.
- A sign-in for another account than the one in `public/config.json` is refused and not saved. The app says which account to choose.
- Showdown's authorization page knows this ID as **showdown_skins by mepc36363636**, and its API allows the origin `https://mepc36.github.io`. The primary [OAuth documentation](https://github.com/smogon/pokemon-showdown-loginserver/blob/master/OAUTH.md) describes the flow.

## Choices and taking one back

- A move or a switch is sent the moment it is chosen, as on the official client.
- While a choice is pending and the request allows it, B takes it back with Showdown's `/undo` command and the current request ID. There is no Cancel button.
- A successful undo has no acknowledgement of its own, so the app unlocks at once, as the official client does. The server may refuse a late undo.
- Before a live search the app sends `/blockbots`, which keeps registered ladder bots out. It does not prove that any other account is a person.

## Reconnecting

- Only the current battle room's ID is kept across reloads. No choice is kept to send again.
- The app reconnects with growing waits, asks for an assertion for the new challenge, waits for `updateuser`, and joins the room again.
- The battlefield is rebuilt from the server's history. Choices stay locked until a current `request` arrives.
- A `request` and a `sentchoice` in the same packet are both read before the controls are drawn. A choice that was sent stays pending.
- Choices carry their current `rqid`. The app never sends a move again by itself and never starts another search after a connection drop.
- If iPadOS suspends the browser long enough for the battle timer to run out, reconnecting cannot bring the time or the result back.

## Pictures and sounds

- Sprites, icons, backgrounds, move effects, the 19 tunes and the cries are loaded from the assets bucket while the app runs. `ASSETS_BASE` in `src/assets.mjs` is its address.
- `.github/workflows/sync-assets.yml` copies those files from Showdown's server into the bucket. None of them is in Git or in the build.
- A picture or a sound that does not load adds one ⚠️ warning line that names the file. The battle carries on.
- Each tune has loop points taken from Showdown's renderer: the intro plays once, then the looped part repeats, on one Web Audio source.
- A battle plays one tune, and the next battle a different one. After a battle, music plays only while a replay of it runs.
- A Pokémon's cry sounds as it comes in, and a short tone sounds as your clock passes 60, 30, 20, 15, 10 and 5 seconds.
- Music cannot be switched off in the app. Use the device's volume.

## Random battle sets data

- `public/data/gen9randombattle.json` is a snapshot from [pkmn/randbats](https://github.com/pkmn/randbats). Its item options are candidates, not proof.
- `src/set-rules.json` holds Showdown's own role, movepool, ability and Tera definitions at the generator revision of that snapshot.
- A revealed move, the original ability and a revealed Tera type rule out the roles that do not allow them. Percentages are not used for that. Copied moves, a changed ability, Transform and held items rule nothing out.
- When one role is left, their team button gets a green cue and their page's title names the role in green. Illusion can still make the shown Pokémon misleading.
- `npm run refresh:sets` refreshes both files, or `npm run refresh:sets -- <full-upstream-commit-sha>` for one revision. The script checks the metadata, the license and the schema before it replaces anything.
- The running app also looks for a newer snapshot on GitHub, once a day at most, and at once when a battle shows a Pokémon the snapshot does not have. A newer copy is saved in this browser and adds the warning line "Sets data updated."
- A VGC battle has no sets data. It shows only what the battle reveals.

## Ladder stats

- Ladder stats in the Select menu shows the account's Elo, GXE, wins and losses for the chosen format, from the public `https://pokemonshowdown.com/users/<userid>.json` address, with no credentials.
- A result is kept in memory for one minute. A format with no entry reads as unrated. A failed request says so, and opening Ladder stats again tries again.
- The browser also keeps its own count of wins and losses and the highest Elo seen (`src/record.mjs`).

## Run, build and test

- Node 22 is needed. The deployed output is static files and needs only HTTPS hosting.
- `npm ci` installs the packages, then checks the 25 pinned files of Showdown's client and server against the checksums in `vendor/manifest.json`. They are in the repository, so nothing is downloaded unless one is missing or differs.
- `npm run dev` starts the dev server. `npm run build` writes `dist/`.
- `npm run lint`, `npm run format:check` and `npm test` must pass before a merge. `npm test` runs the unit tests.
- The browser tests need the dev server: `TEST_SERVER=1 npm run dev -- --host 127.0.0.1 --port 4173`, then `npm run test:browser`, and `TEST_BROWSER=webkit npm run test:browser` for WebKit. `npx playwright install chromium webkit` installs the two browsers.
- `npm run test:browser -- sign-in doubles` runs only the named parts, and `TEST_AT_ONCE=4` in front runs four parts at a time. `docs/code-map.md` lists the parts.
- `CHROMIUM_PATH` picks a Chromium that is already installed, `TEST_BASE_URL` another dev server, and `SKIP_REMOTE_ASSETS=1` skips the two tests that read the real assets bucket.
- All battle traffic in the tests is simulated. `test/cancel.html`, `test/doubles.html` and `test/sign-in.html` are pages that stand in for Showdown's server, and `test/renderer.html` tests the battlefield alone with its **Run renderer checks** button. None of them is part of the built app.
- The tests press a simulated controller. The offline preview is tested at 1024×650, 1180×700 and 1024×540.

## CI and deploying

- `.github/workflows/controller-frontend.yml` runs on every pull request and on every push to `main` that touches `frontend/` or the workflow itself.
- The build job runs lint, the format check, the unit tests, the build, and the browser tests in Chromium. The WebKit job runs the browser tests in WebKit beside it. Only the `audio` part stays out of WebKit.
- A push to `main` then deploys the tested build to GitHub Pages. The deploy needs both jobs, so a failed browser job means the new version is not live. A pull request never deploys.
- Controller frontend → Run workflow, with deploy ticked, deploys by hand.
- Both jobs use the official Playwright image, which has the browsers installed. Its version must match Playwright's version in `package-lock.json`.
- Each job has a 15-minute limit. Screenshots, the dev server's log and the static build are kept as artifacts.

## Branches and merges

- A change is made on one branch from current `main`. The branch's name starts with its version, like `v1.58.0-names-menu-gaps-readme`.
- A feature or a change that can be seen raises the middle number. A fix or a change that cannot be seen raises the last.
- The owner merges, with a merge commit (`git merge --no-ff`), and that push deploys.
- A change whose risk is WebKit goes up as a pull request first, and is merged after both browser jobs passed there.

## How the code is put together

- `src/session.mjs` owns the wire protocol. `src/auth.mjs` handles authorization. `src/controller.mjs` turns buttons and keys into actions and moves the cursor. `src/renderer.js` is the boundary round the pinned renderer. `src/information.mjs` turns Showdown's data into what the pages and panels show.
- `src/main.js` starts the app and wires buttons and events to the views in `src/views/`, which draw the UI with the stylesheet.
- After anything changes what the battle view shows, the code calls `redraw()` in `src/views/battle-screen.js`, and nothing else.
- `vendor/manifest.json` records each pinned file's address and checksum, and `vendor/upstream.json` the repository revisions. `vite.config.js` adapts the pinned files when the app is built, and puts the assets bucket's address into them. The official frontend is not embedded or forked, and nothing here aims a selector at the live Showdown client.
- `src/showdown-ui-data.json` adds what `@pkmn/dex` leaves out: item icon positions and the type immunities of moves that do no damage. It is taken from Showdown's server files at the revision in `vendor/upstream.json`.
- Useful primary references: [wire protocol](https://github.com/smogon/pokemon-showdown/blob/master/PROTOCOL.md), [simulator protocol](https://github.com/smogon/pokemon-showdown/blob/master/sim/SIM-PROTOCOL.md), [official client](https://github.com/smogon/pokemon-showdown-client), and [login protocol](https://github.com/smogon/pokemon-showdown-loginserver/blob/master/OAUTH.md).
- `THIRD_PARTY_NOTICES.md` has the source and asset notices.

## What it does not do

- It has no teambuilder. VGC teams are read from the account, and are made in Showdown's own teambuilder.
- It does not play best-of-three VGC, and it declines open team sheets.
- It plays one battle at a time.
- The list of open TODOs is not kept in this file.
