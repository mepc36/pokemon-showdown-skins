// Playing a saved battle again in the app (v1.104.0; Martin, 2026-12-30: "I want to be able to rewatch old replays
// within our UI ... watchable in our UI just like replays right after a battle has ended can be watched").
// What is kept for a battle is every message the server sent for its room (replay-logs.js). To play it again, those
// messages go through a session of their own, one that has no connection and keeps nothing: it reads them exactly as
// the live session did, so the battle's lines, its requests, its chat and how it ended come out the same way. Then:
//   the field       gets the battle's lines in one go, and the replay then plays from the battle's start
//   the requests    are noted one after the other, as redraw() noted them during the battle: your team, each
//                   Pokémon's moves, the move lists by turn (for the replay's move row)
//   app.watch       holds the fields of that session's state that are about one battle; main.js lays them over the
//                   live session's state (watchedState), so every view shows an ended battle, as right after one
// The live session stays signed in, with its challenges. A battle of its own that had ended is put away first
// (leaveEndedBattle), as a search puts it away; its replay is in the list like every other. Find Battle works, and a
// search or a battle of your own that starts puts the saved battle away (main.js).
// What differs from the minutes after a real battle, on purpose: the chat cannot be written in, the Challenge view
// names nobody for a rematch, and a game of a series shows the two names with no "Set:" score, which is not kept.
// Nothing is counted or sent: the playing session has a storage of its own and no socket.
import {ShowdownSession} from './session.mjs';
import {isDoublesRoom} from './protocol.mjs';
import {app} from './app-state.js';
import {clearBattleNotes, noteRequest, ownTeam} from './battle-state.js';
import {hasReplayLog, readReplayLog} from './replay-logs.js';
import {$, modal, closeModal} from './ui.js';
import {reportError} from './views/errors.js';

// The fields of a session's state that are about one battle. Everything else stays the live session's.
const BATTLE_FIELDS = [
  'room',
  'request',
  'pending',
  'chosen',
  'recovering',
  'ended',
  'notice',
  'timer',
  'timerOn',
  'timerPending',
  'timerSeconds',
  'timerTotal',
  'timerAt',
  'timerRunning',
  'foeTimerSeconds',
  'teraSides',
  'chat',
  'chatNotice',
  'sent',
];

// The state the views draw from: the live session's, with the saved battle's own fields over it while one is played.
// A series' score is not kept with a saved battle, so no series shows.
export const watchedState = real => (app.watch ? {...real, ...app.watch.state, series: null} : real);

// A battle, a search, a challenge or a series of your own is under way, so the battle view is not free.
function busy() {
  const live = app.session?.state;
  return (
    !live ||
    !!(live.room && !live.ended) ||
    !!live.searching ||
    !!live.challengeTo ||
    !!live.challengers?.length ||
    !!(live.series && !live.series.over)
  );
}
// Whether A on this replay plays it in the app: its battle is kept, and the battle view is free. Otherwise A opens
// it on Showdown's site.
export const canWatch = replay => hasReplayLog(replay?.url) && !busy();

// Reads a kept battle's messages the way the live session read them. Returns the playing session, the battle's lines
// since the room's log last arrived whole, and every request with the newest turn named when it was in force.
function readBattle(battle) {
  const kept = new Map();
  const storage = {
    getItem: key => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => kept.set(key, String(value)),
    removeItem: key => kept.delete(key),
  };
  let lines = [];
  const steps = [];
  const player = new ShowdownSession({
    url: '',
    username: battle.user,
    auth: {hasToken: () => false},
    storage,
    Socket: null,
    schedule: () => 0,
    cancel: () => {},
    onBattle(packet) {
      if (packet.snapshot) lines = [];
      lines.push(...packet.lines);
    },
    onState(state) {
      steps.push({request: state.request, turn: player.turn});
    },
  });
  for (const message of battle.messages) {
    try {
      player.receive(`>${battle.room}\n${message.join('\n')}`);
    } catch {}
  }
  return {player, lines, steps};
}

// Plays the saved battle of this replay again. Resolves to whether it did.
export async function watchReplay(replay) {
  const battle = await readReplayLog(replay.url);
  if (!battle?.messages?.length || busy()) return false;
  try {
    const {player, lines, steps} = readBattle(battle);
    if (player.state.room !== battle.room || !player.state.ended) return false;
    if (modal.open) closeModal();
    app.fixture = false;
    const state = Object.fromEntries(BATTLE_FIELDS.map(field => [field, player.state[field]]));
    app.watch = {
      url: replay.url,
      user: battle.user,
      state: {...state, replayUrl: replay.url},
      natures: Array.isArray(battle.natures) ? battle.natures : [],
      steps,
    };
    // The field: the whole battle in one go, with your own Pokémon from the last request that names them.
    const request = steps.findLast(step => step.request?.side)?.request || null;
    app.arena.receive({room: battle.room, lines, snapshot: true, request});
    // A battle of your own that has ended and is still on the battle view is put away first, as a search puts it
    // away. Then the live session publishes its state; main.js lays the saved battle over it and draws the view.
    app.session.leaveEndedBattle();
    app.session.emit();
    // The replay starts playing from the battle's start at once, as a press of Replay battle starts it, and the
    // cursor is on that button (Martin, 2026-12-30: "Shouldnt A just start the replay playing from turn 0?"). As
    // first built the battle stood at its end, as right after a battle, until Replay battle was pressed.
    $('replay')?.focus({preventScroll: true});
    $('replay')?.click();
    return true;
  } catch (error) {
    app.watch = null;
    reportError(error, 'saved battle');
    return false;
  }
}

// Notes every request of the saved battle, as redraw() noted them while the battle was played. main.js calls this
// once the saved battle's state is in place and before the battle view is drawn. What the last battle left is
// cleared first, also when the saved battle is the one that was already on the battle view.
export function fillWatched() {
  const steps = app.watch?.steps;
  if (!steps) return;
  app.watch.steps = null;
  clearBattleNotes();
  app.doublesView?.reset();
  app.previewIndex = null;
  app.ownRing = null;
  app.foeRing = null;
  app.foeMoveIndex = null;
  const doubles = isDoublesRoom(app.watch.state.room);
  for (const {request, turn} of steps) {
    if (doubles) {
      if (request?.side) app.lastRequest = request;
      app.doublesView?.note(request);
    } else noteRequest(request, turn);
    // Your team's order is the lead first and then the rest as first seen, so it is worked out request by request.
    if (request?.side) ownTeam();
  }
}
