import {
  parsePacket,
  splitLine,
  toID,
  isBattleRoom,
  roomFormat,
  choiceCommand,
  userName,
  isSeriesRoom,
  isSeriesGameRoom,
  isRandomRoom,
  seriesFormat,
} from './protocol.mjs';
import {
  pickVgcFormat,
  pickVgcBo3Format,
  formatNames,
  parseTeamList,
  parseTeamPage,
  teamProblems,
  rememberNatures,
  sentNatures,
  shortFormatName,
} from './teams.mjs';
import {seriesGames, seriesScore, readyQuestion, readySeconds, READY_SECONDS} from './series.mjs';
import {recordResult, recordElo, ratingChange} from './record.mjs';
import {useRecentUser, cleanUserName} from './recent-users.mjs';
import {rememberReplay} from './replays.mjs';
import {RANDOM, randomChallengeFormat, isRandomChallenge} from './formats.mjs';
import {readOptions} from './options.mjs';

const FORMAT = RANDOM.id;
// The newest chat messages of a battle that are kept; older ones drop off.
const CHAT_LIMIT = 200;
// The longest chat message the app sends. The server takes up to 1000 characters (MAX_MESSAGE_LENGTH in server/chat.ts).
export const CHAT_MESSAGE_LIMIT = 300;
// What the app answers when a VGC battle's server asks whether both players show each other their team sheets
// (v1.72.0; the Sheets button of the Start menu sets it). 'open' accepts; anything else, also nothing, declines, as the
// app always did before.
export const SHEETS_KEY = 'ps-mve-vgc-sheets';
// The name of the team last sent for a VGC battle (v1.103.0), kept for that battle's row in the list of saved replays.
const SENT_TEAM_KEY = 'ps-mve-vgc-sent-team';
// The server's reason for not posting a chat message, when it arrives as HTML and not as an |error| line: only the
// text inside the marked element is read, and it is shown as plain text.
//   |html|<div class="message-error">You must be registered to chat in temporary rooms (like battles).</div>…
//   |raw|<strong class="message-throttle-notice">Your message was not sent because you've been typing too quickly.</strong>
const chatRefusalText = value =>
  (value.match(/class="message-(?:error|throttle-notice)"[^>]*>([^<]*)</)?.[1] || '')
    .replace(
      /&(amp|lt|gt|quot|apos|#39|#x27);/g,
      (_, name) => ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'"})[name],
    )
    .trim();

// What an |updateuser| line says about registered bots on the ladder (v1.102.0; Martin, 2026-12-29: "How can we be
// sure it's working?", and "Yes" to showing the server's own word in the Setup view). `value` is the line after
// "|updateuser|": NAME|NAMED|AVATAR|SETTINGS, where SETTINGS is the account's settings as JSON. Its `allowLadderBots`
// is false for an account that the server never matches with a registered bot (`matchmakingOK` in Showdown's
// server/ladders.ts), which is how every account starts. Returns true when bots are blocked, false when they are
// allowed, and null when the line has no settings or does not say.
export function botsBlockedIn(value) {
  const settings = String(value).split('|').slice(3).join('|');
  if (!settings) return null;
  try {
    const allowed = JSON.parse(settings)?.allowLadderBots;
    return typeof allowed === 'boolean' ? !allowed : null;
  } catch {
    return null;
  }
}

export class ShowdownSession {
  // packTeam turns a team's export text into the packed line "/utm" takes (main.js passes Showdown's own packer).
  constructor({
    url,
    username,
    auth,
    storage,
    Socket = WebSocket,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = id => clearTimeout(id),
    onState = () => {},
    onBattle = () => {},
    onDeclined = () => {},
    onReplay = () => {},
    packTeam = () => '',
  }) {
    Object.assign(this, {
      url,
      expectedUser: username || '',
      auth,
      storage,
      Socket,
      schedule,
      cancel,
      onState,
      onBattle,
      onDeclined,
      onReplay,
      packTeam,
    });
    // The server's name for each format it lists, by the format's id (teams.mjs formatNames).
    this.formatNames = {};
    this.epoch = 0;
    this.attempt = 0;
    this.stopped = true;
    this.games = []; // battle rooms the server says we are in, from updatesearch
    this.state = {
      status: 'Offline',
      // user: the account the app plays as, as Showdown writes its name: the one of the saved sign-in, and from then
      // on whichever account signs in (v1.88.0). '' until somebody has signed in on this browser.
      user: username || '',
      authenticated: false,
      // botsBlocked: what Showdown's server says about this connection's account and registered bots on the ladder
      // (v1.102.0). true: the account does not match into them; false: it allows it; null: the server has not said.
      // It is read from the settings the server sends with every |updateuser| line (`allowLadderBots`,
      // getUpdateuserText in Showdown's server/users.ts), never from what the app itself sent.
      botsBlocked: null,
      challenge: '',
      room: '',
      request: null,
      pending: false,
      chosen: null,
      recovering: false,
      searching: false,
      ended: false,
      notice: '',
      timer: '',
      timerOn: false,
      timerPending: false,
      timerSeconds: null,
      timerTotal: null,
      timerAt: 0,
      timerRunning: false,
      foeTimerSeconds: null,
      teraSides: [],
      // challengeTo: the user this account is challenging; challengeSent turns true once the server confirms it.
      // challengers: users whose challenge is waiting for his answer, oldest first. A challenge the app cannot accept
      // never waits: it is declined when it arrives (receivePrivateMessage).
      // challengeNotice: the server's last answer about a challenge (user not found, challenge rejected).
      // chat: what the two players wrote in this battle's room, as {turn, name, text, own}. The line that says the other
      // player left the room is kept here too, as {turn, name, text: 'left the room.', own: false, left: true}.
      // chatNotice: the server's reason for not posting the last chat message this app sent, or ''.
      challengeTo: '',
      challengeSent: false,
      challengers: [],
      challengeNotice: '',
      chat: [],
      chatNotice: '',
      // vgc: the Champions VGC format the server offers now, as {id, name}; null until the server has listed its formats.
      // vgcBo3: the same for its best-of-three format; null when the server lists none.
      // series: the best-of-three series this account is in, or was in last; null when there is none (newSeries below).
      vgcBo3: null,
      series: null,
      // teams: the account's uploaded teams, as [{id, title, format, formatName, pokemon}]; null until they have been asked for.
      // teamsStatus: '' | 'loading' | 'ready' | the server's words when the teams could not be read.
      // teamView: one team being looked at, {id, status, title, text}; status is 'loading', 'ready' or the reason it could not be read.
      // teamProblems: the server's reasons for rejecting the team of the last VGC search; null when there are none.
      // sent: the choice the server holds for this turn, as it was sent (doubles reads it; '' when there is none).
      // challengeFormats: the format of each waiting incoming challenge, by the challenger's id.
      vgc: null,
      teams: null,
      teamsStatus: '',
      teamView: null,
      teamProblems: null,
      sent: '',
      challengeFormats: {},
    };
    // Whatever waits for a team to be read from the account: {team, kind: 'search' | 'challenge' | 'accept', …}.
    // A VGC search, a VGC challenge and the answer to one all send the team as it is saved right now.
    this.pendingSearch = null;
    this.players = []; // ids of the two players of the current battle, from its |player| lines
    this.endedBattle = null; // what the saved replays say about the battle that just ended, until its link arrives
    // Every message the server sent for the current battle's room, in order, each as its lines (v1.104.0). When the
    // battle's replay link arrives they are handed to `onReplay`, so the app can keep them and play the battle
    // again later exactly as this session saw it, requests included (saved-battle.js). `logRoom` is the room they
    // belong to, and `endedLog` holds an ended battle's messages until its link arrives.
    this.roomLog = [];
    this.logRoom = '';
    this.endedLog = null;
    this.ownPokemon = []; // the names of your own Pokémon in the current battle, from the newest request
    this.playerNames = new Map(); // each player's name as the |player| line wrote it, by id
    this.rated = false; // whether the current battle is a rated (ladder) battle, from its |rated| line
    const room = storage.getItem('ps-mve-room');
    if (isBattleRoom(room)) this.state.room = room;
    // A series that was running when the page was closed: its room is joined again once signed in, and the server's
    // log of that room fills the rest in.
    const series = this.keptSeries();
    if (series) this.state.series = this.newSeries(series.room, series.rated);
  }
  // A best-of-three series (v1.73.0). The series has its own room; each game is an ordinary battle room, which
  // state.room follows one after the other.
  //   room, format   the series room and its format id
  //   games          one entry per game, as the series room lists them (seriesGames in series.mjs)
  //   own, foe       the games each player has won; game: the number of the game being played, or of the last one
  //   ready          the question between two games: null none, false asked and not answered, true answered
  //   readyGame      the number of the game the question is about
  //   readyUntil     when the server starts that game whatever the answers, as a time of this device's clock
  //   over, winner   the series has ended; winner is the name, or '' for a tie
  //   rated          a ladder series; its result is counted once, when the series ends
  newSeries(room, rated = false) {
    return {
      room,
      format: seriesFormat(room),
      games: [],
      own: 0,
      foe: 0,
      game: 0,
      ready: null,
      readyGame: 0,
      readyUntil: null,
      over: false,
      winner: '',
      rated,
    };
  }
  seriesLive() {
    return !!this.state.series && !this.state.series.over;
  }
  // The series room and whether it is rated are kept in this browser, so a reload comes back into the series.
  keptSeries() {
    try {
      const kept = JSON.parse(this.storage.getItem('ps-mve-series'));
      return isSeriesRoom(kept?.room) ? {room: kept.room, rated: !!kept.rated} : null;
    } catch {
      return null;
    }
  }
  keepSeries() {
    const series = this.state.series;
    if (series && !series.over)
      this.storage.setItem('ps-mve-series', JSON.stringify({room: series.room, rated: series.rated}));
    else this.storage.removeItem('ps-mve-series');
  }
  // One line of the series room.
  receiveSeriesLine(type, value) {
    const series = this.state.series;
    if (type === 'controlshtml') {
      series.games = seriesGames(value);
      Object.assign(series, seriesScore(series.games, this.expectedUser));
    } else if (type === 'c' && value.startsWith('~|')) {
      const question = readyQuestion(value.slice(2));
      if (!question) return;
      if (!question.asked) Object.assign(series, {ready: null, readyUntil: null});
      else
        Object.assign(series, {
          ready: question.ready,
          readyGame: question.game,
          readyUntil: series.readyUntil || Date.now() + READY_SECONDS * 1000,
        });
    } else if (type === 'inactive') {
      const seconds = readySeconds(value);
      if (seconds !== null && series.ready !== null) series.readyUntil = Date.now() + seconds * 1000;
    } else if ((type === 'win' || type === 'tie') && !series.over) {
      Object.assign(series, {over: true, winner: type === 'win' ? value : '', ready: null, readyUntil: null});
      // A series counts once in the ladder stats, as one win or one loss under its own format; a tie counts as neither.
      if (type === 'win' && series.rated)
        recordResult(this.storage, series.room, toID(value) === toID(this.expectedUser), Date.now(), series.format);
      this.keepSeries();
      this.send('/leave', series.room);
    } else if ((type === 'noinit' || type === 'deinit') && !series.over) {
      // The series is not on the server any more.
      this.state.series = null;
      this.keepSeries();
    }
  }
  timerRemaining(now = Date.now()) {
    if (this.state.timerSeconds == null) return null;
    return Math.max(
      0,
      this.state.timerSeconds - (this.state.timerRunning ? Math.floor((now - this.state.timerAt) / 1000) : 0),
    );
  }
  // Your total time (v1.108.0; Martin, 2027-01-01: "in vgc we are showing only one timer, the timer per turn. not the
  // overall timer"). The server names it once, in the line that starts a turn's clock, and then counts both clocks
  // down by the same seconds (nextTick in server/room-battle.ts), so the total is worked out from the turn's clock:
  // what the line named, less the seconds the turn's clock has lost since. The grace seconds are spent first; the
  // server gives them at team preview and at a random battle's first turn, and they are no part of the total.
  // null while the server has named no total.
  timerTotalRemaining(now = Date.now()) {
    const named = this.state.timerTotal,
      turn = this.timerRemaining(now);
    if (!named || turn == null) return null;
    return Math.max(0, named.total - Math.max(0, named.turn - turn - named.grace));
  }
  emit() {
    const running =
      this.state.timerOn &&
      this.state.timerSeconds != null &&
      this.state.authenticated &&
      !this.stopped &&
      !this.state.recovering &&
      !this.state.pending &&
      !this.state.request?.wait &&
      !this.state.ended;
    if (running !== this.state.timerRunning) {
      this.state.timerSeconds = this.timerRemaining();
      this.state.timerAt = Date.now();
      this.state.timerRunning = running;
    }
    this.onState({...this.state});
  }
  connect() {
    this.stopped = false;
    this.cancel(this.retry);
    this.cancel(this.heartbeat);
    const epoch = ++this.epoch;
    this.socket?.close();
    Object.assign(this.state, {
      status: 'Connecting…',
      authenticated: false,
      botsBlocked: null,
      challenge: '',
      request: null,
      pending: false,
      searching: false,
      recovering: !!this.state.room,
      notice: '',
      challengeTo: '',
      challengeSent: false,
      challengers: [],
    });
    this.awaitingChallengeReply = false;
    this.awaitingChatReply = false;
    this.forfeitOnStart = '';
    this.pendingSearch = null;
    this.emit();
    const socket = (this.socket = new this.Socket(this.url));
    socket.onopen = () => {
      if (epoch !== this.epoch) return;
      this.lastMessage = Date.now();
      this.state.status = 'Connected · waiting for challenge';
      this.emit();
      const pulse = () => {
        if (epoch !== this.epoch || this.stopped) return;
        if (Date.now() - this.lastMessage > 60000) {
          this.connect();
          return;
        }
        this.send(`/cmd userdetails ${toID(this.expectedUser)}`);
        this.heartbeat = this.schedule(pulse, 25000);
      };
      this.heartbeat = this.schedule(pulse, 25000);
    };
    socket.onmessage = event => {
      if (epoch === this.epoch) {
        this.lastMessage = Date.now();
        this.receive(event.data);
      }
    };
    socket.onerror = () => {
      if (epoch === this.epoch) this.state.notice = 'Connection failed. Check your network.';
    };
    socket.onclose = () => {
      if (epoch !== this.epoch || this.stopped) return;
      this.cancel(this.heartbeat);
      Object.assign(this.state, {
        status: 'Disconnected · reconnecting…',
        authenticated: false,
        botsBlocked: null,
        challenge: '',
        request: null,
        pending: false,
        searching: false,
        recovering: !!this.state.room,
        challengeTo: '',
        challengeSent: false,
        challengers: [],
      });
      this.emit();
      this.retry = this.schedule(() => this.connect(), Math.min(1000 * 2 ** this.attempt++, 15000));
    };
  }
  // What the app tells Showdown about registered bots on the ladder: the Options view's "Block bots on the ladder"
  // (`blockBots` in options.mjs, on by default). `/blockbots` opts the account out, which is also how every account
  // starts on the server, and `/allowbots` opts it in. `/noreply` keeps the server's answer out of the chat; the
  // server reports the changed setting in its next |updateuser| line, which `botsBlocked` is read from.
  // The official client's own checkbox sends the same two commands (panel-mainmenu.tsx).
  botsCommand() {
    return `/noreply /${readOptions(this.storage).blockBots ? 'blockbots' : 'allowbots'}`;
  }
  // The Options view calls this when its switch is pressed, so the server hears the new choice at once and not only
  // at the next search. Signed out, nothing is sent: the sign-in sends it.
  applyBotsOption() {
    if (this.state.authenticated) this.send(this.botsCommand());
  }
  stop() {
    this.stopped = true;
    ++this.epoch;
    this.cancel(this.retry);
    this.cancel(this.heartbeat);
    this.socket?.close();
    Object.assign(this.state, {
      status: 'Offline',
      authenticated: false,
      botsBlocked: null,
      challenge: '',
      request: null,
      searching: false,
      pending: false,
      challengeTo: '',
      challengeSent: false,
      challengers: [],
    });
    this.emit();
  }
  // The saved sign-in was cleared (Setup's "Clear saved sign-in", or another application ID): the app plays as nobody
  // until somebody signs in again.
  forgetUser() {
    this.expectedUser = this.state.user = '';
    this.emit();
  }
  send(text, room = '') {
    if (this.socket?.readyState !== 1) throw new Error('Connection is offline.');
    this.socket.send(`${room}|${text}`);
  }
  async login(interactive = false) {
    const {challenge} = this.state;
    const epoch = this.epoch;
    if (!challenge) throw new Error('Connect before signing in.');
    this.state.status = 'Signing in…';
    this.emit();
    try {
      const result = await this.auth.assertion(challenge, interactive);
      if (epoch !== this.epoch || this.state.challenge !== challenge || this.stopped) return;
      if (!result.assertion || /[\r\n|]/.test(result.assertion))
        throw new Error('Showdown did not return a valid login assertion.');
      if (!toID(result.user) || /[\r\n|,]/.test(result.user))
        throw new Error('Showdown did not return a valid account name.');
      // The app plays as the account that signed in, whichever it is (v1.88.0). Until then only the one account named
      // in public/config.json was let in ("Choose the NAME account on Showdown.").
      this.expectedUser = this.state.user = result.user;
      this.send(`/trn ${this.expectedUser},0,${result.assertion}`);
      this.emit();
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.state.status = 'Sign in required';
      this.state.notice = error.message;
      this.emit();
    }
  }
  receive(packet) {
    const {room, lines} = parsePacket(packet);
    // The account's teams arrive as pages: "view-teams-all-…" is the list and "view-team-NUMBER" is one team.
    if (/^view-teams?-/.test(room)) {
      this.receiveTeamPage(room, lines);
      this.emit();
      return;
    }
    const battleLines = [];
    const snapshot = lines.includes('|init|battle');
    // The room of a best-of-three series. Its snapshot starts the series, or reads a running one again after a reload.
    if (isSeriesRoom(room)) {
      if (snapshot && this.state.series?.room !== room) this.state.series = this.newSeries(room);
      else if (snapshot) Object.assign(this.state.series, {over: false, winner: ''});
      if (this.state.series?.room === room) {
        if (snapshot) this.keepSeries();
        for (const line of lines) this.receiveSeriesLine(...splitLine(line));
      }
      this.emit();
      return;
    }
    if (snapshot && isBattleRoom(room)) {
      // A snapshot for another room is ignored only while the remembered room is still a live game on the server.
      // The one exception is the battle of a challenge accepted during that battle (see acceptChallenge).
      // A series is given up as a whole: the forfeit goes to the series room, and that room's result line counts it.
      const leavingSeries = this.seriesLive() && this.forfeitOnStart === this.state.series.room;
      const forfeiting =
        !!this.forfeitOnStart &&
        this.state.room !== room &&
        (leavingSeries || (this.forfeitOnStart === this.state.room && !this.state.ended));
      if (
        !forfeiting &&
        this.state.room &&
        this.state.room !== room &&
        !this.state.ended &&
        this.games.includes(this.state.room)
      )
        return;
      if (forfeiting && leavingSeries) {
        this.send('/forfeit', this.state.series.room);
        if (this.state.room) this.send('/leave', this.state.room);
      } else if (forfeiting) {
        // The accepted challenge's battle has really started, so the battle that was running is given up now and not
        // a moment sooner. A forfeit is a loss; it is counted here because this room's result line is never read.
        this.send('/forfeit', this.state.room);
        if (this.rated) recordResult(this.storage, this.state.room, false, Date.now(), roomFormat(this.state.room));
        this.send('/leave', this.state.room);
        // A battle that starts from a challenge arrives while the last finished battle's room is still open; leave that room.
      } else if (this.state.room && this.state.room !== room && this.state.ended) this.send('/leave', this.state.room);
      this.forfeitOnStart = '';
      Object.assign(this.state, {
        room,
        ended: false,
        request: null,
        pending: false,
        recovering: true,
        searching: false,
        timer: '',
        timerOn: false,
        timerPending: false,
        timerSeconds: null,
        timerTotal: null,
        timerRunning: false,
        foeTimerSeconds: null,
        teraSides: [],
        challengeNotice: '',
        chat: [],
        chatNotice: '',
        sent: '',
      });
      this.storage.setItem('ps-mve-room', room);
      // A new battle starts a new list of its room's messages. The same room's log sent again (after a reconnect)
      // is added to the list it has, so the requests from before the reconnect are kept.
      if (this.logRoom !== room) {
        this.logRoom = room;
        this.roomLog = [];
      }
      // A battle that is no game of a series puts a finished series away.
      if (this.state.series?.over && !isSeriesGameRoom(room)) this.state.series = null;
      this.turn = 0;
      // The snapshot repeats the room's whole log, so the players, the rated line and the chat are read again from it.
      this.players = [];
      this.ownPokemon = [];
      this.playerNames = new Map();
      this.rated = false;
      this.awaitingChallengeReply = false;
      this.awaitingChatReply = false;
    }
    for (const line of lines) {
      const [type, value] = splitLine(line);
      if (!room) {
        if (type === 'challstr') {
          this.state.challenge = value;
          this.state.status = 'Sign in required';
          if (this.auth.hasToken()) void this.login();
        } else if (type === 'updateuser') {
          const [name, named] = value.split('|');
          this.state.botsBlocked = botsBlockedIn(value);
          const authenticated = named === '1' && !!toID(name) && toID(name) === toID(this.expectedUser);
          if (authenticated && !this.state.authenticated) {
            this.state.authenticated = true;
            this.state.status = `Signed in as ${name}`;
            this.state.notice = '';
            this.attempt = 0;
            this.send(this.botsCommand());
            if (this.state.room && !this.state.ended) this.send(`/join ${this.state.room}`);
            if (this.seriesLive()) this.send(`/join ${this.state.series.room}`);
          }
          if (!authenticated) this.state.authenticated = false;
        } else if (type === 'formats') {
          this.state.vgc = pickVgcFormat(value);
          this.state.vgcBo3 = pickVgcBo3Format(value);
          this.formatNames = formatNames(value);
        } else if (type === 'popup' && /replay\.pokemonshowdown\.com\//.test(value)) {
          // The server uploads the replay itself and answers /savereplay with a popup holding the link. It is read
          // before the popups below (v1.93.0): a popup with a replay's link is never the answer to a search or a
          // challenge, also while one of those answers is still awaited.
          this.state.replayUrl = value.match(/https:\/\/replay\.pokemonshowdown\.com\/[\w-]+/)[0];
          this.keepReplay();
        } else if (type === 'popup' && this.awaitingTeamCheck) {
          // The server checks the team when a search starts and refuses an illegal one with its reasons. Any other
          // refusal of that search arrives the same way and is shown in the server's own words.
          this.awaitingTeamCheck = false;
          Object.assign(this.state, {
            searching: false,
            teamProblems: teamProblems(value) || [value.replace(/\|+/g, ' ').trim()],
          });
        } else if (type === 'popup' && this.awaitingChallengeReply) {
          // The server refuses a challenge or an accept with a popup: the user was not found, is not accepting
          // challenges, cancelled first, and so on. Its text is shown as it is.
          // A refused accept starts no battle, so the battle that is running is kept.
          // A VGC challenge or accept whose team the server rejects gets the server's reasons instead.
          this.awaitingChallengeReply = false;
          this.forfeitOnStart = '';
          Object.assign(this.state, {
            challengeTo: '',
            challengeSent: false,
            ...(teamProblems(value)
              ? {teamProblems: teamProblems(value)}
              : {challengeNotice: value.replace(/\|+/g, ' ').trim()}),
          });
        } else if (type === 'pm') {
          this.receivePrivateMessage(value);
        } else if (type === 'popup' && this.awaitingChatReply) {
          // The server refuses a chat message with a popup when this account is not in the room any more.
          this.awaitingChatReply = false;
          this.state.chatNotice = value.replace(/\|+/g, ' ').trim();
        } else if (type === 'nametaken' || type === 'error' || type === 'popup') {
          this.state.notice = value.replace(/\|/g, ' ');
          if (type === 'nametaken') this.state.status = 'Sign in required';
        } else if (type === 'queryresponse' && value.startsWith('savereplay|')) {
          void this.uploadReplay(value.slice('savereplay|'.length));
        } else if (type === 'updatesearch') {
          try {
            const data = JSON.parse(value);
            this.state.searching = !!data.searching?.length || this.pendingSearch?.kind === 'search';
            if (data.searching?.length || Object.keys(data.games || {}).length) this.awaitingTeamCheck = false;
            this.games = Object.keys(data.games || {}).filter(isBattleRoom);
            // The server's game list is the truth. If the remembered room is not a live game but another battle is,
            // switch to that battle instead of waiting on the stale room forever.
            const live =
              !this.state.ended && this.games.includes(this.state.room)
                ? this.state.room
                : this.games.find(room => room !== this.state.room);
            if (live && live !== this.state.room && this.state.authenticated) {
              Object.assign(this.state, {room: live, ended: false, request: null, pending: false, recovering: true});
              this.storage.setItem('ps-mve-room', live);
              this.send(`/join ${live}`);
            } else if (!live && this.state.room && this.state.recovering && this.state.authenticated) {
              // The remembered battle is not a game on the server any more: nothing to restore.
              Object.assign(this.state, {room: '', request: null, recovering: false});
              this.storage.removeItem('ps-mve-room');
            }
          } catch {
            this.state.notice = 'Could not read matchmaking status.';
          }
        }
      }
      if (room && room === this.state.room) {
        if (type === 'request') {
          try {
            this.state.request = value ? JSON.parse(value) : null;
            // Your own Pokémon by name, for the saved replay's row (replays.mjs). The request is gone when the battle
            // ends, so the newest list is kept here: your six in a random battle, the four you brought in a VGC battle.
            const mine = this.state.request?.side?.pokemon;
            if (Array.isArray(mine) && mine.length)
              this.ownPokemon = mine.map(pokemon => String(pokemon.details || '').split(',')[0]);
            this.state.pending = false;
            this.state.recovering = false;
            this.state.sent = '';
          } catch {
            this.state.request = null;
            this.state.notice = 'Unreadable battle request. Reconnect to recover.';
          }
        } else if (type === 'sentchoice') {
          this.state.pending = !!value;
          this.state.sent = String(value || '');
          // After a reconnect the server repeats the choice it holds: "switch 4", and a move as it was sent
          // ("move 2 terastallize") or by its id ("move thunderbolt"); see getChoice() in sim/side.ts.
          const sent = String(value || '').match(/^(move|switch) (\S+)/);
          this.state.chosen = sent
            ? {kind: sent[1], ...(/^\d+$/.test(sent[2]) ? {index: Number(sent[2])} : {id: sent[2]})}
            : null;
        } else if (type === 'error') {
          this.state.notice = value;
          this.cancel(this.timerReply);
          this.state.timerPending = false;
          if (/\[(Invalid|Unavailable) choice\]/i.test(value)) this.state.pending = false;
          // The server answers a chat message it does not post with an |error| line in the room (checkChat in
          // server/chat.ts): "You are muted and cannot talk in this room." An error about a choice is not about the chat.
          else if (this.awaitingChatReply) {
            this.awaitingChatReply = false;
            this.state.chatNotice = value;
          }
        } else if ((type === 'html' || type === 'raw') && this.awaitingChatReply && chatRefusalText(value)) {
          this.awaitingChatReply = false;
          this.state.chatNotice = chatRefusalText(value);
        } else if (
          type === 'uhtml' &&
          value.startsWith('otsrequest|') &&
          value.includes('/rejectopenteamsheets') &&
          this.otsRoom !== room
        ) {
          // VGC asks both players at team preview whether to show each other their team sheets. The app answers
          // once per battle with what the Start menu's Sheets button says: "Sheets: Open" accepts, "Sheets: Closed"
          // declines (v1.72.0; until then the app always declined). The sheets show only when both players accept;
          // the server then sends one |showteam| line for each side, which Showdown's own client code reads.
          // After a reload the server repeats the battle's whole log, question included; the question is over once
          // the battle has started, and the server answers a late answer with an error.
          this.otsRoom = room;
          const over = lines.some(
            other => other === '|start' || other.startsWith('|turn|') || other.startsWith('|uhtmlchange|otsrequest|'),
          );
          if (this.state.authenticated && !over)
            this.send(
              this.storage.getItem(SHEETS_KEY) === 'open' ? '/acceptopenteamsheets' : '/rejectopenteamsheets',
              room,
            );
        } else if (type === 'player') {
          // |player|p1|Name|avatar|rating; a player who leaves is sent again with an empty name, which changes nothing.
          const [, name] = value.split('|');
          if (toID(name) && !this.players.includes(toID(name))) this.players.push(toID(name));
          if (toID(name)) this.playerNames.set(toID(name), name);
        } else if (type === 'rated') {
          this.rated = true;
          // Every game of a ladder series says so. The series is what counts, so the series remembers it.
          if (this.seriesLive() && isSeriesGameRoom(room) && !this.state.series.rated) {
            this.state.series.rated = true;
            this.keepSeries();
          }
        } else if (type === 'c' || type === 'c:') {
          // |c|USER|MESSAGE and |c:|TIMESTAMP|USER|MESSAGE. Only what the two players wrote is kept, as plain text;
          // commands (a leading "/") are not chat. A message that starts with "//" is text that starts with "/".
          const parts = value.split('|');
          if (type === 'c:') parts.shift();
          const name = userName(parts[0]),
            text = parts.slice(1).join('|');
          if (this.players.includes(toID(name)) && text && (!text.startsWith('/') || text.startsWith('//'))) {
            const message = {
              turn: this.turn,
              name,
              text: text.startsWith('//') ? text.slice(1) : text,
              own: toID(name) === toID(this.expectedUser),
            };
            this.state.chat = [...this.state.chat, message].slice(-CHAT_LIMIT);
            // The server posted the message this app sent, so nothing was refused.
            if (message.own && this.awaitingChatReply) {
              this.awaitingChatReply = false;
              this.state.chatNotice = '';
            }
          }
        } else if (type === 'l' || type === 'L' || type === 'leave') {
          // |l|☆Name: a user left the battle's room. When it is the other player, the chat gets a line that says so,
          // with the turn it happened in (v1.60.0; Martin, 2026-12-07: "we need to print a msg when the other user
          // leaves the room"). Spectators and your own leaving (another tab of yours closing) add no line. The unread
          // mark over the field does not show for this line (views/chat.js).
          const id = toID(userName(value));
          if (this.players.includes(id) && id !== toID(this.expectedUser)) {
            const message = {
              turn: this.turn,
              name: this.playerNames.get(id) || userName(value),
              text: 'left the room.',
              own: false,
              left: true,
            };
            this.state.chat = [...this.state.chat, message].slice(-CHAT_LIMIT);
          }
        } else if (type === 'turn') {
          this.turn = Number(value) || 0;
          // Their clock gains time each turn and the server does not say how much is left, so last turn's value is dropped.
          // A clock at or under 30 seconds is announced again right after this line.
          this.state.foeTimerSeconds = null;
        } else if (type === '-message' && / lost due to inactivity\.$/.test(value)) {
          // The server never announces 0 seconds; running out of time ends with this line instead.
          if (toID(value.replace(/ lost due to inactivity\.$/, '')) !== toID(this.expectedUser))
            this.state.foeTimerSeconds = 0;
        } else if (type === '-terastallize') {
          // Each side Terastallizes once per battle. The battle log is the only lasting record: the server
          // deletes a Pokémon's `terastallized` flag from the request when it faints (sim/battle.ts, faintMessages).
          const side = value.slice(0, 2);
          if (!this.state.teraSides.includes(side)) this.state.teraSides = [...this.state.teraSides, side];
        } else if (type === 'win' || type === 'tie') {
          this.state.ended = true;
          this.state.pending = false;
          this.state.request = null;
          this.state.recovering = false;
          this.state.notice = type === 'win' ? `${value} won the battle.` : 'The battle ended in a tie.';
          // Wins and losses are counted once per battle room; a tie counts as neither. Only rated battles count:
          // a battle from a challenge is not a ladder game, so it stays out of the ladder stats.
          // Each format keeps its own wins and losses (record.mjs).
          // A game of a series is not counted: the series is, once, when its own room names the winner.
          if (type === 'win' && this.rated && !isSeriesGameRoom(room))
            recordResult(this.storage, room, toID(value) === toID(this.expectedUser), Date.now(), roomFormat(room));
          this.storage.removeItem('ps-mve-room');
          // What the list of saved replays says about this battle (replays.mjs), read now: the next battle of a
          // series can start before the replay's link arrives, and it resets the players.
          const foe = this.players.find(id => id !== toID(this.expectedUser));
          this.endedBattle = {
            own: this.playerNames.get(toID(this.expectedUser)) || this.expectedUser,
            foe: this.playerNames.get(foe) || '',
            game: this.state.series?.games?.find(game => game.room === room)?.number || 0,
            pokemon: this.ownPokemon,
            format: isRandomRoom(room) ? RANDOM.label : shortFormatName(this.formatNames[roomFormat(room)] || ''),
            // The name of the team sent for this VGC battle (v1.103.0); a random battle has none.
            team: isRandomRoom(room) ? '' : this.storage.getItem(SENT_TEAM_KEY) || this.vgcTeam()?.title || '',
            result: type === 'tie' ? 'tied' : toID(value) === toID(this.expectedUser) ? 'won' : 'lost',
            time: Date.now(),
          };
          // The room's messages so far, for playing this battle again in the app (v1.104.0). They are read now for
          // the same reason: the next game of a series starts a new list. `natures` are the natures of the team
          // that was sent, which no message of the server tells.
          this.endedLog = {
            room,
            user: this.expectedUser,
            messages: room === this.logRoom ? this.roomLog : [],
            natures: isRandomRoom(room) ? [] : sentNatures(this.storage),
          };
          // Save the replay right away; the replay row's Open replay button enables once the upload finishes.
          this.state.replayUrl = '';
          this.roomCommand('/savereplay');
        } else if (type === 'raw' && isBattleRoom(room) && ratingChange(value)) {
          // The own rating line after a rated battle feeds that format's peak Elo.
          const change = ratingChange(value);
          if (toID(change.name) === toID(this.expectedUser)) {
            recordElo(this.storage, change.before, roomFormat(room));
            recordElo(this.storage, change.after, roomFormat(room));
          }
        } else if (type === 'noinit' || type === 'deinit') {
          this.state.notice = 'This battle is no longer available on the server.';
          this.state.room = '';
          this.state.request = null;
          this.state.recovering = false;
          this.storage.removeItem('ps-mve-room');
        } else if (type === 'inactive' || type === 'inactiveoff') {
          this.cancel(this.timerReply);
          this.state.timer = type === 'inactiveoff' ? 'Timer off' : value;
          this.state.timerOn = type === 'inactive';
          this.state.timerPending = false;
          if (type === 'inactiveoff') {
            this.state.timerSeconds = null;
            this.state.timerTotal = null;
            this.state.foeTimerSeconds = null;
          } else {
            const ownTime = value.match(/^(?:Time left: |You have )(\d+)/);
            // "Time left: 55 sec this turn | 420 sec total", with " | 90 sec grace" after it while grace is left.
            // Only you are sent this line. A line of another shape leaves the total unknown and the turn's clock as
            // it is.
            const ownTotal = value.match(/^Time left: (\d+) sec this turn \| (\d+) sec total(?: \| (\d+) sec grace)?/);
            if (ownTotal)
              this.state.timerTotal = {
                turn: Number(ownTotal[1]),
                total: Number(ownTotal[2]),
                grace: Number(ownTotal[3] || 0),
              };
            const playerTime = value.match(/^(.+?) has (\d+) seconds left(?: this turn)?\./);
            const ownPlayer = playerTime && toID(playerTime[1]) === toID(this.expectedUser);
            if (ownTime || ownPlayer) {
              this.state.timerSeconds = Number(ownTime?.[1] ?? playerTime[2]);
              this.state.timerAt = Date.now();
            }
            // The server only reports the opponent's clock in its warnings; that value is shown until the next one or the next turn.
            if (playerTime && !ownPlayer) this.state.foeTimerSeconds = Number(playerTime[2]);
          }
        }
        battleLines.push(line);
      }
    }
    if (battleLines.length) {
      if (room === this.logRoom) this.roomLog.push(battleLines);
      this.onBattle({room, lines: battleLines, snapshot, request: this.state.request});
    }
    // Publish after the entire packet, including a restored sentchoice.
    this.emit();
  }
  // Challenges travel as private messages (server/ladders-challenges.ts): "/challenge FORMAT|…" from the challenger
  // to the challenged user says a challenge is waiting, and a bare "/challenge" between two users says there is none
  // any more (accepted, rejected or cancelled). Both users get every one of these lines.
  receivePrivateMessage(value) {
    const [from, to, ...rest] = value.split('|');
    const message = rest.join('|'),
      sender = userName(from),
      receiver = userName(to),
      own = toID(this.expectedUser);
    if (toID(sender) !== own && toID(receiver) !== own) return;
    const other = toID(sender) === own ? receiver : sender;
    const without = () => this.state.challengers.filter(name => toID(name) !== toID(other));
    if (/^\/challenge(?: |$)/.test(message)) {
      const format = message.slice('/challenge'.length).trim().split('|')[0];
      if (!format) {
        if (toID(this.state.challengeTo) === toID(other)) {
          Object.assign(this.state, {challengeTo: '', challengeSent: false});
          this.awaitingChallengeReply = false;
        }
        this.state.challengers = without();
      } else if (toID(sender) === own) {
        // The server confirms the challenge this account sent; the name is saved as the server spells it.
        this.awaitingChallengeReply = false;
        Object.assign(this.state, {challengeTo: receiver, challengeSent: true, challengeNotice: ''});
        useRecentUser(this.storage, receiver);
      } else {
        // A Gen 9 Random Battle challenge, or one in the VGC format the server offers now, best-of-three included,
        // while a VGC team is chosen to answer it with, waits for his answer.
        const played = [this.state.vgc?.id, this.state.vgcBo3?.id].includes(toID(format));
        // A Random Battle challenge may carry rules that set its clock (v1.96.0; isRandomChallenge in formats.mjs):
        // it is a Random Battle like any other, and the challenger's clock holds for both players.
        const random = isRandomChallenge(format);
        if (random || (played && this.vgcTeam())) {
          this.state.challengers = [...without(), sender];
          this.state.challengeFormats = {
            ...this.state.challengeFormats,
            [toID(sender)]: random ? FORMAT : toID(format),
          };
        } else {
          // v1.86.0 (Martin, 2026-12-27): a challenge the app cannot accept is declined at once, so the challenger does
          // not wait, and he is told with a warning (onDeclined). That is a challenge in a format the app does not play
          // ('format'), and one in a VGC format it plays that arrives while no team is picked ('team'). Before, the
          // app showed nothing and sent no answer.
          this.state.challengers = without();
          this.send(`/reject ${sender}`);
          this.onDeclined({
            user: sender,
            format: toID(format),
            formatName: this.formatNames[toID(format)] || format,
            reason: played ? 'team' : 'format',
          });
        }
      }
    } else if (toID(other) === toID(this.state.challengeTo)) {
      // "/nonotify NAME rejected the challenge." and "/text Challenge cancelled because REASON." arrive just before
      // the bare "/challenge" that ends the challenge this account sent.
      const text = message.match(/^\/(?:nonotify|text|log|error) (.+)$/)?.[1] || '';
      if (
        (toID(sender) !== own && / rejected the challenge\.$/.test(text)) ||
        /^Challenge cancelled because /.test(text)
      )
        this.state.challengeNotice = text;
    }
  }
  // Between two games of a series no battle is running, and the series still is.
  canStartBattle() {
    return (
      this.state.authenticated && !this.state.searching && !(this.state.room && !this.state.ended) && !this.seriesLive()
    );
  }
  // "Ready for game N": the answer to the server's question between two games of a series.
  confirmReady() {
    const series = this.state.series;
    if (!this.state.authenticated || !this.seriesLive() || series.ready !== false) return;
    this.send('/confirmready', series.room);
    series.ready = true;
    this.emit();
  }
  // Gives the whole series up. "/forfeit" in a game's own room gives up that game only (roomCommand).
  forfeitSeries() {
    if (!this.state.authenticated || !this.seriesLive()) return;
    this.send('/forfeit', this.state.series.room);
  }
  // The VGC team chosen in the Start menu, as {id, title}; null when none is chosen. views/vgc-teams.js saves it.
  vgcTeam() {
    try {
      const team = JSON.parse(this.storage.getItem('ps-mve-vgc-team'));
      return Number.isInteger(team?.id) ? team : null;
    } catch {
      return null;
    }
  }
  // With `vgc` false this is a Gen 9 Random Battle challenge, sent at once with its clock's rules. A VGC challenge reads the chosen team
  // from the account first and is sent when the team's page arrives (receiveTeamPage). `vgc` is true for the VGC
  // format the server offers now, or 'bo3' for its best-of-three.
  challenge(name, vgc = false) {
    const user = cleanUserName(name);
    if (!toID(user)) throw new Error('Type a user name first.');
    if (!this.canStartBattle() || this.state.challengeTo)
      throw new Error('Finish the current battle, search or challenge before challenging a user.');
    if (vgc) {
      const format = vgc === 'bo3' ? this.state.vgcBo3 : this.state.vgc;
      if (!format) throw new Error('The server has not listed a VGC format.');
      if (!this.vgcTeam()) throw new Error('Pick a team first.');
      this.pendingSearch = {kind: 'challenge', format: format.id, team: this.vgcTeam().id, user};
      this.send(`/join view-team-${this.pendingSearch.team}`);
    } else {
      this.send('/utm null');
      // The challenge carries the clock of the Options view, 150 seconds unless he typed another number (v1.96.0;
      // randomChallengeFormat in formats.mjs). Showdown's own clock for a challenge is 300 seconds.
      this.send(`/challenge ${user}, ${randomChallengeFormat(readOptions(this.storage).challengeTimer)}`);
    }
    this.awaitingChallengeReply = true;
    Object.assign(this.state, {challengeTo: user, challengeSent: false, challengeNotice: '', teamProblems: null});
    this.emit();
  }
  cancelChallenge() {
    if (!this.state.challengeTo) return;
    // A VGC challenge that still waits for its team has not reached the server yet.
    if (this.pendingSearch?.kind === 'challenge') this.pendingSearch = null;
    else this.send(`/cancelchallenge ${this.state.challengeTo}`);
    this.awaitingChallengeReply = false;
    Object.assign(this.state, {challengeTo: '', challengeSent: false});
    this.emit();
  }
  acceptChallenge(name) {
    const challenger = this.state.challengers.find(other => toID(other) === toID(name));
    if (!challenger || !this.state.authenticated) throw new Error('That challenge cannot be accepted right now.');
    // Accepting during a battle gives that battle up. The forfeit is sent when the new battle's room opens, not here:
    // if the challenger cancelled a moment ago, the server refuses the accept and the running battle goes on.
    // During a series it is the series that is given up, also between two of its games.
    this.forfeitOnStart = this.seriesLive()
      ? this.state.series.room
      : this.state.room && !this.state.ended
        ? this.state.room
        : '';
    // One battle at a time: a running search and a challenge this account sent are both cancelled first.
    if (this.state.searching) {
      this.send('/cancelsearch');
      this.state.searching = false;
    }
    if (this.state.challengeTo) {
      this.send(`/cancelchallenge ${this.state.challengeTo}`);
      Object.assign(this.state, {challengeTo: '', challengeSent: false});
    }
    // A VGC challenge is answered with the chosen team, read from the account first (receiveTeamPage).
    const format = this.state.challengeFormats[toID(challenger)] || FORMAT;
    if (format !== FORMAT) {
      if (!this.vgcTeam()) throw new Error('Pick a team first.');
      this.pendingSearch = {kind: 'accept', format, team: this.vgcTeam().id, user: challenger};
      this.send(`/join view-team-${this.pendingSearch.team}`);
    } else {
      this.send('/utm null');
      this.send(`/accept ${challenger}`);
    }
    this.awaitingChallengeReply = true;
    useRecentUser(this.storage, challenger);
    this.state.challengers = this.state.challengers.filter(other => other !== challenger);
    this.state.challengeNotice = '';
    this.emit();
  }
  rejectChallenge(name) {
    const challenger = this.state.challengers.find(other => toID(other) === toID(name));
    if (!challenger || !this.state.authenticated) return;
    this.send(`/reject ${challenger}`);
    this.state.challengers = this.state.challengers.filter(other => other !== challenger);
    this.emit();
  }
  clearChallengeNotice() {
    if (this.state.challengeNotice) {
      this.state.challengeNotice = '';
      this.emit();
    }
  }
  // With no arguments this searches for a Gen 9 Random Battle, which needs no team. A VGC search names its format
  // and sends the packed team first; the server checks that team and refuses the search if it is not legal.
  search(format = FORMAT, team = '') {
    if (!this.canStartBattle() || this.state.challengeTo)
      throw new Error('Finish the current battle or sign in before searching.');
    if (this.state.ended) {
      this.send('/leave', this.state.room);
      this.state.room = '';
    }
    this.state.replayUrl = '';
    this.state.ended = false;
    this.state.request = null;
    this.state.pending = false;
    // A finished series is put away when the next battle is looked for.
    this.state.series = null;
    Object.assign(this.state, {
      timer: '',
      timerOn: false,
      timerPending: false,
      timerSeconds: null,
      timerTotal: null,
      timerRunning: false,
      foeTimerSeconds: null,
      teraSides: [],
      teamProblems: null,
    });
    this.awaitingTeamCheck = !!team;
    this.send(this.botsCommand());
    this.send(`/utm ${team || 'null'}`);
    this.send(`/search ${format}`);
    this.state.searching = true;
    this.state.notice = '';
    this.emit();
  }
  // Puts the finished battle away without looking for a new one, as a search does for it: its room is left, and the
  // battle view is free. The app does this before it plays a saved battle again (v1.104.0, saved-battle.js), so
  // nothing of the finished battle is left behind the saved one. The finished battle's replay is still kept when its
  // link arrives. It does not publish the state; the caller does.
  leaveEndedBattle() {
    if (!this.state.room || !this.state.ended) return;
    try {
      this.send('/leave', this.state.room);
    } catch {}
    Object.assign(this.state, {
      room: '',
      ended: false,
      request: null,
      pending: false,
      replayUrl: '',
      timer: '',
      timerOn: false,
      timerPending: false,
      timerSeconds: null,
      timerTotal: null,
      timerRunning: false,
      foeTimerSeconds: null,
      teraSides: [],
    });
  }
  cancelSearch() {
    if (this.pendingSearch?.kind === 'search') this.pendingSearch = null;
    this.send('/cancelsearch');
    this.state.searching = false;
    this.emit();
  }
  // The account's uploaded teams (server/chat-plugins/teams.ts). The server answers with a page that is read as text.
  loadTeams() {
    if (!this.state.authenticated) throw new Error('Sign in before reading your teams.');
    this.state.teamsStatus = 'loading';
    // 200 is the most the server lists (MAX_TEAMS_VIEW in server/chat-plugins/teams.ts).
    this.send(`/join view-teams-all-${toID(this.expectedUser)}-200`);
    this.emit();
  }
  // Reads one team to look at it. Nothing is sent to a battle; the text arrives in receiveTeamPage.
  viewTeam(teamId) {
    if (!this.state.authenticated) throw new Error('Sign in before reading your teams.');
    if (!Number.isInteger(teamId)) throw new Error('Choose a team first.');
    this.state.teamView = {id: teamId, status: 'loading', title: '', text: ''};
    this.send(`/join view-team-${teamId}`);
    this.emit();
  }
  // A VGC search reads the chosen team from the account first, so the battle uses the team as it is saved right now.
  // The search itself starts when the team's page arrives (receiveTeamPage). With `bestOfThree` the search is for the
  // regulation's best-of-three format.
  searchVgc(teamId, bestOfThree = false) {
    const format = bestOfThree ? this.state.vgcBo3 : this.state.vgc;
    if (!format) throw new Error('The server has not listed a VGC format.');
    if (!Number.isInteger(teamId)) throw new Error('Choose a team first.');
    if (!this.canStartBattle() || this.state.challengeTo)
      throw new Error('Finish the current battle or sign in before searching.');
    this.pendingSearch = {kind: 'search', format: format.id, team: teamId};
    Object.assign(this.state, {searching: true, teamProblems: null, notice: ''});
    this.send(`/join view-team-${teamId}`);
    this.emit();
  }
  receiveTeamPage(room, lines) {
    // "|noinit|" is the server refusing the page (the name is not signed in yet, for example).
    const refused = lines.find(line => line.startsWith('|noinit|'));
    const html =
      lines.find(line => line.startsWith('|pagehtml|'))?.slice('|pagehtml|'.length) ??
      (refused ? '<p>The server did not open that page. Sign in again, then retry.</p>' : undefined);
    if (html === undefined) return;
    if (room.startsWith('view-teams-all')) {
      const teams = parseTeamList(html);
      // A page with no teams and no heading for them is the server saying why (the teams database is off, say).
      const listed = teams.length || /'s last \d+ teams?</.test(html);
      Object.assign(this.state, {
        teams: listed ? teams : this.state.teams,
        teamsStatus: listed ? 'ready' : parseTeamPage(html).error || 'Your teams could not be read.',
      });
      return;
    }
    const id = Number(room.match(/^view-team-(\d+)/)?.[1]);
    // The same page answers a team being looked at and a team a battle waits for.
    if (this.state.teamView?.id === id && this.state.teamView.status === 'loading') {
      const page = parseTeamPage(html);
      this.state.teamView = {
        id,
        status: page.text ? 'ready' : page.error || 'This team could not be read from your account.',
        title: page.title,
        text: page.text,
      };
    }
    const search = this.pendingSearch;
    if (!search || search.team !== id) return;
    this.pendingSearch = null;
    const page = parseTeamPage(html);
    let packed;
    try {
      packed = page.text ? this.packTeam(page.text) : '';
    } catch {
      packed = '';
    }
    if (!packed) {
      Object.assign(this.state, {
        searching: false,
        teamProblems: [page.error || 'This team could not be read from your account.'],
      });
      if (search.kind !== 'search') {
        this.awaitingChallengeReply = false;
        this.forfeitOnStart = '';
        Object.assign(this.state, {challengeTo: '', challengeSent: false});
      }
      return;
    }
    // The team is about to be sent for a VGC battle. Its natures are kept for the side panels (teams.mjs), and its
    // name for the battle's row in the list of saved replays (v1.103.0).
    rememberNatures(this.storage, page.text);
    // The name the team list shows for it, when the picked team is still this one.
    const picked = this.vgcTeam();
    this.storage.setItem(SENT_TEAM_KEY, (picked?.id === id && picked.title) || page.title || '');
    if (search.kind === 'challenge') {
      this.send(`/utm ${packed}`);
      this.send(`/challenge ${search.user}, ${search.format}`);
      return;
    }
    if (search.kind === 'accept') {
      this.send(`/utm ${packed}`);
      this.send(`/accept ${search.user}`);
      return;
    }
    this.state.searching = false;
    try {
      this.search(search.format, packed);
    } catch (error) {
      this.state.teamProblems = [error.message];
    }
  }
  clearTeamProblems() {
    if (this.state.teamProblems) {
      this.state.teamProblems = null;
      this.emit();
    }
  }
  toggleTimer() {
    if (
      !this.state.authenticated ||
      !this.state.room ||
      this.state.ended ||
      this.state.recovering ||
      this.state.timerPending
    )
      return;
    this.roomCommand(`/timer ${this.state.timerOn ? 'off' : 'on'}`);
    this.state.timerPending = true;
    const {epoch} = this,
      room = this.state.room;
    this.cancel(this.timerReply);
    // Showdown can silently ignore off when only the opponent requested the
    // timer. Unlock the control without claiming the server turned it off.
    this.timerReply = this.schedule(() => {
      if (this.epoch !== epoch || this.state.room !== room || !this.state.timerPending) return;
      this.state.timerPending = false;
      this.emit();
    }, 5000);
    this.emit();
  }
  choose(kind, index, tera) {
    if (
      !this.state.authenticated ||
      !this.state.room ||
      this.state.pending ||
      this.state.recovering ||
      this.state.ended
    )
      throw new Error('Wait for the current battle request.');
    this.send(choiceCommand(this.state.request, kind, index, tera), this.state.room);
    this.state.pending = true;
    this.state.chosen = {kind, index};
    this.state.notice = 'Choice sent. Waiting for the server.';
    this.emit();
  }
  // Doubles and team preview answer with one whole line ("move 2 2, move 1 1", "team 3152"); doubles.mjs builds it.
  chooseLine(line) {
    if (
      !this.state.authenticated ||
      !this.state.room ||
      this.state.pending ||
      this.state.recovering ||
      this.state.ended
    )
      throw new Error('Wait for the current battle request.');
    if (!Number.isSafeInteger(this.state.request?.rqid)) throw new Error('Waiting for a fresh server request.');
    if (!line || /[|\n\r]/.test(line)) throw new Error('That choice cannot be sent.');
    this.send(`/choose ${line}|${this.state.request.rqid}`, this.state.room);
    Object.assign(this.state, {
      pending: true,
      chosen: null,
      sent: line,
      notice: 'Choice sent. Waiting for the server.',
    });
    this.emit();
  }
  undo() {
    if (!this.state.authenticated || !this.state.pending || !this.state.request || this.state.request.noCancel) return;
    this.send(`/undo |${this.state.request.rqid}`, this.state.room);
    // Successful undo has no acknowledgement packet. As in the official client,
    // unlock locally; rqid keeps a subsequent choice from affecting a later turn.
    this.state.pending = false;
    this.state.notice = 'Undo requested. Choose again; the server decides whether it was in time.';
    this.emit();
  }
  // The link of the replay of the battle that just ended goes into the list of saved replays, once (v1.92.0).
  keepReplay() {
    if (!this.endedBattle || !this.state.replayUrl) return;
    rememberReplay(this.storage, {url: this.state.replayUrl, ...this.endedBattle});
    // The battle's messages go to the app with the link they are kept under (v1.104.0).
    if (this.endedLog?.messages.length) this.onReplay({url: this.state.replayUrl, ...this.endedLog});
    this.endedBattle = null;
    this.endedLog = null;
  }
  // The server answers /savereplay with the log; the client uploads it, as the official client does.
  async uploadReplay(json) {
    try {
      const data = JSON.parse(json);
      const body = new URLSearchParams({log: data.log, id: data.id, password: data.password || ''});
      const response = await fetch('https://play.pokemonshowdown.com/api/uploadreplay', {method: 'POST', body});
      const text = await response.text();
      if (!response.ok || /^error|^\]?\{"actionerror/i.test(text))
        throw new Error(text.slice(0, 120) || `HTTP ${response.status}`);
      this.state.replayUrl = `https://replay.pokemonshowdown.com/${data.id}${data.password ? `-${data.password}pw` : ''}`;
      this.keepReplay();
      this.emit();
    } catch {}
  }
  // Chat can be sent while this account is in a battle's room, also after the battle has ended.
  canChat() {
    return !!(this.state.authenticated && this.state.room && !this.state.recovering);
  }
  // Sends one chat message to the battle's room. Returns false for an empty message, which sends nothing.
  // A message that starts with "/" or "!" is a command to the server ("/forfeit" gives the battle up, "!dt" posts a
  // data box), so it is never sent as chat. The server posts the message back as a |c| line, which is what puts it in
  // the chat; its reason for not posting one lands in state.chatNotice.
  chat(text) {
    const message = String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!message) return false;
    if (!this.canChat()) throw new Error('Chat needs a battle.');
    if (/^[/!]/.test(message)) throw new Error('A message cannot start with "/" or "!".');
    if (message.length > CHAT_MESSAGE_LIMIT)
      throw new Error(`A message can have ${CHAT_MESSAGE_LIMIT} characters at most.`);
    this.send(message, this.state.room);
    this.awaitingChatReply = true;
    this.state.chatNotice = '';
    this.emit();
    return true;
  }
  roomCommand(command) {
    // Saving the replay is the one command that belongs after the battle ends.
    if (
      !this.state.authenticated ||
      !this.state.room ||
      this.state.recovering ||
      (this.state.ended && command !== '/savereplay')
    )
      return;
    if (!['/timer on', '/timer off', '/forfeit', '/savereplay'].includes(command))
      throw new Error('Unsupported command.');
    this.send(command, this.state.room);
  }
}
