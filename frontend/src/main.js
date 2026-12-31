// Where the app starts. It builds the session, the battlefield and the controller (`init`), and wires the buttons,
// keys and events to the views. The views are in src/views/, the values they share in app-state.js, and what they
// ask about the battle in battle-state.js.
import './styles.css';
import './battle-data.ts';
import {ShowdownSession} from './session.mjs';
import {ShowdownAuth} from './auth.mjs';
import {createDoublesView} from './doubles-view.js';
import {startController, navigate} from './controller.mjs';
import {startFinger, controllerUsed} from './finger.js';
import {cryFile} from './music.js';
import {readSavedSets} from './sets-update.mjs';
import {readSavedVgcSets} from './vgc-sets.mjs';
import {assetPath, missingAssetWarning} from './assets.mjs';
import {fitMoveDescription, fitFoePage} from './info-components.mjs';
import {demoLines, demoRequest} from './demo.mjs';
import {app} from './app-state.js';
import {$, modal, closeModal} from './ui.js';
import {
  clearBattleNotes,
  doublesMode,
  music,
  sets,
  vgcSets,
  DEMO_ROOM,
  currentRequest,
  ownTeam,
  updateMusic,
} from './battle-state.js';
import {reportError, reportWarning, safe, turnErrorsPage} from './views/errors.js';
import {lookForNewerSets, lookForNewerVgcSets} from './sets-watch.js';
import {updateTimer, replayRowHtml, wireReplayRow, redraw} from './views/battle-screen.js';
import {openChat, showChat, refreshChat, stepChatSpot} from './views/chat.js';
import {openCalc, stepCalcSet, loadCalc} from './views/calc.js';
import {showMenu, showAdmin, drawBotsReport} from './views/select-menu.js';
import {
  incomingChallenger,
  pressChallenge,
  showBattleMenu,
  showFormatMenu,
  challengeDeclined,
} from './views/start-menu.js';
import {readyAsked, stepAtReady, duringPress, tickSeries} from './views/series.js';
import {showTeams, turnTeamsPage, openTeamDetail, showTeamProblems} from './views/vgc-teams.js';
import {showStats} from './views/ladder-stats.js';
import {
  turnReplaysPage,
  toggleReplayFavorite,
  askDeleteReplay,
  switchReplaysTab,
  backToReplays,
} from './views/replays.js';
import {readReplays} from './replays.mjs';
import {loadReplayLogs, saveReplayLog} from './replay-logs.js';
import {watchedState, fillWatched} from './saved-battle.js';
import {showInfo, navigateInfo, info} from './views/pages.js';
import {
  focusFirstMove,
  setFoeMovePreview,
  slideFoeMoves,
  setFoeRing,
  setOwnRing,
  setPreview,
} from './views/move-row.js';
import {panelSizes} from './views/side-panels.js';
import {showTeam, restRings, takeBackChoice} from './views/roster.js';

$('modal-close').onclick = closeModal;
modal.addEventListener('cancel', event => {
  event.preventDefault();
  closeModal();
});
new MutationObserver(refreshChat).observe($('hidden-log'), {childList: true, subtree: true});
$('challenge-a').onclick = () => pressChallenge('a');
$('challenge-b').onclick = () => pressChallenge('b');
// A move page fits its description to the space it has, and an opponent's page its size, so a new screen size fits
// them again.
window.addEventListener('resize', () => {
  if (modal.open && app.infoPage) fitMoveDescription($('info-content'));
  if (modal.open && app.infoPage && modal.dataset.foePage === 'true') fitFoePage($('info-content'));
});
document.addEventListener('focusin', event => {
  if (doublesMode()) return; // doubles-view.js has its own
  const id = event.target.id || '';
  const index = Number(id.match(/^move-(\d+)$/)?.[1]);
  const move = currentRequest()?.active?.[0]?.moves?.[index - 1];
  if (move) app.selectedMoveId = move.id;
  // The cursor on a bench Pokémon previews it; anywhere in the move row or header returns to the active one.
  // The cursor on a team button also puts that side's ring there (v1.79.0): the side panels compare the two ringed
  // Pokémon. A ring stays where it was left when the cursor goes anywhere else.
  const own = id.match(/^switch-(\d+)$/);
  if (own) {
    setPreview(Number(own[1]));
    setOwnRing(Number(own[1]));
  } else if (move || (event.target.closest('.moves') && !event.target.classList.contains('move-preview')))
    setPreview(null);
  const foe = id.match(/^opponent-(\d+)$/);
  if (foe) setFoeRing(Number(foe[1]));
  // Their slid move row returns to its first four moves once the cursor is anywhere else on the battle screen.
  if (app.foeMoveOffset && !event.target.classList.contains('move-preview') && !event.target.closest('dialog')) {
    app.foeMoveOffset = 0;
    redraw();
  }
  if (foe || move || (event.target.closest('.moves') && !event.target.classList.contains('move-preview')) || own)
    setFoeMovePreview(foe ? Number(foe[1]) : null);
});
for (const panel of [$('matchup-own'), $('matchup-foe')]) if (panel) panelSizes.observe(panel);
// Audio may only start inside an event the browser counts as a user gesture. A finger's pointerdown is not one
// (HTML spec); WebKit lifts its audio restriction on touchend. A mouse click counts on pointerdown.
for (const type of ['pointerdown', 'touchend']) document.addEventListener(type, () => music.unlock(), {passive: true});
// The battle room whose tune is playing. A different room is a new battle, which gets a new tune.
let musicRoom = '';
document.addEventListener('keydown', event => {
  if (!event.repeat && event.isTrusted) music.unlock();
});
async function init() {
  // The version badge tells a fresh deploy from an iPad cache hit. Bump package.json on every release.
  $('app-version').textContent = typeof __APP_VERSION__ === 'string' ? `v${__APP_VERSION__}` : '';
  app.config = await fetch('./config.json', {cache: 'no-store'}).then(response => response.json());
  app.auth = new ShowdownAuth(localStorage.getItem('ps-mve-client-id') || app.config.clientId);
  try {
    app.ignoreButtons = new Set(JSON.parse(localStorage.getItem('ps-mve-ignored') || '[]'));
  } catch {}
  const {Arena, onCry} = await import('./renderer.js');
  // A Pokémon's cry sounds as it switches in, unless the page is in the background.
  onCry((species, delay) => {
    if (!document.hidden) music.cry(cryFile(species), delay);
  });
  // The field tells the app whenever it shows something new: a turn's lines arrived, or a step of the animation played.
  app.arena = new Arena($('arena'), $('hidden-log'), () => {
    redraw();
    // A replay ends when it reaches the last step; that lands here.
    if (app.replayMusic) updateMusic();
  });
  app.arena.setFit('wide');
  app.arena.setsSnapshot = () => sets.snapshot;
  // Showdown's own team code turns the teambuilder's export text into the packed line the server takes.
  const {Teams} = await import('../vendor/pokemon-showdown/battle-teams');
  const packTeam = text => {
    const team = Teams.import(text);
    return team.length ? Teams.pack(team) : '';
  };
  app.arena.receive({room: DEMO_ROOM, lines: demoLines, snapshot: true, request: demoRequest});
  app.session = new ShowdownSession({
    url: app.config.server,
    // The account of the sign-in saved in this browser; '' when nobody has signed in here yet (v1.88.0).
    username: app.auth.user(),
    auth: app.auth,
    storage: localStorage,
    packTeam,
    onDeclined: challengeDeclined,
    // A battle's messages arrive with its replay's link, and are kept so the app can play the battle again
    // (v1.104.0, replay-logs.js). Only the battles of the saved replays stay kept.
    onReplay(battle) {
      void saveReplayLog(
        battle,
        readReplays(localStorage).map(replay => replay.url),
      );
    },
    onState(live) {
      // A search, or a battle of your own that is under way, puts a saved battle that is being played again away
      // (v1.104.0), as a search puts a finished battle away.
      if (app.watch && ((live.room && !live.ended) || live.searching)) app.watch = null;
      // While a saved battle is played again, its own fields lie over the live session's state (saved-battle.js).
      const next = watchedState(live);
      const problems = next.teamProblems && next.teamProblems !== app.state.teamProblems ? next.teamProblems : null;
      if (next.room !== app.state.room) app.doublesView?.reset();
      if (app.state.room && !next.room) clearBattleNotes();
      // A saved battle that is played again is no new battle to the music: the tune stays the one it was, so the
      // next battle of your own still gets another one.
      if (live.room && live.room !== musicRoom) {
        musicRoom = live.room;
        music.newBattle();
      }
      // A new battle starts on your active Pokémon: nothing from the last battle stays previewed, and the cursor
      // lands on the first move instead of on the roster slot it was left on.
      if (next.room !== app.state.room) {
        app.previewIndex = null;
        app.ownRing = null;
        app.foeRing = null;
        app.foeMoveIndex = null;
        app.landOnFirstMove = !!next.room;
      }
      // Your ring goes back to your Pokémon on the field when a choice is sent and when a new turn asks for one. A
      // new turn also takes their ring off a Pokémon that has fainted. (A VGC battle does the same in doubles-view.js.)
      const newTurn = next.request?.rqid !== app.state.request?.rqid;
      if (newTurn || (next.pending && !app.state.pending)) app.ownRing = null;
      if (newTurn && app.foeRing && app.arena?.opponents()[app.foeRing - 1]?.fainted) app.foeRing = null;
      // A battle that starts while the Start menu or the challenge view is open closes it.
      if (
        next.room &&
        next.room !== app.state.room &&
        modal.open &&
        ['battle', 'challenge'].includes(modal.dataset.view)
      )
        closeModal();
      app.state = next;
      // A saved battle that was just opened has its requests noted now, before the battle view is drawn.
      fillWatched();
      updateMusic();
      redraw();
      drawBotsReport();
      if (problems) showTeamProblems(problems);
    },
    onBattle(packet) {
      try {
        // While a saved battle is played again (v1.104.0), a late line of the last real battle's room is left out:
        // the field shows the saved battle. A room's whole log is a battle of your own starting, which puts the
        // saved battle away.
        if (app.watch && !packet.snapshot) return;
        const other = !!app.watch || app.arena.room !== packet.room;
        app.watch = null;
        if (other) {
          clearBattleNotes();
          if (modal.open && app.infoPage) closeModal();
        }
        app.arena.receive(packet);
      } catch (error) {
        reportError(error, 'battle display');
      }
    },
  });
  app.state = app.session.state;
  // Which saved replays have their battle kept in this browser, so A on one plays it in the app.
  void loadReplayLogs();
  app.doublesView = createDoublesView({
    session: app.session,
    arena: app.arena,
    modal,
    state: () => app.state,
    active: doublesMode,
    ownTeam,
    safe,
    showInfo,
    replayRow: replayRowHtml,
    wireReplayRow,
    redraw,
  });
  redraw();
  setInterval(() => {
    updateTimer();
    tickSeries();
  }, 1000);
  // Their move row lists moves from the sets data (foeMoveSlots), so the battle view is drawn again once that data has loaded.
  // The sets data: the copy shipped with the app, or a newer one this browser saved earlier. Then, in the background, the
  // look for a newer copy (once a day at most). The app never waits for that look.
  void sets.load().then(shipped => {
    const saved = shipped ? readSavedSets(localStorage, shipped) : null;
    if (saved) sets.use(saved);
    redraw();
    if (shipped) void lookForNewerSets();
  });
  // The VGC sets data, for the damage calc view's set buttons in a VGC battle: the copy shipped with the app, or a
  // newer one this browser saved, and then the same daily look in the background. The calculator itself is loaded
  // in the background too, so the view opens at once.
  void vgcSets.load().then(shipped => {
    const saved = shipped ? readSavedVgcSets(localStorage, shipped) : null;
    if (saved) vgcSets.use(saved);
    if (shipped) void lookForNewerVgcSets();
  });
  void loadCalc().catch(() => {});
  // What a button of the controller or a key does. A finger's gestures go through this same function (finger.js),
  // by way of `act` below.
  const handle = action => {
    // An incoming challenge takes every button until it is answered: A and B answer it and the rest do nothing.
    // Only the error view, which stays open over it, keeps its own B.
    if (!modal.open && incomingChallenger()) {
      const onSecond = document.activeElement === $('challenge-b');
      if (action === 'left' || action === 'right')
        $(onSecond ? 'challenge-a' : 'challenge-b').focus({preventScroll: true});
      else if (action === 'confirm') pressChallenge(onSecond ? 'b' : 'a');
      else if (action === 'cancel' && app.challengeStep.choice) pressChallenge('b');
      return;
    }
    // Between two games of a best-of-three series the cursor starts on the Ready button, and A there presses it.
    // The Ready button is one more stop above the replay buttons (stepAtReady in views/series.js). Every other
    // button works as it does after any finished battle (v1.107.0): the top bumpers show a team row, the d-pad
    // moves along the rows, and Y, ZL and ZR do their jobs. Before, the d-pad reached only the replay buttons, and
    // the bumpers, B and Y did nothing.
    if (!modal.open && readyAsked() && stepAtReady(action)) return;
    if (['up', 'down', 'left', 'right'].includes(action)) {
      if (modal.open && app.infoPage) {
        navigateInfo(action);
        return;
      }
      if (modal.open && modal.dataset.view === 'chat') {
        if (action === 'up') showChat(-1);
        else if (action === 'down') showChat(1);
        // v1.67.0: Left and Right pick the spot at the left or the right in the turn's row. The cursor stays on Send
        // (Martin, 2026-12-09); before v1.65.0 they moved it between the × and Send, and until v1.66.1 they turned
        // a long turn's pages. One thing is left of the first: while the typing cursor is in the text box after a
        // tap, Left and Right bring the cursor back to Send, so the controller is never stuck in the box.
        else {
          if (document.activeElement === $('chat-text')) $('send-chat').focus({preventScroll: true});
          stepChatSpot(action === 'right' ? 1 : -1);
        }
        return;
      }
      if (modal.open && modal.dataset.view === 'teams' && turnTeamsPage(action)) return;
      if (modal.open && modal.dataset.view === 'replays' && turnReplaysPage(action)) return;
      // The Errors view: Up and Down turn its page, and the cursor never leaves Clear, its one button.
      if (modal.open && modal.dataset.view === 'errors') {
        if (action === 'up' || action === 'down') turnErrorsPage(action === 'down' ? 1 : -1);
        return;
      }
      // The damage calc: Left and Right move the cursor along the set buttons, and it never leaves them.
      if (modal.open && modal.dataset.view === 'calc') {
        if (action === 'left' || action === 'right') stepCalcSet(action === 'right' ? 1 : -1);
        return;
      }
      if (!modal.open && slideFoeMoves(action)) return;
      navigate(action);
      return;
    }
    if (action === 'cancel') {
      // B on the battle screen takes back a choice and does nothing else (v1.95.0): a pending choice (and its Tera),
      // or a Tera that is switched on with no choice sent yet. It works from your own moves or from the Pokémon
      // button you pressed, and nowhere else. With a menu, view or page open, B only closes it.
      // On the controller check it only shows its number.
      // B closes a move or Pokémon page and the chat too; Y (or I) and X (or C) also close the one they opened.
      if (modal.open && modal.dataset.view === 'diagnostics') return;
      // A view opened from the Select menu goes back to that menu; a second B closes the menu.
      else if (
        modal.open &&
        ['stats', 'controls', 'typechart', 'options', 'replays', 'admin'].includes(modal.dataset.view)
      )
        // The cursor lands on the button that opened the view B just left (v1.83.0).
        showMenu(modal.dataset.view);
      // Errors and Setup are opened from the Admin view (v1.96.0), and go back to it the same way.
      else if (modal.open && ['errors', 'setup'].includes(modal.dataset.view)) showAdmin(modal.dataset.view);
      // A view opened from the Start menu goes back to that menu the same way, with the cursor on the button that
      // opened it (v1.84.0): Challenge a user, the Format view, and the choice between a game and a series.
      else if (modal.open && modal.dataset.view === 'challenge') showBattleMenu('challenge');
      else if (modal.open && modal.dataset.view === 'formatmenu') showBattleMenu('format');
      else if (modal.open && modal.dataset.view === 'forfeit') showBattleMenu('forfeit');
      // The view that asks before a replay is deleted goes back to the Replays view, with the cursor on that replay.
      else if (modal.open && modal.dataset.view === 'replaydelete') backToReplays();
      // The VGC team list goes back to the Format view, which opened it.
      else if (modal.open && modal.dataset.view === 'teams') showFormatMenu('vgc-team');
      // The format list goes back to the view it was opened from, which now shows the picked format.
      // A team's Pokémon go back to the team list, with the cursor on that team.
      else if (modal.open && modal.dataset.view === 'teamdetail') showTeams(false, app.teamDetail.id);
      else if (modal.open && modal.dataset.view === 'formats') {
        if (app.formatsFor === 'stats') showStats();
        else showFormatMenu('pick-format');
      } else if (modal.open) closeModal();
      // While the app is finding an opponent, B on the battle view cancels the search (v1.75.0; Martin, 2026-12-21:
      // "pressing b when searching for an opponent should cancel the search. i shouldnt have to press start and
      // opress cancel search. get rid of that button"). Before, the Start menu's first button read "Cancel search".
      // The Start menu then opens, where the search was started (v1.77.0; Martin, 2026-12-21: "pressing b or screen
      // during find an opponent should bring u back to start menu not to empty battle screen").
      else if (app.state.searching && !app.fixture) {
        app.session.cancelSearch();
        showBattleMenu();
      }
      // A challenge this account sent, by Challenge User or by Rematch, that still waits for its answer: B on the
      // battle view cancels it and opens the Start menu, as it does for a search (v1.83.0; Martin, 2026-12-26:
      // "Pressing b during rematch or challenge does not cancel search and bring you back to start menu like doing
      // so on initial find battle button does"). The Start menu's "Cancel challenge" button still does the same.
      else if (app.state.challengeTo && !app.fixture) {
        app.session.cancelChallenge();
        showBattleMenu();
      }
      // B on the battle view takes back a choice and does nothing else (v1.95.0; takeBackChoice in views/roster.js
      // has his words and the places where it works). A doubles battle has its own (cancel in doubles-view.js).
      else if (doublesMode()) app.doublesView.cancel();
      else takeBackChoice();
      return;
    }
    if (action === 'confirm') {
      // In the chat A sends what is typed, also while the typing cursor is in the text box after a tap on it. The
      // cursor never goes to the box and nothing moves it from there to Send, so A in the box is A on Send.
      if (modal.open && modal.dataset.view === 'chat' && document.activeElement === $('chat-text'))
        $('chat-form').requestSubmit();
      else if (document.activeElement?.matches('[data-nav], [data-info-tab], .inspection-footer button'))
        document.activeElement.click();
      else navigate('right');
      return;
    }
    // Select closes the Select menu and Start closes the Start menu; either still opens its own menu from the battle screen.
    if (action === 'tools' && modal.open && modal.dataset.view === 'menu') {
      closeModal();
      return;
    }
    if (action === 'battle' && modal.open && modal.dataset.view === 'battle') {
      closeModal();
      return;
    }
    // X opens the chat from the battle screen and closes it again; with anything else open it does nothing.
    if (action === 'chat' && modal.open && modal.dataset.view === 'chat') {
      closeModal();
      return;
    }
    // The bottom left trigger (or D) opens the damage calc from the battle screen and closes it again; with anything
    // else open it does nothing.
    if (action === 'calc' && modal.open && modal.dataset.view === 'calc') {
      closeModal();
      return;
    }
    // Y and the keyboard key I close the Pokémon or move page they opened, from any of its pages.
    if (action === 'infoToggle') action = 'info';
    if (action === 'info' && modal.open && app.infoPage) {
      closeModal();
      return;
    }
    // In the team list Y shows the team under the cursor, and Y again goes back to the list.
    if (action === 'info' && modal.open && modal.dataset.view === 'teams') {
      openTeamDetail();
      return;
    }
    if (action === 'info' && modal.open && modal.dataset.view === 'teamdetail') {
      showTeams(false, app.teamDetail.id);
      return;
    }
    // The Replays view (v1.105.0): Y marks the replay under the cursor a favorite or takes the mark away, X asks
    // whether to delete it, and the top bumpers switch between all replays (left) and the favorites (right).
    if (modal.open && modal.dataset.view === 'replays') {
      if (action === 'info') toggleReplayFavorite();
      else if (action === 'chat') askDeleteReplay();
      else if (action === 'home' || action === 'foe') switchReplaysTab(action === 'foe' ? 'favorites' : 'all');
      return;
    }
    if (modal.open) return;
    // The top left bumper shows the own row and puts the cursor on the own active Pokémon's first move.
    // The top right bumper shows the opponent row and puts the cursor on their active Pokémon's roster button.
    // Each also does that while its row is already showing. Y opens the page of whatever is under the cursor.
    ({
      home: () => {
        showTeam('own');
        focusFirstMove();
      },
      foe: () => showTeam('opponent'),
      info,
      tools: showMenu,
      battle: showBattleMenu,
      chat: openChat,
      calc: () => void openCalc().catch(error => reportError(error, 'damage calc')),
      // The bottom right trigger (or R) puts both rings back on the active Pokémon (restRings in views/roster.js).
      rest: restRings,
    })[action]?.();
  };
  // Between two games of a series the cursor stays where the button put it (duringPress in views/series.js).
  const act = action => duringPress(() => handle(action));
  startController({
    ignored: () => app.ignoreButtons,
    diagnostic(line) {
      app.diagnosticLines = [...app.diagnosticLines.slice(-2), line];
      if ($('input-log')) $('input-log').textContent = app.diagnosticLines.join('\n');
    },
    // A press on the controller or a key also puts the finger's buttons away again.
    action(action) {
      controllerUsed();
      act(action);
    },
  });
  startFinger(act);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      music.update(false);
      return;
    }
    if (!app.fixture && !app.session.stopped && Date.now() - app.session.lastMessage > 30000) app.session.connect();
    updateMusic();
  });
}
init().catch(error => {
  reportError(error, 'startup');
  console.error(error);
});
// Errors outside the guarded paths (event handlers, timers, promises) open the error view too.
window.addEventListener('error', event => {
  if (event.error) reportError(event.error, 'uncaught');
});
// v1.55.0 (Martin, 2026-12-05): pictures come from the assets bucket (assets.mjs), no longer from Showdown's server. A
// picture that does not load from there, such as the sprite of a Pokémon Showdown added after the bucket's last sync,
// stays empty on the field and adds one warning line that names the file. The battle carries on. The app does not
// load the file from Showdown's server instead. One line per page load, for the first such file.
// A failed load does not bubble, so this listens in the capture phase.
document.addEventListener(
  'error',
  event => {
    const path = assetPath(event.target?.src);
    if (path) reportWarning('asset', missingAssetWarning(path));
  },
  true,
);
window.addEventListener('unhandledrejection', event => reportError(event.reason, 'promise'));
