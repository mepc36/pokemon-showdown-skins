// The values that more than one file of the app reads or changes. They were top-level variables of main.js before it
// was split (v1.55.5). Every file that uses one imports `app` and writes app.NAME, so a search for "app.NAME" finds
// every use. A value that one file alone uses is not here: it is a variable in that file.
import {RANDOM} from './formats.mjs';
import {readOptions} from './options.mjs';

export const app = {
  // The wrapper round Showdown's battlefield (renderer.js), the connection to Showdown (session.mjs), sign-in
  // (auth.mjs), and public/config.json. main.js fills them in when the app starts.
  arena: undefined,
  session: undefined,
  auth: undefined,
  config: undefined,
  // The session's state, as the session last sent it.
  state: {},
  // True while the offline preview shows its test battle; false once the app has connected to Showdown.
  fixture: true,
  // Tera is switched on for the next move.
  tera: false,
  lastRequest: undefined,
  lastMovesRequest: undefined,
  localNotice: '',
  ignoreButtons: new Set(),
  diagnosticLines: [],
  ownOrder: [],
  shownTeam: 'own',
  previewIndex: null,
  // Set when a battle room opens; the first render that has moves puts the cursor on the first move.
  landOnFirstMove: false,
  // The two rings of a random battle (v1.79.0): the one Pokémon of each side that the side panels compare. A VGC
  // battle keeps its own in doubles-view.js, and both formats follow the same rules.
  //   ownRing   the place in your team (1 to 6) of your ringed Pokémon; null is your Pokémon on the field. The cursor
  //             on one of your team buttons puts it there. It goes back to null when a choice is sent and when a new
  //             turn asks for one.
  //   foeRing   the place in their team of their ringed Pokémon; null is their Pokémon on the field. The cursor on
  //             one of their team buttons puts it there, and it stays when the cursor leaves their row, across turns,
  //             until the cursor moves it. A new turn takes it off a Pokémon that has fainted.
  // B puts a ring back to null, their ring first and then yours, one a press (v1.89.0; restStep in views/roster.js).
  // From v1.83.0 the bottom right trigger (ZR) did that for both at once, and in v1.81.0 and v1.82.0 going back to
  // your own row did; a ring otherwise stays where it was left.
  // Until v1.79.0 `foePreviewIndex` held their previewed Pokémon only while the cursor was on its button.
  ownRing: null,
  foeRing: null,
  teraLabel: null, // Tera button text for the active Pokémon, restored after a bench preview
  modalReturnFocus: '',
  selectedMoveId: '',
  infoPage: null,
  // A doubles (VGC) battle has its own controls in doubles-view.js. Everything in the views that is written for one
  // active Pokémon per side hands over to it first, so none of it runs for a doubles battle.
  doublesView: null,
  // The Options view's choices, read from local storage when the page loads and kept there when one changes.
  options: readOptions(localStorage),
  chatShown: '',
  // Connecting or signing in from the menu opens it again once Showdown confirms the login, with the cursor on
  // Find Battle. Nothing is searched for until a button is pressed.
  menuAfterLogin: false,
  challengeStep: {name: '', choice: ''},
  // The view the list of formats was opened from, 'battle' (the Start menu) or 'stats' (Ladder stats).
  formatsFor: 'battle',
  // The format Ladder stats shows, by its key in formats.mjs.
  statsFormat: RANDOM.key,
  // The VGC team whose six Pokémon are on screen (views/vgc-teams.js): its id, title and format name.
  teamDetail: null,
  // The own moves the move row shows right now, including the locked ones kept while waiting, while choosing a
  // replacement, and after the battle. R3 reads the focused move from here.
  shownMoves: [],
  // Which opponent the move row describes. null = the own side (active or previewed own Pokémon).
  foeMoveIndex: null,
  // How many of their moves are hidden to the left of the move row. It returns to 0 when the cursor leaves the row.
  foeMoveOffset: 0,
  // Music follows the live battle. After it ends, music plays from the moment a replay begins (🔁, or ⏯️ with no replay
  // running) until the replay reaches its last step. Pausing on a turn does not stop it.
  replayMusic: false,
};
