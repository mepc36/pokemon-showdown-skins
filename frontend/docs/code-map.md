# Code map

- This page says which file holds what, so a change starts in the right file.
- Every path is under `frontend/`.
- When a file is added, moved or given a new job, change its line here in the same commit.

## Before a change is merged

- `npm run lint` must pass. It fails on an unused name, on a name that is not defined, and on a value that is never read.
- `npm run format:check` must pass. `npm run format` formats the code.
- `npm test` runs the unit tests.
- Raise the app's version with `npm version --no-git-tag-version X.Y.Z`. Never replace the version as text: the lock file holds other packages' versions, and one of them can be the same number (v1.66.0 changed Playwright's that way and CI's `npm ci` refused the lock file). `test/package-lock.test.mjs` checks the lock file, and `npm ci --ignore-scripts --dry-run` says what CI's install will say.
- `npm run build` builds the app.
- `npm run test:browser` runs every browser test. It needs the dev server: `TEST_SERVER=1 npm run dev -- --host 127.0.0.1 --port 4173`. `TEST_SERVER=1` stops the dev server from ever loading a test page again by itself.
- `npm run test:browser -- sign-in doubles` runs only the named parts. The parts are listed under "Browser tests" below.
- `TEST_AT_ONCE=4 npm run test:browser` runs four parts at the same time, which takes about 70 seconds in place of 115. CI runs them one after the other.
- Restart the dev server after the version in `package.json` changes. Two tests compare the version badge with it.
- CI runs all of these on every pull request and on every push to main. It runs the browser tests in Chromium and in WebKit.

## Where the app starts

- `index.html` is the page. It loads `src/main.js`.
- `src/main.js` starts the app. `init` builds the session, the battlefield and the controller. The file also wires buttons, keys and events to the views. `act` in `init` is what a controller button or a key does; the finger's gestures go through it too.
- `src/styles.css` is the app's own stylesheet.
- `public/config.json` holds the application ID and the battle server's address. It names no account (v1.88.0): the app plays as whichever account signed in. `ShowdownAuth.user()` in `src/auth.mjs` is the saved sign-in's account, `state.user` in `src/session.mjs` is the account the session plays as, and `ownUser()` in `src/battle-state.js` is what the views read (in the offline preview it is the recorded battle's own player).

## What the views share

- `src/finger.js` says what each tap, long press and swipe does in the app. Its top comment lists every gesture beside the controller button it stands for. It sends the same actions the controller sends, through the one function `act` in `main.js`.
- `src/app-state.js` holds the values that more than one file reads or changes, as fields of `app`. Search for `app.NAME` to find every use of one.
- `src/ui.js` holds `$`, `escape`, `btn`, `nameTag`, `setHtml`, and the one dialog every view opens in (`showModal`, `closeModal`). No view has a × for the controller (v1.87.0): B closes a view, and the × shows only while the finger's buttons show (`body.finger`, the rule is in `styles.css`). `viewStart` says where the cursor stands when a view opens and puts it nowhere itself: on the view's first button that can be pressed, or on the view itself when it has none.
- `src/battle-state.js` holds what the views ask about the battle: `doublesMode`, `ownTeam`, `foes`, `knownMoves`, the sets data, the music, and `startLive`.
- `src/formats.mjs` lists the formats the app plays. It is the only file whose code writes a format's id. `randomChallengeFormat` writes a Random Battle challenge with its clock as three of Showdown's timer rules, and `isRandomChallenge` says whether an incoming challenge is a Random Battle with nothing but timer rules (v1.96.0). A VGC regulation's best-of-three format is an entry of its own there (`VGC_BO3`); `series` says how many games a battle of a format has at most.
- `src/sets-watch.js` keeps the random battle sets data up to date while the app runs, and the VGC sets data (`lookForNewerVgcSets`).

## The views

- A view is one thing on the screen. Each has a file under `src/views/`.
- `battle-screen.js` holds `redraw`, the one function that draws the battle view: the move row, the team rows, the side panels and the overlays over the field. It also holds the timer, the replay row, and `choose`, which sends a choice.
- `move-row.js` holds the move row along the bottom, the previewed moves, their move row, and the Tera button.
- `roster.js` holds the two team rows. One button has one job (v1.95.0): `restRings` is ZR's reset of both rings in a random battle (with the cursor in your own move row it also puts the cursor on the sent move, or else on the first move; v1.96.0), and `takeBackChoice` is B's take-back, which works only from his own moves or the Pokémon button he pressed (`act` in `main.js`). A VGC battle has the same in `rest` and `cancel` of `src/doubles-view.js`, at team preview too, where each team's first listed Pokémon is the resting place.
- `side-panels.js` holds the two panels beside the field. A panel is about its own Pokémon (v1.85.0): from the top it holds that Pokémon's name alone, the item's row, the row under it (the Tera type in a random battle), the ability's row, the nature's row (a VGC battle), a random battle's three rows of stat boxes (Atk and Def, SpA and SpD, Speed; a VGC battle has no stat box at all since v1.96.0, because a VGC format simulates real-life play), and the moves at the bottom; separate elements stand on separate rows. A random battle's stat boxes are white, with ⚔️ in the higher of Atk and SpA, 🛡️ in the higher of Def and SpD, and the ⚔️ box green or red by the other Pokémon's 🛡️ (`statMarks` in `src/information.mjs`). A move's row has its multiplier in a small green or red box, then the move's name in a box of its type's color drawn like Showdown's type pictures (possible moves share a box with their type's name), then the marks. The move names are the largest letters of a panel (18px), and a stat box is one line. Four feature flags stand at the file's top: `SHOW_ROLE_LINE` is `false` and hides the role line at the top of each panel; `SHOW_ATTACK_ROWS` is `true` since v1.96.0 and shows a random battle's rows of Atk and Def and of SpA and SpD; `SHOW_DOUBLES_ATTACK_ROWS` and `SHOW_DOUBLES_SPEED` are `false` since v1.96.0 and hide a VGC battle's stat rows and its Speed row (a random battle's Speed row always shows). Martin decides these flags: ask him before changing one. The pair a panel compares is the two rings: your ringed Pokémon against their ringed Pokémon (`app.ownRing` and `app.foeRing` in a random battle, `rings()` of `doubles-view.js` in a VGC battle). A ring stays where it was left when the other team's row shows. The bottom right trigger (ZR) or the key R puts both rings back to rest, on the active Pokémon of each side (`restRings` in `roster.js`, `rest` in `doubles-view.js`; v1.83.0). Your active Pokémon is your Pokémon on the field whose move is being picked.
- `pages.js` holds a Pokémon's page, its ability page, and a move's page.
- `calc.js` holds the damage calc view: the bottom left trigger (ZL) or the key D opens it for the move under the cursor, into the Pokémon the other side's ring is on. It opens during a battle and once a battle is over (v1.105.0, `battleOnView`): right after the battle, in its replay, and on a saved battle played again, where the calc is the one of the turn on screen. A Pokémon that has fainted can be the one a move is calculated into (v1.107.0): it is calculated at full HP with no status, and the top line reads "Fainted · 100% HP"; one that has fainted attacks nobody, and the view says so. From the top it shows the pair, the damage as a share of the defender's full HP (v1.105.0 alone showed the share of the HP that was left) with the knockout under it, a table for each Pokémon (six stats across; "Points" and "Nature" in a VGC battle, "EVs" and "IVs" in a random battle; the stats the calc reads are white), Showdown's own line, and one set button for each spread their Pokémon can have. The calc is the one of the set button the cursor is on; Left and Right move the cursor along the buttons, and it never leaves them. `randomPick` says what the cursor is on in a random battle, and `calcPick` of `doubles-view.js` in a VGC battle. `refreshCalc` works the calc out again whenever the battle view is redrawn. The calculator itself (`src/damage-calc.mjs`) is loaded apart from the app's own code, in the background after the app has started.
- `chat.js` holds the chat view (a turn's row of spots and the picked spot's lines), the unread mark, and sending a message. A cell of the row has two marks over its top corners (v1.105.0, `spotMarks`): at the left the Pokémon's place in the order the turn's Pokémon acted in ("1st"), at the right the priority bracket of its move when that is not 0 ("+4"), in every format.
- `select-menu.js` holds the Select menu, Options, Controls, the type chart, and the Admin view with Setup and the Controller check. The Options view reads as two columns (v1.105.0): each row's words at the left, and its check box or the timer's field at the right. The Options view's fourth switch is "Block bots on the ladder" (v1.102.0, `blockBots` in `src/options.mjs`, on by default): on, the app sends Showdown `/blockbots` at sign-in and before every search, and off, `/allowbots` (`botsCommand` and `applyBotsOption` in `src/session.mjs`). The line under the switch (`drawBotsReport`) shows what Showdown's server itself reports about the signed-in account, which the session reads from the settings of the server's `|updateuser|` line (`botsBlockedIn` and `state.botsBlocked`). The Select menu has six buttons in two rows of three (v1.96.0): Ladder stats, Replays and Type chart over Controls, Options and Admin. The Admin view (`showAdmin`) holds Errors, Setup, Controller check and GitHub. B in a view goes back to the view that opened it with the cursor on the button that opened it (`showMenu(back)`, `showAdmin(back)`; `act` in `main.js`). The Options view has four switches (the other player's chat, the damage calc, the battle music, bots on the ladder) and one typed field, the clock of a Random Battle challenge in seconds (`challengeTimer` in `src/options.mjs`); the controller's cursor skips the field.
- `start-menu.js` holds the Start menu, an incoming challenge, the Format view, the list of formats, Challenge a user, and Forfeit. The Start menu has three buttons in one row, in the same places in every format and state (v1.84.0): Find Battle, Challenge User and Format. While a battle or a best-of-three series runs, "Forfeit battle" stands in Find Battle's place, red where Find Battle is blue; in a series it first opens the choice between the game and the series (`showForfeitChoice`). Format opens the Format view (`showFormatMenu`): the format, the team and the team sheets as three buttons that every format has; a button whose answer the format decides is off and says the answer ("Team: Random", "Sheets: Open"). The Challenge view lists the player of the battle that just ended first (`lastOpponent`), which is the rematch; the name is saved with the recent users only once a challenge to it is sent. B in a view goes back to the view that opened it, with the cursor on the button that opened it. This menu alone is not centered. `challengeDeclined` writes one warning line for each challenge the session declined by itself (v1.86.0).
- `vgc-teams.js` holds the VGC team list and one team's six Pokémon.
- `series.js` holds what a best-of-three series shows: the overlay over the field between two games, with the last game's result and the "Ready for game N" button; what the Ready button adds to the controller's buttons while its question waits (`stepAtReady`: A on it answers, Down goes to the replay buttons and Up from them goes back; every other button works as after any finished battle, so the top bumpers show either team row, v1.107.0), and where the cursor stays meanwhile (`duringPress`, `settle`); while the overlay shows, both side panels and what stands in their columns are drawn over its dark cover (`data-series` on `#arena-wrap`, v1.107.0); and the words of the name lines at the bottom of their side panel (`nameLines`): two names in a single battle, and "Set:" over each name with its won games in a game of a series.
- `ladder-stats.js` holds the Ladder stats view.
- `replays.js` holds the Replays view of the Select menu: a row of headers and one row for each saved replay (their name, the format, the icons, your team's name, the result, the time), seven a page. Since v1.105.0 a star stands after each opponent's button, and Y switches it (`toggleReplayFavorite`); the top bumpers switch between the tabs "All" and "★ Favorites" (`switchReplaysTab`); X opens the view that asks before a replay is deleted (`askDeleteReplay`, the view `replaydelete`); a line under the list names those buttons. `act` in `main.js` hands the buttons over. A on a row plays the battle again in the app when its battle is kept (`canWatch` and `watchReplay` of `src/saved-battle.js`), and otherwise opens the replay on Showdown's site.
- `errors.js` holds the error view, the Errors view, the warning mark, and `safe`. The Errors view shows four lines a page with one button, Clear, which has the cursor; Up and Down turn the page (`turnErrorsPage`, v1.87.0).
- `src/saved-battle.js` plays a saved battle again on the battle view (v1.104.0). It reads the battle's kept messages through a session of its own that has no connection, gives the field the battle's lines, and puts the battle's own fields of the session's state into `app.watch`; `watchedState` lays them over the live session's state, which `onState` in `main.js` does for every state, and `fillWatched` notes the battle's requests before the battle view is drawn. A battle of your own that starts, and connecting, put the saved battle away (`app.watch = null` in `main.js` and in `startLive`).
- `src/replay-logs.js` keeps each battle's messages in the browser's IndexedDB, by its replay's link, and knows at once which links have a battle kept (`hasReplayLog`). The session hands a battle's messages over when its replay's link arrives (`onReplay` in `src/session.mjs`), and only the battles of the saved replays stay kept.
- `src/doubles-view.js` holds the controls of a VGC doubles battle. The views hand a doubles battle to it. It also holds the two rings: the one Pokémon of each side that the side panels compare (`ownRing`, `foeRing`, `matchup`, `rings`). It also prints your locked-in choices on the field (v1.107.0, `drawLocked`): one row of two cells at the bottom of the field, in the message box's place, the left cell for your left Pokémon and the right cell for your right one. A cell shows as soon as its Pokémon's choice is complete and goes when B takes the choice back or the next turn's choices are asked for. The row is a part of the field's own drawing (`Arena.choiceRow` in `src/renderer.js`, `#locked-choices` in `src/styles.css`), so it is scaled with the field and a message lies over it. `lockedChoices` in `src/doubles.mjs` reads the turn's parts. A random battle prints its one sent choice in the same row's left cell (`drawLockedChoice` in `views/battle-screen.js`), with "TERA" where a VGC battle has "MEGA"; `lockedCell` in `src/info-components.mjs` is the one markup of a cell.
- A view may import another view. No view imports `main.js`.

## Drawing the battle view

- After anything changes what the battle view shows, call `redraw()` from `views/battle-screen.js`, and nothing else. It draws every part from what the app knows now.
- `redraw()` runs after every message from the server, every step of the field's animation, every move of the cursor to another Pokémon, and when newer sets data arrives.
- `renderRoster`, `renderMatchup`, `renderMovePreview` and `refreshMoveHints` each draw one part. Only `redraw()` calls them. `test/redraw.test.mjs` fails when another file does.
- A part is written with `setHtml` from `ui.js`, which writes only when the markup changed. That keeps the cursor on its button and keeps a tap from being lost. A new part must use it too.
- A redraw can start inside another one, when putting the cursor back changes which Pokémon is previewed. The outer one then stops (`redraws` in `battle-screen.js`).
- In a doubles battle `redraw()` calls `draw` of `doubles-view.js` and then draws the side panels. A button of a doubles battle changes what `doubles-view.js` knows, says where the cursor goes (`wish`), and calls `redraw()`; only `draw` calls `drawRow` and `drawRosters`, in the order that places the cursor. `test/redraw.test.mjs` fails when another function there draws a part.

## The battlefield

- `src/renderer.js` is the wrapper round Showdown's battle renderer. It reads the battle's log and answers questions about both teams. `theirTeraUsed` says whether their side has Terastallized, read from the battle's lines, so their Tera gems and badges stay gray after the Pokémon that Terastallized has fainted (v1.96.0).
- `src/battle-data.ts` sets the data tables Showdown's renderer expects before it loads.
- `vendor/pokemon-showdown/` holds Showdown's own files, pinned by checksum in `vendor/manifest.json`. They are never edited. `vite.config.js` adapts them when the app is built.
- `src/assets.mjs` says where pictures and sounds come from: Martin's assets bucket.

## The connection and the account

- `src/session.mjs` is the connection to Showdown: signing in, searching, challenges, the battle's requests and choices, chat, and the account's teams. At a VGC battle's team preview it answers the server's question about open team sheets with what the Sheets button says (`SHEETS_KEY`). When both players accept, the server sends one `|showteam|` line a side; `src/protocol.mjs` passes those to Showdown's own client code, which puts a sheet's item, ability, moves and nature on that side's Pokémon. A challenge the app cannot accept, in a format it does not play or in a VGC format while no team is picked, is declined the moment it arrives (`receivePrivateMessage`, v1.86.0), and `onDeclined` tells the app.
- `src/protocol.mjs` reads and writes the lines of Showdown's protocol.
- `src/auth.mjs` signs in with Showdown through a popup. `public/auth-callback.html` is the page the popup comes back to.
- `src/teams.mjs` reads the VGC format and the account's teams from the server's messages, and puts the team list in order, the most recently used team first (`teamsByLastUse`). `rememberNatures` keeps the natures of the team the app sends for a VGC battle, and `sentNatures` reads them back for your side panel.
- `src/series.mjs` reads the lines of a best-of-three series' own room: the list of games and who won each, the question whether the player is ready for the next game, and the seconds until that game starts. `src/session.mjs` keeps the series in `state.series` and follows each game's battle room in `state.room`.
- `src/rating.mjs` reads the public ladder rating.
- `src/record.mjs` keeps wins, losses and the peak Elo in the browser.
- `src/recent-users.mjs` keeps the users last challenged.
- `src/replays.mjs` keeps the list of saved replays in local storage: for each of the last 50 games its link and a few words (both names, the format, your team's name, your Pokémon, the game of a series, the result, the time). A replay can be a favorite (`setReplayFavorite`, v1.105.0): favorites are never dropped, and the limit of 50 counts the others. `forgetReplay` takes one replay off the list, and `dropReplayLog` in `src/replay-logs.js` drops its kept battle. `replayTimeLabel` words the time of a row.
- `src/options.mjs` keeps the choices of the Options view: four switches (`music` says whether the battle's tune plays; `updateMusic` in `src/battle-state.js` reads it; `blockBots` says which of Showdown's two bot commands the session sends) and the challenge timer, whole seconds from 10 to 300 with 150 as the default (`challengeTimerSeconds` says what a typed text means).

## Rules of the game, with no screen in them

- These files read no page and no socket, so the unit tests run them in Node.
- `src/information.mjs` turns Showdown's data into what the pages and panels show: moves, abilities, stats, the order of a team. `foeSixState` says which look one of their six Pokémon has in their side panel in a VGC battle, and `foeSixShown` leaves out the ones they did not bring once all four they brought are known; `battle-screen.js` draws the six into `#foe-six`. `natureEffect` says which stat a nature raises and lowers, and `championsStatRange` gives the lowest and highest value a stat can have in Pokémon Champions for a known nature and unknown stat points.
- `src/info-components.mjs` turns those values into markup, and fits a page to its room: a move page's description, and the size of an opponent's page.
- `src/immunity.mjs` works out what a move does to one Pokémon beyond the type chart. `panelRows` turns a panel's moves into its rows; with `ordered` it keeps the order the moves came in, which their panel in a VGC battle asks for.
- `src/move-groups.mjs` groups moves by how effective they are.
- `src/move-order.mjs` is the one order their moves are listed in, in every format (v1.101.0): the lead group (Fake Out, the moves that draw attacks, the moves that force their target out), STAB damaging moves, the other damaging moves, status moves by kind, then the last group (healing moves, Substitute, status moves that switch their user out, protect moves). Its top comment has Martin's words for every part. `orderTheirMoves` sorts a list, `stabTypes` reads the STAB types from one of their slots, and `statusKind` says which kind a status move is. Their side panel (`side-panels.js`), their move row (`foeMoveSlots` in `move-row.js`, and `rowCells` in `doubles-view.js`) and their Pokémon's page (`pages.js`, `rolePages` in `info-components.mjs`) all call it. Your own moves never go through it. A random battle's side panel still sorts by multiplier first, and a move they are known to have still stands before a possible one everywhere.
- `src/battle-hints.mjs` holds the rules for the cue on a move button.
- `src/possible-sets.mjs` narrows a random battle Pokémon's possible roles, moves and items from the sets data: by the moves, ability and Tera type the battle has shown, and by the item clues.
- `src/item-clues.mjs` reads what the battle's lines say about the item of each of their Pokémon without naming it: two different moves in one stay rule every Choice item out, a status move rules the Assault Vest out, coming in with no line about an Air Balloon rules the balloon out (v1.105.0), and so on. Its top comment lists every rule and what else explains the same lines. `Arena.itemClues` in `src/renderer.js` hands it the lines played so far, and `currentOpponents` puts each Pokémon's clues on its slot as `itemClues`; `narrowSets` reads them from there, so the item row, the team buttons, a Pokémon's page, the Speed badges and the Choice lock all follow. The Choice Scarf rule needs two Speeds from the moment of a move, which `Arena.noteSpeeds` writes down as the battle plays each of their move lines.
- `src/sets-update.mjs` downloads newer sets data and saves it in the browser.
- `src/damage-calc.mjs` is the damage calc's own logic, around the package `@smogon/calc` (the one behind Showdown's own calculator). `damageCalc` takes one move, your Pokémon with its exact spread, their Pokémon, the field, and the variants of their Pokémon, and returns what each set button shows. `championsSpread` and `randomSpread` work your spread out from your exact stats. `randomVariants` makes one variant for each role their Pokémon can still have, and `vgcVariants` one for each of Smogon's sets and then "0 points" and "32 points". The facts come from `Arena.calcMon` and `Arena.calcField` in `src/renderer.js`.
- `src/vgc-sets.mjs` holds the VGC sets data: Smogon's sets for each Pokémon of a Pokémon Champions VGC regulation, read from the sets file of Showdown's damage calculator (`parseSetsFile`). `setsFor` picks a Pokémon's sets for the battle's regulation, or the newest regulation's before it. `checkForNewerVgcSets` looks on GitHub for a newer sets file once a day at most and saves it in the browser, as `sets-update.mjs` does for the random battle sets.
- `src/doubles.mjs` builds a doubles choice one step at a time.
- `src/chat-lines.mjs` holds what the chat view does to Showdown's battle log without reading what a line says: which names are bold (`boldNames`), which lines stand indented under a move (`lineLevels`), and how small the letters get for a spot with many lines (`chatFontSize`). Every line is shown, in Showdown's own words.
- `src/turn-spots.mjs` says which spot of the chat's row each line of a turn belongs to: one spot for each Pokémon that stood on the field when the turn started, and one for the end of the turn. `turnSpotter` reads the battle's lines by their command and the Pokémon they name, and gives each cell its place in the acting order (`nth`) and its move's priority bracket (`bracket`, v1.105.0); `moveBracket` works a move's bracket out from its own priority, Grassy Terrain for Grassy Glide, and a known Prankster, Gale Wings or Triage, and `markTurns` in `src/renderer.js` hands it what the battle shows as the move is used; `spotPieces` sorts a turn's lines under their spots. `markTurns` in `src/renderer.js` writes the marks onto the log's nodes, and `showChat` in `src/views/chat.js` draws the row and the picked spot's lines.
- `src/request-history.mjs` keeps every move list a battle asked you to choose from, with its turn. The replay's move row reads it.
- `src/music.js` picks and loops the battle themes and plays cries. It loads each sound from the assets bucket when it is first needed.
- `src/controller.mjs` turns controller buttons and keys into actions and moves the cursor.
- `src/touch.mjs` reads a finger on the screen and says what it did: a tap, a long press or a swipe. It knows nothing of the app.
- `src/demo.mjs` is the test battle the offline preview shows.

## Data

- `public/data/gen9randombattle.json` and `src/set-rules.json` are the random battle sets and their rules. `npm run refresh:sets` refreshes both.
- `public/data/champions-vgc-sets.json` is the copy of the VGC sets data shipped with the app. `node scripts/refresh-vgc-sets.mjs` makes a newer one; the app also keeps the data up to date by itself in the browser.
- `src/champions-moves.json` holds the moves that Pokémon Champions changes. `scripts/refresh-champions.cjs` makes it.
- `src/showdown-ui-data.json` holds item icon positions and type chart data taken from Showdown's server files at a pinned commit.
- `src/sprite-stand-ins.json` lists the Pokémon whose only picture on Showdown's server is a still GIF in `sprites/ani`, with its size. `src/battle-data.ts` hands the list to the renderer.
- `scripts/fetch-vendor.mjs` runs after `npm ci`. It checks every pinned file against its checksum. It downloads no sound: the app loads tunes and cries from the assets bucket while it runs.

## Unit tests

- `test/NAME.test.mjs` tests `src/NAME.mjs` or `src/NAME.js`.
- `main.js`, the views, `ui.js`, `battle-state.js`, `renderer.js`, `doubles-view.js` and `finger.js` draw on the page and have no unit test. The browser tests cover them.
- `test/touch.test.mjs` also fails when `controller.mjs` imports a file or names a touch: the controller's code stays apart from the finger's.

## Browser tests

- `test/browser-checks.mjs` is the runner. It runs the parts in order, or several at a time when `TEST_AT_ONCE` is set. A part that throws does not stop the others.
- No part may use what another part made, and no test may depend on how fast the machine is.
- `test/browser/support.mjs` holds what every part shares: the browser, `check`, and the helpers for the controller and for layout.
- Each part is one file under `test/browser/`.
- `offline-preview` runs the app's own page at three screen sizes: the field, the rows, both menus, the pages.
- `pokemon-pages` draws every Pokémon's page and every move's page.
- `sets-load-failure` runs with the sets data unavailable.
- `battlefield` runs `test/renderer.html`, a page for the renderer alone.
- `held-items` checks item marks on the rows and in the panels, and the items worked out from the battle's lines.
- `foe-move-row` checks their move row.
- `tera-and-sets-warnings` checks Terastallization in the panels and the warnings about sets data.
- `sets-update` checks the download of newer sets data.
- `challenges-and-chat` checks Find Battle, challenges, the chat, Options and Forfeit.
- `live-battle` checks a whole battle: sounds, choices, Tera, waiting, Ladder stats, the replay.
- `doubles` checks a VGC battle.
- `locked-choices` checks the row of locked-in choices on the field, in a VGC battle and in a random battle: when each cell shows, what it reads, that it stands in the message box's place inside the field, that it covers no HP bar, and that nothing moves it, at four screen sizes.
- `series` plays best-of-three series against the same test page: the format, the name lines, the Ready button between games, the team rows, the replay buttons and a Pokémon's page while its question waits, and the two Forfeit buttons.
- `sign-in` checks signing in, Setup and the Controller check.
- `damage-calc` checks the damage calc view in the offline preview's random battle and in a VGC battle with open and with closed sheets.
- `replays-view` checks the Replays view's favorites, its two tabs and deleting a replay, with the controller and the keyboard, at two screen sizes.
- `touch` checks the finger: taps, long presses and swipes in the offline preview, a live battle and a VGC battle, and the Select and Start buttons over the field.
- `audio` checks the music loop and reads the 19 real tunes from the assets bucket. It runs in Chromium only.
- `test/cancel.html`, `test/doubles.html` and `test/sign-in.html` are test pages that stand in for Showdown's server.

## Adding things

- A new view gets a new file under `src/views/` and a line on this page.
- A value that two files need goes into `src/app-state.js`. A value one file needs stays in that file.
- A new format is a new entry in `src/formats.mjs`, plus the code for what its facts say is different.
- A new browser test goes into the part for its view. A new part gets a line in `test/browser-checks.mjs` and on this page.
