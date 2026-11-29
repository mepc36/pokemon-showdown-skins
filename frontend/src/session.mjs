import {parsePacket, splitLine, toID, isBattleRoom, choiceCommand, userName} from './protocol.mjs';
import {recordResult, recordElo, ratingChange} from './record.mjs';
import {useRecentUser, cleanUserName} from './recent-users.mjs';

const FORMAT = 'gen9randombattle';
// The newest chat messages of a battle that are kept; older ones drop off.
const CHAT_LIMIT = 200;

export class ShowdownSession {
  constructor({url, username, auth, storage, Socket = WebSocket, schedule = (fn, ms) => setTimeout(fn, ms), cancel = id => clearTimeout(id), onState = () => {}, onBattle = () => {}}) {
    Object.assign(this, {url, expectedUser: username, auth, storage, Socket, schedule, cancel, onState, onBattle});
    this.epoch = 0;
    this.attempt = 0;
    this.stopped = true;
    this.games = []; // battle rooms the server says we are in, from updatesearch
    this.state = {status: 'Offline', authenticated: false, challenge: '', room: '', request: null,
      pending: false, chosen: null, recovering: false, searching: false, ended: false, notice: '', timer: '',
      timerOn: false, timerPending: false, timerSeconds: null, timerAt: 0, timerRunning: false,
      foeTimerSeconds: null, teraSides: [],
      // challengeTo: the user this account is challenging; challengeSent turns true once the server confirms it.
      // challengers: users whose Gen 9 Random Battle challenge is waiting for an answer, oldest first.
      // challengeNotice: the server's last answer about a challenge (user not found, challenge rejected).
      // chat: what the two players wrote in this battle's room, as {turn, name, text, own}.
      challengeTo: '', challengeSent: false, challengers: [], challengeNotice: '', chat: []};
    this.players = []; // ids of the two players of the current battle, from its |player| lines
    this.rated = false; // whether the current battle is a rated (ladder) battle, from its |rated| line
    const room = storage.getItem('ps-mve-room');
    if (isBattleRoom(room)) this.state.room = room;
  }
  timerRemaining(now = Date.now()) {
    if (this.state.timerSeconds == null) return null;
    return Math.max(0, this.state.timerSeconds - (this.state.timerRunning ? Math.floor((now - this.state.timerAt) / 1000) : 0));
  }
  emit() {
    const running = this.state.timerOn && this.state.timerSeconds != null && this.state.authenticated &&
      !this.stopped && !this.state.recovering && !this.state.pending && !this.state.request?.wait && !this.state.ended;
    if (running !== this.state.timerRunning) {
      this.state.timerSeconds = this.timerRemaining();
      this.state.timerAt = Date.now(); this.state.timerRunning = running;
    }
    this.onState({...this.state});
  }
  connect() {
    this.stopped = false;
    this.cancel(this.retry);
    this.cancel(this.heartbeat);
    const epoch = ++this.epoch;
    this.socket?.close();
    Object.assign(this.state, {status: 'Connecting…', authenticated: false, challenge: '', request: null,
      pending: false, searching: false, recovering: !!this.state.room, notice: '',
      challengeTo: '', challengeSent: false, challengers: []});
    this.awaitingChallengeReply = false; this.forfeitOnStart = '';
    this.emit();
    const socket = this.socket = new this.Socket(this.url);
    socket.onopen = () => {
      if (epoch !== this.epoch) return;
      this.lastMessage = Date.now();
      this.state.status = 'Connected · waiting for challenge';
      this.emit();
      const pulse = () => {
        if (epoch !== this.epoch || this.stopped) return;
        if (Date.now() - this.lastMessage > 60000) { this.connect(); return; }
        this.send(`/cmd userdetails ${toID(this.expectedUser)}`);
        this.heartbeat = this.schedule(pulse, 25000);
      };
      this.heartbeat = this.schedule(pulse, 25000);
    };
    socket.onmessage = event => { if (epoch === this.epoch) { this.lastMessage = Date.now(); this.receive(event.data); } };
    socket.onerror = () => { if (epoch === this.epoch) this.state.notice = 'Connection failed. Check your network.'; };
    socket.onclose = () => {
      if (epoch !== this.epoch || this.stopped) return;
      this.cancel(this.heartbeat);
      Object.assign(this.state, {status: 'Disconnected · reconnecting…', authenticated: false,
        challenge: '', request: null, pending: false, searching: false, recovering: !!this.state.room,
        challengeTo: '', challengeSent: false, challengers: []});
      this.emit();
      this.retry = this.schedule(() => this.connect(), Math.min(1000 * 2 ** this.attempt++, 15000));
    };
  }
  stop() {
    this.stopped = true;
    ++this.epoch;
    this.cancel(this.retry); this.cancel(this.heartbeat);
    this.socket?.close();
    Object.assign(this.state, {status: 'Offline', authenticated: false, challenge: '', request: null, searching: false, pending: false,
      challengeTo: '', challengeSent: false, challengers: []});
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
    this.state.status = 'Signing in…'; this.emit();
    try {
      const result = await this.auth.assertion(challenge, interactive);
      if (epoch !== this.epoch || this.state.challenge !== challenge || this.stopped) return;
      if (toID(result.user) !== toID(this.expectedUser)) throw new Error(`Choose the ${this.expectedUser} account on Showdown.`);
      if (!result.assertion || /[\r\n|]/.test(result.assertion)) throw new Error('Showdown did not return a valid login assertion.');
      this.send(`/trn ${this.expectedUser},0,${result.assertion}`);
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.state.status = 'Sign in required'; this.state.notice = error.message; this.emit();
    }
  }
  receive(packet) {
    const {room, lines} = parsePacket(packet);
    const battleLines = [];
    const snapshot = lines.includes('|init|battle');
    if (snapshot && isBattleRoom(room)) {
      // A snapshot for another room is ignored only while the remembered room is still a live game on the server.
      // The one exception is the battle of a challenge accepted during that battle (see acceptChallenge).
      const forfeiting = !!this.forfeitOnStart && this.forfeitOnStart === this.state.room && this.state.room !== room && !this.state.ended;
      if (!forfeiting && this.state.room && this.state.room !== room && !this.state.ended && this.games.includes(this.state.room)) return;
      if (forfeiting) {
        // The accepted challenge's battle has really started, so the battle that was running is given up now and not
        // a moment sooner. A forfeit is a loss; it is counted here because this room's result line is never read.
        this.send('/forfeit', this.state.room);
        if (this.rated) recordResult(this.storage, this.state.room, false);
        this.send('/leave', this.state.room);
      // A battle that starts from a challenge arrives while the last finished battle's room is still open; leave that room.
      } else if (this.state.room && this.state.room !== room && this.state.ended) this.send('/leave', this.state.room);
      this.forfeitOnStart = '';
      Object.assign(this.state, {room, ended: false, request: null, pending: false, recovering: true, searching: false, timer: '',
        timerOn: false, timerPending: false, timerSeconds: null, timerRunning: false, foeTimerSeconds: null, teraSides: [],
        challengeNotice: '', chat: []});
      this.storage.setItem('ps-mve-room', room); this.turn = 0;
      // The snapshot repeats the room's whole log, so the players, the rated line and the chat are read again from it.
      this.players = []; this.rated = false; this.awaitingChallengeReply = false;
    }
    for (const line of lines) {
      const [type, value] = splitLine(line);
      if (!room) {
        if (type === 'challstr') {
          this.state.challenge = value; this.state.status = 'Sign in required';
          if (this.auth.hasToken()) void this.login();
        } else if (type === 'updateuser') {
          const [name, named] = value.split('|');
          const authenticated = named === '1' && toID(name) === toID(this.expectedUser);
          if (authenticated && !this.state.authenticated) {
            this.state.authenticated = true; this.state.status = `Signed in as ${name}`; this.state.notice = '';
            this.attempt = 0;
            this.send('/noreply /blockbots');
            if (this.state.room && !this.state.ended) this.send(`/join ${this.state.room}`);
          }
          if (!authenticated) this.state.authenticated = false;
        } else if (type === 'popup' && /replay\.pokemonshowdown\.com\//.test(value)) {
          // The server uploads the replay itself and answers /savereplay with a popup holding the link.
          this.state.replayUrl = value.match(/https:\/\/replay\.pokemonshowdown\.com\/[\w-]+/)[0];
        } else if (type === 'popup' && this.awaitingChallengeReply) {
          // The server refuses a challenge or an accept with a popup: the user was not found, is not accepting
          // challenges, cancelled first, and so on. Its text is shown as it is.
          // A refused accept starts no battle, so the battle that is running is kept.
          this.awaitingChallengeReply = false; this.forfeitOnStart = '';
          Object.assign(this.state, {challengeTo: '', challengeSent: false, challengeNotice: value.replace(/\|+/g, ' ').trim()});
        } else if (type === 'pm') {
          this.receivePrivateMessage(value);
        } else if (type === 'nametaken' || type === 'error' || type === 'popup') {
          this.state.notice = value.replace(/\|/g, ' ');
          if (type === 'nametaken') this.state.status = 'Sign in required';
        } else if (type === 'queryresponse' && value.startsWith('savereplay|')) {
          void this.uploadReplay(value.slice('savereplay|'.length));
        } else if (type === 'updatesearch') {
          try {
            const data = JSON.parse(value);
            this.state.searching = !!data.searching?.length;
            this.games = Object.keys(data.games || {}).filter(isBattleRoom);
            // The server's game list is the truth. If the remembered room is not a live game but another battle is,
            // switch to that battle instead of waiting on the stale room forever.
            const live = !this.state.ended && this.games.includes(this.state.room) ? this.state.room : this.games.find(room => room !== this.state.room);
            if (live && live !== this.state.room && this.state.authenticated) {
              Object.assign(this.state, {room: live, ended: false, request: null, pending: false, recovering: true});
              this.storage.setItem('ps-mve-room', live); this.send(`/join ${live}`);
            } else if (!live && this.state.room && this.state.recovering && this.state.authenticated) {
              // The remembered battle is not a game on the server any more: nothing to restore.
              Object.assign(this.state, {room: '', request: null, recovering: false});
              this.storage.removeItem('ps-mve-room');
            }
          } catch { this.state.notice = 'Could not read matchmaking status.'; }
        }
      }
      if (room && room === this.state.room) {
        if (type === 'request') {
          try {
            this.state.request = value ? JSON.parse(value) : null;
            this.state.pending = false; this.state.recovering = false;
          } catch { this.state.request = null; this.state.notice = 'Unreadable battle request. Reconnect to recover.'; }
        } else if (type === 'sentchoice') {
          this.state.pending = !!value;
          // After a reconnect the server repeats the choice it holds: "switch 4", and a move as it was sent
          // ("move 2 terastallize") or by its id ("move thunderbolt"); see getChoice() in sim/side.ts.
          const sent = String(value || '').match(/^(move|switch) (\S+)/);
          this.state.chosen = sent ? {kind: sent[1], ...(/^\d+$/.test(sent[2]) ? {index: Number(sent[2])} : {id: sent[2]})} : null;
        } else if (type === 'error') {
          this.state.notice = value;
          this.cancel(this.timerReply);
          this.state.timerPending = false;
          if (/\[(Invalid|Unavailable) choice\]/i.test(value)) this.state.pending = false;
        } else if (type === 'player') {
          // |player|p1|Name|avatar|rating; a player who leaves is sent again with an empty name, which changes nothing.
          const [, name] = value.split('|');
          if (toID(name) && !this.players.includes(toID(name))) this.players.push(toID(name));
        } else if (type === 'rated') {
          this.rated = true;
        } else if (type === 'c' || type === 'c:') {
          // |c|USER|MESSAGE and |c:|TIMESTAMP|USER|MESSAGE. Only what the two players wrote is kept, as plain text;
          // commands (a leading "/") are not chat. A message that starts with "//" is text that starts with "/".
          const parts = value.split('|');
          if (type === 'c:') parts.shift();
          const name = userName(parts[0]), text = parts.slice(1).join('|');
          if (this.players.includes(toID(name)) && text && (!text.startsWith('/') || text.startsWith('//'))) {
            const message = {turn: this.turn, name, text: text.startsWith('//') ? text.slice(1) : text, own: toID(name) === toID(this.expectedUser)};
            this.state.chat = [...this.state.chat, message].slice(-CHAT_LIMIT);
          }
        } else if (type === 'turn') {
          this.turn = Number(value) || 0;
          // Their clock gains time each turn and the server does not say how much is left, so last turn's value is dropped.
          // A clock at or under 30 seconds is announced again right after this line.
          this.state.foeTimerSeconds = null;
        } else if (type === '-message' && / lost due to inactivity\.$/.test(value)) {
          // The server never announces 0 seconds; running out of time ends with this line instead.
          if (toID(value.replace(/ lost due to inactivity\.$/, '')) !== toID(this.expectedUser)) this.state.foeTimerSeconds = 0;
        } else if (type === '-terastallize') {
          // Each side Terastallizes once per battle. The battle log is the only lasting record: the server
          // deletes a Pokémon's `terastallized` flag from the request when it faints (sim/battle.ts, faintMessages).
          const side = value.slice(0, 2);
          if (!this.state.teraSides.includes(side)) this.state.teraSides = [...this.state.teraSides, side];
        } else if (type === 'win' || type === 'tie') {
          this.state.ended = true; this.state.pending = false; this.state.request = null;
          this.state.recovering = false; this.state.notice = type === 'win' ? `${value} won the battle.` : 'The battle ended in a tie.';
          // Wins and losses are counted once per battle room; a tie counts as neither. Only rated battles count:
          // a battle from a challenge is not a ladder game, so it stays out of the ladder stats.
          if (type === 'win' && this.rated) recordResult(this.storage, room, toID(value) === toID(this.expectedUser));
          this.storage.removeItem('ps-mve-room');
          // Save the replay right away; the replay row's Open replay button enables once the upload finishes.
          this.state.replayUrl = ''; this.roomCommand('/savereplay');
        } else if (type === 'raw' && isBattleRoom(room) && ratingChange(value)) {
          // The own rating line after a rated battle feeds the peak Elo.
          const change = ratingChange(value);
          if (toID(change.name) === toID(this.expectedUser)) { recordElo(this.storage, change.before); recordElo(this.storage, change.after); }
        } else if (type === 'noinit' || type === 'deinit') {
          this.state.notice = 'This battle is no longer available on the server.';
          this.state.room = ''; this.state.request = null; this.state.recovering = false;
          this.storage.removeItem('ps-mve-room');
        } else if (type === 'inactive' || type === 'inactiveoff') {
          this.cancel(this.timerReply);
          this.state.timer = type === 'inactiveoff' ? 'Timer off' : value;
          this.state.timerOn = type === 'inactive'; this.state.timerPending = false;
          if (type === 'inactiveoff') {
            this.state.timerSeconds = null; this.state.foeTimerSeconds = null;
          } else {
            const ownTime = value.match(/^(?:Time left: |You have )(\d+)/);
            const playerTime = value.match(/^(.+?) has (\d+) seconds left(?: this turn)?\./);
            const ownPlayer = playerTime && toID(playerTime[1]) === toID(this.expectedUser);
            if (ownTime || ownPlayer) {
              this.state.timerSeconds = Number(ownTime?.[1] ?? playerTime[2]); this.state.timerAt = Date.now();
            }
            // The server only reports the opponent's clock in its warnings; that value is shown until the next one or the next turn.
            if (playerTime && !ownPlayer) this.state.foeTimerSeconds = Number(playerTime[2]);
          }
        }
        battleLines.push(line);
      }
    }
    if (battleLines.length) this.onBattle({room, lines: battleLines, snapshot, request: this.state.request});
    // Publish after the entire packet, including a restored sentchoice.
    this.emit();
  }
  // Challenges travel as private messages (server/ladders-challenges.ts): "/challenge FORMAT|…" from the challenger
  // to the challenged user says a challenge is waiting, and a bare "/challenge" between two users says there is none
  // any more (accepted, rejected or cancelled). Both users get every one of these lines.
  receivePrivateMessage(value) {
    const [from, to, ...rest] = value.split('|');
    const message = rest.join('|'), sender = userName(from), receiver = userName(to), own = toID(this.expectedUser);
    if (toID(sender) !== own && toID(receiver) !== own) return;
    const other = toID(sender) === own ? receiver : sender;
    const without = () => this.state.challengers.filter(name => toID(name) !== toID(other));
    if (/^\/challenge(?: |$)/.test(message)) {
      const format = message.slice('/challenge'.length).trim().split('|')[0];
      if (!format) {
        if (toID(this.state.challengeTo) === toID(other)) { Object.assign(this.state, {challengeTo: '', challengeSent: false}); this.awaitingChallengeReply = false; }
        this.state.challengers = without();
      } else if (toID(sender) === own) {
        // The server confirms the challenge this account sent; the name is saved as the server spells it.
        this.awaitingChallengeReply = false;
        Object.assign(this.state, {challengeTo: receiver, challengeSent: true, challengeNotice: ''});
        useRecentUser(this.storage, receiver);
      } else if (toID(format) === FORMAT) {
        // Challenges in any other format are left unanswered: this app only plays Gen 9 Random Battle.
        this.state.challengers = [...without(), sender];
      }
    } else if (toID(other) === toID(this.state.challengeTo)) {
      // "/nonotify NAME rejected the challenge." and "/text Challenge cancelled because REASON." arrive just before
      // the bare "/challenge" that ends the challenge this account sent.
      const text = message.match(/^\/(?:nonotify|text|log|error) (.+)$/)?.[1] || '';
      if ((toID(sender) !== own && / rejected the challenge\.$/.test(text)) || /^Challenge cancelled because /.test(text)) this.state.challengeNotice = text;
    }
  }
  canStartBattle() { return this.state.authenticated && !this.state.searching && !(this.state.room && !this.state.ended); }
  challenge(name) {
    const user = cleanUserName(name);
    if (!toID(user)) throw new Error('Type a user name first.');
    if (!this.canStartBattle() || this.state.challengeTo) throw new Error('Finish the current battle, search or challenge before challenging a user.');
    this.send('/utm null'); this.send(`/challenge ${user}, ${FORMAT}`);
    this.awaitingChallengeReply = true;
    Object.assign(this.state, {challengeTo: user, challengeSent: false, challengeNotice: ''}); this.emit();
  }
  cancelChallenge() {
    if (!this.state.challengeTo) return;
    this.send(`/cancelchallenge ${this.state.challengeTo}`);
    this.awaitingChallengeReply = false;
    Object.assign(this.state, {challengeTo: '', challengeSent: false}); this.emit();
  }
  acceptChallenge(name) {
    const challenger = this.state.challengers.find(other => toID(other) === toID(name));
    if (!challenger || !this.state.authenticated) throw new Error('That challenge cannot be accepted right now.');
    // Accepting during a battle gives that battle up. The forfeit is sent when the new battle's room opens, not here:
    // if the challenger cancelled a moment ago, the server refuses the accept and the running battle goes on.
    this.forfeitOnStart = this.state.room && !this.state.ended ? this.state.room : '';
    // One battle at a time: a running search and a challenge this account sent are both cancelled first.
    if (this.state.searching) { this.send('/cancelsearch'); this.state.searching = false; }
    if (this.state.challengeTo) { this.send(`/cancelchallenge ${this.state.challengeTo}`); Object.assign(this.state, {challengeTo: '', challengeSent: false}); }
    this.send('/utm null'); this.send(`/accept ${challenger}`);
    this.awaitingChallengeReply = true;
    useRecentUser(this.storage, challenger);
    this.state.challengers = this.state.challengers.filter(other => other !== challenger);
    this.state.challengeNotice = ''; this.emit();
  }
  rejectChallenge(name) {
    const challenger = this.state.challengers.find(other => toID(other) === toID(name));
    if (!challenger || !this.state.authenticated) return;
    this.send(`/reject ${challenger}`);
    this.state.challengers = this.state.challengers.filter(other => other !== challenger); this.emit();
  }
  clearChallengeNotice() { if (this.state.challengeNotice) { this.state.challengeNotice = ''; this.emit(); } }
  search() {
    if (!this.canStartBattle() || this.state.challengeTo) throw new Error('Finish the current battle or sign in before searching.');
    if (this.state.ended) { this.send('/leave', this.state.room); this.state.room = ''; }
    this.state.replayUrl = '';
    this.state.ended = false; this.state.request = null; this.state.pending = false;
    Object.assign(this.state, {timer: '', timerOn: false, timerPending: false, timerSeconds: null, timerRunning: false, foeTimerSeconds: null, teraSides: []});
    this.send('/noreply /blockbots'); this.send('/utm null'); this.send('/search gen9randombattle');
    this.state.searching = true; this.state.notice = ''; this.emit();
  }
  cancelSearch() { this.send('/cancelsearch'); this.state.searching = false; this.emit(); }
  toggleTimer() {
    if (!this.state.authenticated || !this.state.room || this.state.ended || this.state.recovering || this.state.timerPending) return;
    this.roomCommand(`/timer ${this.state.timerOn ? 'off' : 'on'}`);
    this.state.timerPending = true;
    const {epoch} = this, room = this.state.room;
    this.cancel(this.timerReply);
    // Showdown can silently ignore off when only the opponent requested the
    // timer. Unlock the control without claiming the server turned it off.
    this.timerReply = this.schedule(() => {
      if (this.epoch !== epoch || this.state.room !== room || !this.state.timerPending) return;
      this.state.timerPending = false; this.emit();
    }, 5000);
    this.emit();
  }
  choose(kind, index, tera) {
    if (!this.state.authenticated || !this.state.room || this.state.pending || this.state.recovering || this.state.ended) throw new Error('Wait for the current battle request.');
    this.send(choiceCommand(this.state.request, kind, index, tera), this.state.room);
    this.state.pending = true; this.state.chosen = {kind, index}; this.state.notice = 'Choice sent. Waiting for the server.'; this.emit();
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
  // The server answers /savereplay with the log; the client uploads it, as the official client does.
  async uploadReplay(json) {
    try {
      const data = JSON.parse(json);
      const body = new URLSearchParams({log: data.log, id: data.id, password: data.password || ''});
      const response = await fetch('https://play.pokemonshowdown.com/api/uploadreplay', {method: 'POST', body});
      const text = await response.text();
      if (!response.ok || /^error|^\]?\{"actionerror/i.test(text)) throw new Error(text.slice(0, 120) || `HTTP ${response.status}`);
      this.state.replayUrl = `https://replay.pokemonshowdown.com/${data.id}${data.password ? `-${data.password}pw` : ''}`;
      this.emit();
    } catch {}
  }
  roomCommand(command) {
    // Saving the replay is the one command that belongs after the battle ends.
    if (!this.state.authenticated || !this.state.room || this.state.recovering || this.state.ended && command !== '/savereplay') return;
    if (!['/timer on', '/timer off', '/forfeit', '/savereplay'].includes(command)) throw new Error('Unsupported command.');
    this.send(command, this.state.room);
  }
}
