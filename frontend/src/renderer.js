import {Battle, Pokemon} from '../vendor/pokemon-showdown/battle';
import {ModifiableValue} from '../vendor/pokemon-showdown/battle-tooltips';
import {BattleSound} from '../vendor/pokemon-showdown/battle-sound';
import {PokemonSprite} from '../vendor/pokemon-showdown/battle-animations';
import {Dex} from '../vendor/pokemon-showdown/battle-dex';
import {BattlePokemonIconIndexes, BattlePokemonIconIndexesLeft} from '../vendor/pokemon-showdown/battle-dex-data';
import {isBattleEvent, toID} from './protocol.mjs';
import {turnSpotter, moveBracket, END_SPOT} from './turn-spots.mjs';
import {
  opponentSlots,
  replaySlots,
  regeneratorEstimate,
  leftWithAbilityOff,
  lastChosenMove,
  pokemonSpeed,
  ownPokemonStats,
  ownDisplayedHealth,
  ownExactHealth,
} from './information.mjs';
import {narrowSets, possibleSets} from './possible-sets.mjs';
import {itemClues} from './item-clues.mjs';
import {moveCue, speedCue} from './battle-hints.mjs';
import {ignoresTargetAbility, breakable, extraBlock, thousandArrowsFactor, flyingPressFactor} from './immunity.mjs';
import uiData from './showdown-ui-data.json';

// battle-data.ts has to set these two tables empty before the upstream modules load. The real ones come from the
// pinned upstream data, so a regional or other alternate form (Ninetales-Alola) gets its own icon, not the base species'.
Object.assign(window, {BattlePokemonIconIndexes, BattlePokemonIconIndexesLeft});

// @pkmn/dex omits non-damage type immunities. Supply the pinned upstream
// fields so Showdown's own tooltip calculation handles Toxic, powders, etc.
for (const [type, immunities] of Object.entries(uiData.typeImmunities)) {
  Object.assign(Dex.types.get(type).damageTaken, immunities);
}

// Audio is controlled by the single looping Web Audio source in music.js.
BattleSound.setMute(true);

// A Pokémon's cry sounds as it switches in. Showdown's own audio stays muted, so the switch-in animations report
// the species and the seconds until the Pokémon appears, and main.js has music.js play the cry. Nothing is
// reported while the renderer skips animations (a seek, a snapshot).
let cryHandler = () => {};
export function onCry(handler) {
  cryHandler = handler;
}
const {animSummon, animDragIn} = PokemonSprite.prototype;
PokemonSprite.prototype.animSummon = function (pokemon, slot, instant) {
  // The Pokémon leaves its ball 300 ms into the animation, which itself waits for whatever is still playing.
  if (this.scene.animating && !instant)
    cryHandler(pokemon.getSpecies(), (this.scene.timeOffset + 300 / this.scene.acceleration) / 1000);
  return animSummon.call(this, pokemon, slot, instant);
};
PokemonSprite.prototype.animDragIn = function (pokemon, slot) {
  // A Pokémon dragged in (Roar, Whirlwind) slides onto the field after 300 ms.
  if (this.scene.animating) cryHandler(pokemon.getSpecies(), 0.3);
  return animDragIn.call(this, pokemon, slot);
};

export class Arena {
  constructor(frame, log, onUpdate = () => {}) {
    this.frame = frame;
    this.log = log;
    this.onUpdate = onUpdate;
    // Returns the random-battle sets data once it has loaded (main.js sets this); null until then.
    this.setsSnapshot = () => null;
    this.fit = 'wide';
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(frame.parentElement);
    for (const selector of ['.arena-top', '.command-panel', 'footer']) {
      const el = document.querySelector(selector);
      if (el) this.observer.observe(el);
    }
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
  }
  setFit(fit) {
    this.fit = fit === 'original' ? 'original' : 'wide';
    this.resize();
  }
  reset(room) {
    this.stopField();
    this.battle?.destroy();
    this.room = room;
    this.finished = false;
    this.known = null;
    this.ownKnown = null;
    this.ownEnd = null;
    this.endLog = null;
    this.battle = new Battle({
      id: room,
      $frame: window.$(this.frame),
      $logFrame: window.$(this.log),
      paused: false,
      autoresize: false,
    });
    this.markTurns();
    this.watchSpeeds();
    this.battle.subscribe(() => this.scheduleUpdate());
    // Showdown opens its own tooltip box when a Pokémon on the field is hovered, touched or long-pressed.
    // This app shows that information on the R3 pages, so the field's tooltip listeners are removed.
    this.battle.scene.tooltips.unlisten(this.frame);
    this.battle.messageShownTime = 700;
    this.resize();
  }
  // Stops everything the battle on the field is animating, just before that battle is destroyed (v1.73.1).
  // Showdown's field runs some steps a moment after an animation ends, and those steps read the battle: the message
  // bar shows a message in two steps, one animation frame apart. A battle destroyed between the two left the second
  // step reading a battle that was gone ("null is not an object (evaluating 'this.battle.messageFadeTime')").
  //   interruptionCount   Showdown's own mark that playing was interrupted: no later step of this battle starts
  //   stop(true)          ends each running animation where it is and drops the steps queued after it, without
  //                       running them (jQuery runs them only for an animation that reaches its end)
  stopField() {
    if (!this.battle) return;
    this.battle.scene.interruptionCount++;
    window.$(this.frame).find(':animated').stop(true);
  }
  resize() {
    const parent = this.frame.parentElement;
    const width = parent.clientWidth;
    const below = ['.command-panel', 'footer'].reduce(
      (sum, selector) => sum + (document.querySelector(selector)?.offsetHeight || 0),
      0,
    );
    // visualViewport follows Safari's toolbars. Reserve measured controls, never
    // cover the player's Pokémon with the dock or retain a stale maximum height.
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const safeBottom = parseFloat(getComputedStyle(document.getElementById('app')).paddingBottom) || 0;
    const available = Math.max(
      0,
      viewportHeight - (parent.getBoundingClientRect().top + window.scrollY) - below - safeBottom,
    );
    const scaleY = Math.min(width / 640, width >= 600 ? available / 360 : Infinity);
    const scaleX = Math.min(width / 640, scaleY * (this.fit === 'wide' ? 1.25 : 1));
    this.frame.style.transform = `scale(${scaleX}, ${scaleY})`;
    this.frame.style.left = `${(width - 640 * scaleX) / 2}px`;
    // Where the scaled field starts and how far it is scaled, for what is drawn over it at a place of the field
    // (their name under the Turn badge).
    parent.style.setProperty('--field-left', `${(width - 640 * scaleX) / 2}px`);
    parent.style.setProperty('--field-scale-x', String(scaleX));
    parent.style.setProperty('--field-scale-y', String(scaleY));
    parent.style.height = `${360 * scaleY}px`;
  }
  // The other player's name, as the battle's |player| lines gave it; '' before one arrived. `ownName` is this account's
  // name: until the first request says which side is yours, the far side can still be your own.
  foeName(ownName = '') {
    const ownId = toID(ownName);
    return (
      [this.battle?.farSide, this.battle?.nearSide].find(side => side?.name && toID(side.name) !== ownId)?.name || ''
    );
  }
  receive({room, lines, snapshot, request}) {
    if (snapshot || !this.battle || this.room !== room) this.reset(room);
    // v1.65.0: the server's empty line ("|") is handed to the battle too, as Showdown's own client does. It ends a part
    // of the turn, and the battle's log then puts its empty line there: between the turn's last move and the
    // end-of-turn effects, which the chat view shows as a group of their own. Before, the app left the line out.
    const events = lines.filter(line => line === '|' || isBattleEvent(line));
    // Once the battle has a result, everything the renderer shows is a replay of it.
    if (events.some(line => /^\|(win|tie)(\||$)/.test(line))) this.finished = true;
    for (const line of events) this.battle.add(line);
    if (snapshot) this.battle.seekTurn(Infinity);
    if (request?.side) {
      this.battle.setViewpoint(request.side.id);
      this.battle.myPokemon = request.side.pokemon.map(raw => {
        const pokemon = {...raw};
        const name = raw.ident?.slice(4) || raw.details.split(',')[0];
        this.battle.parseDetails(name, raw.ident, raw.details, pokemon);
        this.battle.parseHealth(raw.condition, pokemon);
        return pokemon;
      });
      // Kept for the replay: Showdown drops this private data whenever a replay goes back (see own()).
      this.ownKnown = this.battle.myPokemon;
      this.battle.scene.updateSidebars();
    }
    this.battle.play();
    this.scheduleUpdate();
    this.followAnimations();
  }
  scheduleUpdate() {
    if (this.updateQueued) return;
    this.updateQueued = true;
    queueMicrotask(() => {
      this.updateQueued = false;
      this.onUpdate();
    });
  }
  // The renderer only notifies on turn boundaries. While it is still animating
  // a chunk, refresh the custom rosters a few times a second so their HP bars
  // follow each damage line as it plays, after the move animation.
  followAnimations() {
    if (this.following) return;
    this.following = setInterval(() => {
      this.onUpdate();
      if (!this.battle || this.battle.atQueueEnd) {
        clearInterval(this.following);
        this.following = 0;
      }
    }, 250);
  }
  // The opponent's roster. A benched Pokémon known to have Regenerator shows the HP it left with plus the heal
  // (see regeneratorEstimate). The sets data is read only for a Pokémon that could be affected and has revealed no ability.
  // After the battle the roster keeps everything the whole battle showed: at the end of the log the slots are remembered
  // (`known`), and while a replay is behind the end they are laid over the replay's current slots (replaySlots).
  opponents() {
    const slots = this.currentOpponents();
    if (!this.battle || !this.finished) return slots;
    if (this.battle.atQueueEnd) {
      this.known = slots;
      return slots;
    }
    return this.known ? replaySlots(slots, this.known) : slots;
  }
  // Before a replay goes back, the end of the battle is read once, so its knowledge is there for every earlier turn,
  // also when the last turn was still playing.
  rememberEnd() {
    if (!this.battle || !this.finished || (this.known && this.ownEnd)) return;
    if (!this.battle.atQueueEnd) this.battle.seekTurn(Infinity);
    this.known = this.currentOpponents();
    // Your own side at the end: full HP and the item each Pokémon had lost, which the last request no longer says.
    this.ownEnd = new Map(
      this.battle.mySide.pokemon.map(pokemon => [
        pokemon.ident,
        {maxhp: pokemon.maxhp, lostItem: pokemon.item ? '' : pokemon.prevItem || ''},
      ]),
    );
    // The whole battle's log, copied before the replay empties it: a replay that goes back writes the log again only
    // up to the turn it stops on. The chat reads this copy during a replay, so every turn has all of its lines.
    this.endLog = [...this.log.querySelectorAll('.inner > *')].map(node => node.cloneNode(true));
  }
  // v1.67.0: every line Showdown writes into its log is marked with the spot of the chat view it belongs to, and each
  // turn's heading with the turn's row of spots (turn-spots.mjs says which line goes where). The marks are on the
  // log's own nodes, so they are there for a live battle, for a replay, and in the copy of the whole battle's log:
  //   data-spot   on a line: the key of its spot ("p1a", "p2b", or "end" for the end of the turn)
  //   data-faint  on the line that says a Pokémon fainted: the key of that Pokémon's spot
  //   data-spots  on a turn's heading: the row's cells as JSON, from left to right, each
  //               {key, name, species, fainted, acted, nth, bracket} or {key, empty: true}. The battle's first
  //               lines, before turn 1, have no heading: their row, the leads, is on the first line written after
  //               the start. `nth` is the Pokémon's place in the order the turn's Pokémon acted in, and `bracket`
  //               the priority bracket of the move it used (v1.105.0, turn-spots.mjs).
  // Showdown's words in the log are not changed and not read.
  markTurns() {
    const battle = this.battle,
      log = battle.scene.log,
      add = log.add;
    // The priority bracket a Pokémon uses a move in, read as the move's line is played: the field and the Pokémon
    // are then as they stood when the move was used. An ability the battle has not shown changes nothing.
    const priority = (moveName, ident) => {
      const move = battle.dex.moves.get(moveName);
      if (!move?.exists) return 0;
      const pokemon = battle.getPokemon(ident);
      const server =
        (pokemon?.side === battle.mySide && battle.myPokemon?.find(known => known.ident === pokemon.ident)) || null;
      let ability = '',
        grounded = true;
      try {
        ability = pokemon?.effectiveAbility(server) || '';
        grounded = pokemon ? pokemon.isGrounded(server) !== false : true;
      } catch {
        /* a Pokémon the battle cannot read keeps the move's own bracket */
      }
      return moveBracket(move, {
        grassyTerrain: battle.hasPseudoWeather('Grassy Terrain'),
        grounded,
        ability,
        fullHp: !!pokemon && pokemon.maxhp > 0 && pokemon.hp >= pokemon.maxhp,
      });
    };
    const newSpotter = () => turnSpotter({priority});
    let spotter = newSpotter(),
      heading = null,
      sinceGap = [],
      step = 0;
    // The battle's first lines are being read: the row is the leads, and it still needs a line to be written onto.
    let opening = false;
    // Who stands on the field, your own side first; a position with nobody on it is empty.
    const active = () =>
      [battle.nearSide, battle.farSide].flatMap(side =>
        Array.from({length: side.active.length}, (_none, at) => {
          const pokemon = side.active[at],
            key = `${side.sideid}${'abc'[at]}`;
          return pokemon && !pokemon.fainted
            ? {key, name: pokemon.name, species: pokemon.speciesForme}
            : {key, empty: true};
        }),
      );
    // One line of the battle is read, and the log's nodes it wrote, if any, are marked.
    const mark = (args, kwArgs, section, written) => {
      // A replay that went back writes the log again from the battle's start: nothing read so far holds.
      if (battle.currentStep < step) {
        spotter = newSpotter();
        heading = null;
        sinceGap = [];
        opening = false;
      }
      step = battle.currentStep;
      if (args[0] === 'turn') {
        heading = written.find(node => node.tagName === 'H2') || null;
        spotter = newSpotter();
        spotter.start(active());
        sinceGap = [];
        opening = false;
      } else if (args[0] === 'start') {
        heading = null;
        spotter = newSpotter();
        spotter.open();
        sinceGap = [];
        opening = true;
      } else {
        const lines = written.filter(
          node => node.classList?.contains('battle-history') && !node.classList.contains('spacer'),
        );
        const read = spotter.read(args, kwArgs, section);
        if (read.gap) sinceGap = [];
        if (read.endSince) for (const node of sinceGap) node.dataset.spot = END_SPOT;
        for (const node of lines) {
          if (read.spot) node.dataset.spot = read.spot;
          if (read.faint) node.dataset.faint = read.faint;
        }
        sinceGap.push(...lines);
        if (opening && !heading) heading = lines[0] || null;
      }
      if (heading) heading.dataset.spots = JSON.stringify(spotter.cells());
    };
    log.add = function (args, kwArgs, ...rest) {
      const last = this.innerElem.lastChild,
        section = this.battleParser?.lineSection(args, kwArgs || {}) || '';
      const result = add.call(this, args, kwArgs, ...rest);
      const written = [];
      for (let node = last ? last.nextSibling : this.innerElem.firstChild; node; node = node.nextSibling)
        written.push(node);
      mark(args, kwArgs || {}, section, written);
      return result;
    };
    // The battle hands "upkeep" and "start" to nobody: it writes no line for them. "upkeep" is the one sign of where
    // the end of a turn is, and "start" of where the leads come out.
    const runMajor = battle.runMajor;
    battle.runMajor = function (args, kwArgs, ...rest) {
      if (args[0] === 'upkeep' || args[0] === 'start') mark(args, kwArgs || {}, '', []);
      return runMajor.call(this, args, kwArgs, ...rest);
    };
  }
  // Whether a spot of the chat's row, by its key ("p2a"), holds one of the opponent's Pokémon.
  spotIsTheirs(key) {
    return !!this.battle && String(key).slice(0, 2) === this.battle.farSide.sideid;
  }
  // The name of every Pokémon the battle knows, on either side. The chat view writes these names in bold.
  pokemonNames() {
    return [...new Set((this.battle?.sides || []).flatMap(side => side.pokemon.map(pokemon => pokemon.name)))].filter(
      Boolean,
    );
  }
  // The log's lines in order: the whole battle's during a replay, otherwise the lines on the page.
  logNodes() {
    return this.replaying && this.endLog ? this.endLog : [...this.log.querySelectorAll('.inner > *')];
  }
  // The PP the battle has shown one of your Pokémon spend on a move, as Showdown counts it from the battle's lines
  // (2 for a use against Pressure). It follows the animation and a replay. `ident` is like "p1: Gengar".
  ownPPUsed(ident, moveId) {
    const client = this.battle?.mySide?.pokemon?.find(pokemon => pokemon.ident === ident);
    const row = (client?.moveTrack || []).find(([name]) => Dex.moves.get(name.replace(/^\*/, '')).id === moveId);
    return row?.[1] || 0;
  }
  // Your own Pokémon's private data (stats, moves, ability, item, Tera type), by request index. Showdown sets it to
  // null whenever a replay goes back. After the battle it is put back in a form that follows the replay (Martin,
  // 2026-11-30: the side panels work during a replay): what never changes comes from the last request, and what does
  // change is read from the replay's own Pokémon each time it is asked for, so it is never ahead of the turn on screen.
  //   on the field, HP, status, fainted   as the replay shows them; a Pokémon that has not come in yet is at full HP
  //   Terastallized                       only once it has happened in the replay
  //   item                                held until the point where the replay shows it lost
  own() {
    const battle = this.battle;
    if (!battle) return null;
    if (battle.myPokemon || !this.finished || !this.ownKnown) return battle.myPokemon;
    const end = this.ownEnd || new Map();
    battle.myPokemon = this.ownKnown.map(known => {
      const now = () => battle.mySide.pokemon.find(pokemon => pokemon.ident === known.ident);
      const full = end.get(known.ident)?.maxhp || known.maxhp || 100,
        lostLater = end.get(known.ident)?.lostItem || '';
      const read = {
        active: client => !!client && battle.mySide.active.includes(client),
        fainted: client => !!client?.fainted,
        hp: client => (client ? client.hp : full),
        maxhp: client => (client ? client.maxhp : full),
        status: client => client?.status || '',
        condition: client =>
          !client
            ? `${full}/${full}`
            : client.fainted
              ? '0 fnt'
              : `${client.hp}/${client.maxhp}${client.status ? ` ${client.status}` : ''}`,
        terastallized: client => client?.terastallized || '',
        item: client =>
          client && !client.item && client.prevItem ? '' : Dex.items.get(client?.item || known.item || lostLater).id,
      };
      const copy = {...known};
      for (const [field, value] of Object.entries(read))
        Object.defineProperty(copy, field, {get: () => value(now()), enumerable: true, configurable: true});
      return copy;
    });
    return battle.myPokemon;
  }
  // The item your Pokémon holds at the point the screen shows, and the item it has lost by then.
  ownItemNow(pokemon) {
    if (!this.finished) return {item: pokemon?.item || '', previous: this.ownItemState(pokemon).previous};
    // No request follows the last turn, so the field's own Pokémon decides whether the item is gone.
    const server = this.own()?.find(entry => entry.ident === pokemon?.ident),
      client = this.battle?.mySide?.pokemon?.find(p => p.ident === pokemon?.ident);
    const lost = !!client && !client.item && !!client.prevItem;
    return {item: lost ? '' : server?.item || '', previous: lost ? client.prevItem : ''};
  }
  // Whether your Pokémon has Terastallized at the point the screen shows, and whether anyone on your side has.
  ownTeraNow(pokemon, spent) {
    if (!this.finished) return {used: !!pokemon?.terastallized, spent};
    const side = this.battle?.mySide?.pokemon || [];
    return {
      used: !!side.find(p => p.ident === pokemon?.ident)?.terastallized,
      spent: this.teraUsedBy(this.battle?.mySide?.sideid),
    };
  }
  // Whether a side ("p1", "p2") has Terastallized by the point the screen shows. A side does it once a battle, and
  // the battle's lines are the only lasting record of it: Showdown empties a Pokémon's `terastallized` when it
  // faints (Side.faint in battle.ts), so asking the side's Pokémon said "no" again from that faint on, and their Tera
  // gems and Tera badges went back to color (v1.96.0; Martin, 2026-12-28: "When their tera has been sued also gray
  // out all their side panels tera icons just like we do on mine"). Your own side asks the session the same way
  // (teraSpent in battle-state.js). It follows the animation and a replay, and reads the lines again only when
  // another line has played.
  teraUsedBy(sideid) {
    const battle = this.battle;
    if (!battle || !sideid) return false;
    if (this.teraLines?.battle !== battle || this.teraLines.step !== battle.currentStep) {
      this.teraLines = {
        battle,
        step: battle.currentStep,
        sides: new Set(
          battle.stepQueue
            .slice(0, battle.currentStep)
            .filter(line => line.startsWith('|-terastallize|'))
            .map(line => line.split('|')[2].slice(0, 2)),
        ),
      };
    }
    return this.teraLines.sides.has(sideid);
  }
  // Their Tera is used up: one of their Pokémon has Terastallized, whether or not it has fainted since.
  theirTeraUsed() {
    return this.teraUsedBy(this.battle?.farSide?.sideid);
  }
  currentOpponents() {
    const clues = this.itemClues();
    return opponentSlots(this.battle?.farSide).map(plain => {
      // What the lines say about its item without naming it (item-clues.mjs). Not asked once the item is shown or lost.
      const found =
        plain.revealed && !plain.item && !plain.previousItem
          ? clues.get(this.battle.farSide.pokemon[plain.index - 1].ident)
          : null;
      const slot = found ? {...plain, itemClues: found} : plain;
      if (!slot.revealed || slot.active || slot.fainted || slot.percent === null || slot.percent >= 100) return slot;
      // No heal for a Pokémon that left under Gastro Acid or Neutralizing Gas.
      if (this.abilityOffLeavers().has(this.battle.farSide.pokemon[slot.index - 1].ident)) return slot;
      const inferred = slot.ability ? '' : narrowSets(this.setsSnapshot(), slot.name, slot.level, slot).ability || '';
      return regeneratorEstimate(slot, inferred);
    });
  }
  // What the lines played so far say about the item of each of their Pokémon without naming it, by ident
  // ("p2: Gengar"); item-clues.mjs has the rules. It follows the animation and a replay, and is worked out again only
  // when another line has played. A random battle only: currentOpponents() is its one reader.
  itemClues() {
    const battle = this.battle;
    if (!battle?.farSide) return new Map();
    if (this.clues?.battle !== battle || this.clues.step !== battle.currentStep) {
      const own = this.own() || [];
      this.clues = {
        battle,
        step: battle.currentStep,
        found: itemClues(battle.stepQueue.slice(0, battle.currentStep), {
          theirs: battle.farSide.sideid,
          own: ident => {
            const server = own.find(entry => entry.ident === ident);
            return server ? {ability: server.ability || server.baseAbility || '', item: server.item || ''} : null;
          },
          speeds: at => this.speedsSeen.get(at) || null,
        }),
      };
    }
    return this.clues.found;
  }
  // The Choice Scarf rule needs two Speeds as they stood when their Pokémon moved: your Pokémon's, and the highest
  // theirs can have without a Scarf. Only the battle knows the boosts, statuses and field of that moment, so they are
  // read as the battle plays each of their move lines, and kept by the line's place in the battle's queue. A replay
  // plays the same lines again and writes the same values.
  watchSpeeds() {
    const battle = this.battle,
      runMajor = battle.runMajor,
      note = args => this.noteSpeeds(args);
    this.speedsSeen = new Map();
    battle.runMajor = function (args, kwArgs, preempt, ...rest) {
      if (args[0] === 'move' && !preempt) {
        try {
          note(args);
        } catch {
          /* no Speeds for this line: the rule stays silent */
        }
      }
      return runMajor.call(this, args, kwArgs, preempt, ...rest);
    };
  }
  noteSpeeds(args) {
    const battle = this.battle,
      tooltips = battle.scene.tooltips;
    const theirs = battle.farSide.active[0],
      client = battle.mySide.active[0];
    if (battle.farSide.active.length !== 1 || !String(args[1]).startsWith(`${battle.farSide.sideid}a: `)) return;
    const server = this.own()?.find(entry => entry.ident === client?.ident);
    // Nothing is noted when either Speed cannot be trusted for that moment: a transformed Pokémon, or one of yours
    // whose form then was not the form the request's stats are for (Eiscue, Minior).
    if (
      !theirs ||
      !client ||
      theirs.fainted ||
      client.fainted ||
      !Number.isFinite(server?.stats?.spe) ||
      theirs.volatiles.transform ||
      client.volatiles.transform ||
      client.volatiles.formechange ||
      client.getSpeciesForme() !== server.speciesForme
    )
      return;
    // The request can be newer than this line. If the log ever showed your Pokémon's item change, the Speed is taken
    // with and without the item it holds now, and the lower one counts.
    const who = `${battle.mySide.sideid}a: ${client.name}|`;
    const itemChanged = battle.stepQueue.some(
      line => (line.startsWith('|-item|') || line.startsWith('|-enditem|')) && line.includes(`|${who}`),
    );
    const ownSpeed = item => tooltips.calculateModifiedStats(client, {...server, item}).spe;
    const own = itemChanged ? Math.min(ownSpeed(server.item || ''), ownSpeed('')) : ownSpeed(server.item || '');
    // Their highest Speed without a Choice Scarf: every ability and every other item any of its sets has.
    const roles = possibleSets(this.setsSnapshot(), theirs.getSpeciesForme(), theirs.level).flatMap(set => set.roles);
    const abilities = theirs.ability
      ? [theirs.ability]
      : (listed => (listed.length ? listed : Object.values(theirs.getSpecies().abilities)))([
          ...new Set(roles.flatMap(role => Object.keys(role.abilities))),
        ]);
    const items = [
      ...new Set(['', ...roles.flatMap(role => Object.keys(role.items || {}))].filter(item => item !== 'Choice Scarf')),
    ];
    const fastest = Math.max(...this.foeSpeeds(theirs, abilities, items));
    if (!Number.isFinite(own) || !Number.isFinite(fastest)) return;
    this.speedsSeen.set(battle.currentStep, {own, theirs: fastest, trickRoom: battle.hasPseudoWeather('Trick Room')});
  }
  // Every Speed one of their Pokémon can have right now: each ability and item given, at the lowest Speed a random
  // battle set can have and at the usual one (84 EVs), with the boosts, status and field the battle shows.
  foeSpeeds(target, abilities, items) {
    const battle = this.battle,
      tooltips = battle.scene.tooltips;
    const range = tooltips.getSpeedRange(target);
    // The upstream calculator reads mySide for Tailwind. Give it a separate
    // opponent-side context, without changing the real battle's viewpoint.
    const opponentCalculator = Object.create(tooltips);
    opponentCalculator.battle = Object.assign(Object.create(battle), {mySide: battle.farSide, farSide: battle.mySide});
    const candidates = [];
    for (const spe of [range.min, range.ev84])
      for (const ability of abilities)
        for (const item of items) {
          const server = {
            speciesForme: target.speciesForme,
            ability,
            item,
            hp: target.hp,
            maxhp: target.maxhp,
            stats: {atk: 1, def: 1, spa: 1, spd: 1, spe},
          };
          candidates.push(opponentCalculator.calculateModifiedStats(target, server).spe);
        }
    return candidates;
  }
  // The Pokémon whose last switch-out happened with the ability switched off, read from the lines the renderer has
  // played so far, so it follows the animation and a replay. Worked out again only when another line has played.
  abilityOffLeavers() {
    const battle = this.battle;
    if (!battle) return new Set();
    if (this.leavers?.battle !== battle || this.leavers.step !== battle.currentStep) {
      this.leavers = {
        battle,
        step: battle.currentStep,
        idents: leftWithAbilityOff(battle.stepQueue.slice(0, battle.currentStep)),
      };
    }
    return this.leavers.idents;
  }
  // The move their Pokémon on the field last chose since it came in, as a move id, or '' (lastChosenMove). Read from
  // the lines the renderer has played so far, so it follows the animation and a replay. A random battle only.
  foeLastChosenMove() {
    const battle = this.battle;
    if (!battle?.farSide) return '';
    if (this.foeChose?.battle !== battle || this.foeChose.step !== battle.currentStep) {
      this.foeChose = {
        battle,
        step: battle.currentStep,
        id: lastChosenMove(battle.stepQueue.slice(0, battle.currentStep), `${battle.farSide.sideid}a`),
      };
    }
    return this.foeChose.id;
  }
  // Replaying = the battle ended and the renderer is behind its queue end. The renderer's own `ended`
  // flag is cleared whenever a replay seeks backwards, so the result seen in the log decides.
  get replaying() {
    return !!this.battle && this.finished && !this.battle.atQueueEnd;
  }
  // After the battle the roster marks whoever is on the field at the replay's current point.
  ownActive(pokemon) {
    if (!this.finished) return !!pokemon?.active;
    const client = this.battle?.mySide?.pokemon?.find(p => p.ident === pokemon?.ident);
    return !!client && this.battle.mySide.active.includes(client);
  }
  // Once the battle has a result there is no newer request, so the renderer's copy alone is read (see ownDisplayedHealth).
  ownHealth(pokemon) {
    return ownDisplayedHealth(this.battle, pokemon, this.replaying, !this.finished);
  }
  ownExactHealth(pokemon) {
    return ownExactHealth(this.battle, pokemon, this.replaying, !this.finished);
  }
  speed(side, index) {
    this.own();
    return pokemonSpeed(this.battle, side, index);
  }
  stats(index) {
    this.own();
    return ownPokemonStats(this.battle, index);
  }
  ownView(index, tera = false) {
    const battle = this.battle,
      server = this.own()?.[index - 1];
    // A live battle shows nothing while the field is behind the newest request. After the battle your data follows the replay (own()).
    if (!server || (!battle.atQueueEnd && !this.finished) || server.fainted || /fnt/.test(server.condition || ''))
      return null;
    const client = battle.mySide.pokemon.find(p => p.ident === server.ident);
    if (server.active && (!client || !battle.mySide.active.includes(client))) return null;
    if (client?.volatiles.transform) return null;
    // A read-only view lets the official calculations inspect unrevealed bench
    // Pokémon without constructing sprites or changing renderer battle state.
    const view = Object.assign(Object.create(Pokemon.prototype), {
      volatiles: {},
      turnstatuses: {},
      movestatuses: {},
      boosts: {},
      moddedType: [],
      ...(server.active ? client : {}),
      ...server,
      side: battle.mySide,
      ability: server.ability || client?.ability || server.baseAbility || '',
      item: Dex.items.get(server.item).name,
      terastallized: tera ? server.teraType : client?.terastallized || (server.terastallized ? server.teraType : ''),
    });
    return {view, server};
  }
  moveHint(index, id, tera = false) {
    const own = this.ownView(index, tera),
      target = this.battle?.farSide.active[0];
    if (!own || !target || target.fainted) return {};
    const tooltips = this.battle.scene.tooltips,
      move = this.battle.dex.moves.get(id);
    const [type, category] = tooltips.getMoveType(move, new ModifiableValue(this.battle, own.view, own.server));
    const factor = tooltips.getMoveEffectiveness(own.view, move, type, category, target);
    const cue = moveCue({...move, category}, factor);
    const label = !cue
      ? ''
      : factor === 0
        ? 'Immune / blocked'
        : category === 'Status'
          ? 'No known immunity'
          : `${factor}× effectiveness`;
    return {cue, label, type, factor, target: target.getSpeciesForme()};
  }
  // Doubles. The four Pokémon on the field as the screen shows them. The far side is drawn mirrored: its first
  // slot is on the right and its second on the left. A slot with nobody standing in it is null.
  fieldSlots() {
    const standing = pokemon => (pokemon && !pokemon.fainted ? pokemon : null);
    const own = this.battle?.mySide?.active || [],
      foe = this.battle?.farSide?.active || [];
    return {
      ownLeft: standing(own[0]),
      ownRight: standing(own[1]),
      foeLeft: standing(foe[1]),
      foeRight: standing(foe[0]),
    };
  }
  // Doubles. The row of your locked-in choices (v1.107.0, drawLocked in doubles-view.js): the box its two cells are
  // written into. The row is a part of the field's own drawing, right before the message box and in that box's
  // place, so it is scaled and moved with the field, a message that prints lies over it, and nothing outside the
  // field can move it. Showdown writes the field's parts anew for every battle and for a replay's start, so the row
  // is put back whenever it is missing. null while the field has no message box.
  choiceRow() {
    const bar = this.frame.querySelector('.innerbattle > .messagebar');
    if (!bar) return null;
    let row = this.frame.querySelector('#locked-choices');
    if (!row) {
      row = document.createElement('div');
      row.id = 'locked-choices';
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', 'Your choices for this turn');
      row.innerHTML = '<div class="locked-fit"></div>';
    }
    if (row.nextElementSibling !== bar) bar.before(row);
    return row.firstElementChild;
  }
  // Doubles. Every message of this battle received so far, played or not (see standing() in doubles.mjs).
  lines() {
    return this.battle?.stepQueue || [];
  }
  // Doubles. The renderer's copy of an opponent's Pokémon by species, for the type calculation; team preview has
  // listed every one of them, so the copy exists before the Pokémon's switch-in has been played.
  foeBySpecies(species) {
    const base = name => Dex.species.get(name).baseSpecies || name;
    const team = this.battle?.farSide?.pokemon || [];
    return (
      team.find(pokemon => pokemon.speciesForme === species) ||
      team.find(pokemon => base(pokemon.speciesForme) === base(species)) ||
      null
    );
  }
  // Doubles. The opponent's roster as the renderer knows it, with no guesses from the random-battle sets data.
  // Team preview shows all of their Pokémon, so every slot has a species from the start. `seen` is true once a
  // Pokémon has been on the field in this battle; one that has not been seen has no HP to show. Once as many have
  // been seen as they brought, the rest stayed home (`home`). `position` is where an active one stands on the screen.
  opponentsPlain() {
    const side = this.battle?.farSide,
      field = this.fieldSlots();
    const brought = side?.totalPokemon || 6;
    const slots = opponentSlots(side)
      .slice(0, Math.max(brought, side?.pokemon?.length || 0, 1))
      .map(slot => {
        const pokemon = side?.pokemon?.[slot.index - 1],
          seen = !!pokemon?.ident;
        return {
          ...slot,
          seen,
          position:
            pokemon && pokemon === field.foeLeft ? 'left' : pokemon && pokemon === field.foeRight ? 'right' : '',
          ...(slot.revealed && !seen ? {percent: null, health: 'Not seen in this battle'} : {}),
        };
      });
    const seenCount = slots.filter(slot => slot.seen).length;
    return slots.map(slot => ({...slot, home: slot.revealed && !slot.seen && seenCount >= brought}));
  }
  // Doubles. Your own six from the team preview, in its order, for your side panel (v1.92.0). The request of a battle
  // under way lists only the Pokémon you brought, so each of the six is matched to its entry there by species, which
  // a VGC team has only once. `brought` is false for one you left behind. At team preview the request lists all six,
  // and nobody is on the field. With no team preview (the field knows no more Pokémon than the request) the request's
  // own Pokémon stand in.
  ownSix() {
    const brought = this.own() || [],
      preview = this.battle?.mySide?.pokemon || [];
    const base = name => toID(Dex.species.get(name || '').baseSpecies || name),
      nameOf = server => server.speciesForme || String(server.details || '').split(',')[0];
    const entry = (name, server) => ({
      name,
      ident: server?.ident || '',
      // The request lists the Pokémon on the field first, in the order of their places.
      order: server ? brought.indexOf(server) : 0,
      brought: !!server,
      active: !!server?.active,
      fainted: !!server && (!!server.fainted || /fnt/.test(server.condition || '')),
    });
    if (preview.length <= brought.length) return brought.map(server => entry(nameOf(server), server));
    return preview.map(client =>
      entry(
        client.speciesForme,
        brought.find(server => base(nameOf(server)) === base(client.speciesForme)),
      ),
    );
  }
  // target: the opposing Pokémon to compare against; their active Pokémon unless a benched one is given.
  speedHint(index, snapshot, target = this.battle?.farSide.active[0]) {
    const own = this.ownView(index);
    if (!own || !target || target.fainted || target.volatiles.transform || !Number.isFinite(own.server.stats?.spe))
      return {};
    const battle = this.battle,
      tooltips = battle.scene.tooltips;
    // Only the sets that still fit what this Pokémon has revealed (its moves, ability and Tera type) count, with the
    // items the battle's lines have not ruled out (item-clues.mjs). A set that can hold a Choice Scarf keeps the Scarf
    // in the estimate until a reveal rules that set out or the lines rule the Scarf out: two different moves in one
    // stay on the field do (v1.70.0). When the reveals fit no known set, narrowSets hands back every set.
    const reveals = this.opponents()[battle.farSide.pokemon.indexOf(target)] || {};
    const roles = narrowSets(snapshot, target.getSpeciesForme(), target.level, reveals).sets.flatMap(set => set.roles);
    // Hidden options widen the estimate; independent options are never treated
    // as evidence that a particular complete set has been revealed.
    const abilities = target.ability
      ? [target.ability]
      : [...new Set(roles.flatMap(role => Object.keys(role.abilities)))];
    const items = target.item
      ? [target.item]
      : target.prevItem
        ? ['']
        : [...new Set(roles.flatMap(role => Object.keys(role.items || {'': 1})))];
    if (!abilities.length || !items.length) return {};
    const candidates = this.foeSpeeds(target, abilities, items);
    const value = tooltips.calculateModifiedStats(own.view, own.server).spe;
    const cue = speedCue(value, candidates);
    const relation = {green: 'Faster', yellow: 'Same Speed', red: 'Slower'}[cue] || 'Speed uncertain';
    return {
      cue,
      value,
      fastest: Math.max(...candidates),
      label: `${relation} vs ${target.getSpeciesForme()} (${Math.min(...candidates)}–${Math.max(...candidates)} estimated). Includes known modifiers and possible hidden items/abilities; not move priority or Trick Room.`,
    };
  }
  // Side-panel matchup: one own Pokémon (by request index) against the opposing
  // active Pokémon. Own values are exact request stats; opposing values are the
  // Random Battle spread (level, 31 IVs, 84 EVs, neutral nature) from species
  // base stats, before boosts. Speed uses the fastest estimate for the opponent, among the sets that still fit
  // what it has revealed.
  // foeIndex: a revealed opponent roster slot to compare against instead of their active Pokémon.
  matchup(index, snapshot, foeIndex = null) {
    const server = this.own()?.[index - 1];
    const target = foeIndex ? this.battle?.farSide.pokemon?.[foeIndex - 1] : this.battle?.farSide.active[0];
    // During a replay the cursor can be on one of their Pokémon that has not come in yet at this point. The field has
    // no such Pokémon then, so its stats are the plain estimate from what the end of the battle showed (replaySlots).
    const later = !target?.speciesForme && foeIndex && this.finished ? this.known?.[foeIndex - 1] : null;
    if (server?.stats && later?.revealed) {
      const base = Dex.species.get(later.name).baseStats,
        plain = stat => Math.floor((Math.floor(2 * base[stat] + 31 + 21) * later.level) / 100) + 5;
      const foe = Object.fromEntries(['atk', 'def', 'spa', 'spd', 'spe'].map(stat => [stat, plain(stat)]));
      return {
        own: {...server.stats},
        foe,
        foeName: later.name,
        first: server.stats.spe > foe.spe ? 'own' : server.stats.spe < foe.spe ? 'foe' : 'tie',
      };
    }
    if (!server?.stats || !target?.speciesForme || (!foeIndex && target.fainted)) return null;
    const species = target.getSpecies();
    const estimate = base => Math.floor((Math.floor(2 * base + 31 + 21) * target.level) / 100) + 5;
    const foe = Object.fromEntries(
      ['atk', 'def', 'spa', 'spd', 'spe'].map(stat => [stat, estimate(species.baseStats[stat])]),
    );
    // A benched opponent under the cursor gets the same estimate as their active Pokémon: its possible items and
    // abilities, and the field as it is now. A fainted one keeps the plain estimate.
    const speedHint = this.speedHint(index, snapshot, target);
    const ownSpeed = speedHint.value || server.stats.spe;
    const foeSpeed = speedHint.fastest || foe.spe;
    foe.spe = foeSpeed;
    return {
      own: {...server.stats, spe: ownSpeed},
      foe,
      foeName: target.getSpeciesForme(),
      first: ownSpeed > foeSpeed ? 'own' : ownSpeed < foeSpeed ? 'foe' : 'tie',
    };
  }
  // Exact own stats for the side panel when no opponent is on the field.
  // Random-battle opponents: 31 IVs, 85 EVs, neutral nature, the same estimate the side panels use.
  foeStats(index) {
    const target = this.battle?.farSide.pokemon?.[index - 1];
    const species = target?.speciesForme ? this.battle.dex.species.get(target.speciesForme) : null;
    if (!species?.baseStats) return null;
    const estimate = base => Math.floor((Math.floor(2 * base + 31 + 21) * target.level) / 100) + 5;
    return Object.fromEntries(['atk', 'def', 'spa', 'spd'].map(stat => [stat, estimate(species.baseStats[stat])]));
  }
  // Side panels. A read-only copy of one of your Pokémon, for Showdown's own calculations. Unlike ownView it is also
  // built while an animation plays and for a fainted or transformed Pokémon, because the panels are always drawn.
  // On the field it carries what the renderer tracks (type changes, Substitute, Gastro Acid); on the bench it has
  // the request's status and HP.
  panelView(index) {
    const battle = this.battle,
      server = this.own()?.[index - 1];
    if (!server) return null;
    const client = battle.mySide.pokemon.find(p => p.ident === server.ident);
    const onField = !!client && battle.mySide.active.includes(client);
    const benchStatus = String(server.condition || '').match(/^\d+\/\d+ (\w+)$/)?.[1] || '';
    const view = Object.assign(Object.create(Pokemon.prototype), {
      volatiles: {},
      turnstatuses: {},
      movestatuses: {},
      boosts: {},
      moddedType: [],
      ...(onField ? client : {}),
      ...server,
      side: battle.mySide,
      ability: server.ability || client?.ability || server.baseAbility || '',
      item: Dex.items.get(server.item).name,
      status: onField ? client.status || '' : benchStatus,
      // The request always says what your Pokémon holds, so an empty item means it holds nothing.
      itemKnown: true,
      terastallized: client?.terastallized || (server.terastallized ? server.teraType : ''),
    });
    return {view, server};
  }
  // Side panels. One move from an attacker into a defender, with everything the battle shows right now: the move's
  // type as that attacker uses it (Tera Blast, Weather Ball, Pixilate), the defender's types as they are now (Tera,
  // Soak, Roost), both abilities, the weather, the terrain, Gravity, Substitute and Safeguard. Showdown's own
  // tooltip calculation does most of it; src/immunity.mjs lists the rules added on top.
  // Returns {type, category, factor}. A status move has factor 0 when the defender is immune and 1 otherwise.
  // changedType: the move's type in the format being played when that differs from Gen 9 (Pokémon Champions).
  moveEffect(attacker, attackerServer, defender, moveId, changedType = '') {
    const battle = this.battle,
      tooltips = battle.scene.tooltips,
      known = battle.dex.moves.get(moveId);
    const move = changedType
      ? Object.assign(Object.create(Object.getPrototypeOf(known)), known, {type: changedType})
      : known;
    let type = move.type,
      category = move.category;
    try {
      [type, category] = tooltips.getMoveType(move, new ModifiableValue(battle, attacker, attackerServer));
    } catch {
      /* keep the move's own type */
    }
    const sourceAbility = attacker.effectiveAbility(attackerServer);
    // Mold Breaker, Mycelium Might and Moongeist Beam ignore a breakable ability: the defender is read with no ability.
    const ignores = ignoresTargetAbility(move.id, category, sourceAbility) && breakable(defender.effectiveAbility());
    const target = ignores ? Object.assign(Object.create(defender), {ability: '', baseAbility: ''}) : defender;
    // Showdown's calculation drops every ability for a Mold Breaker, Comatose and Shields Down included. Which
    // ability is ignored is decided above, so the attacker is handed over without its Mold Breaker.
    const source = /^(Mold Breaker|Teravolt|Turboblaze)$/.test(sourceAbility)
      ? Object.assign(Object.create(attacker), {effectiveAbility: () => ''})
      : attacker;
    const targetTypes = target.getTypeList(),
      grounded = target.isGrounded(),
      targetAbility = target.effectiveAbility();
    let factor;
    if (move.id === 'thousandarrows') factor = thousandArrowsFactor(targetTypes);
    else {
      factor = tooltips.getMoveEffectiveness(source, move, type, category, target);
      if (move.id === 'flyingpress' && factor) factor *= flyingPressFactor(targetTypes);
    }
    if (
      extraBlock({
        moveId: move.id,
        category,
        moveType: type,
        sourceAbility,
        sourceFullHp: attacker.maxhp > 0 && attacker.hp === attacker.maxhp,
        sourceGrounded: attacker.isGrounded(attackerServer),
        targetAbility,
        targetTypes,
        targetStatus: target.status || '',
        grounded,
        electricTerrain: battle.hasPseudoWeather('Electric Terrain'),
        mistyTerrain: battle.hasPseudoWeather('Misty Terrain'),
        psychicTerrain: battle.hasPseudoWeather('Psychic Terrain'),
        grassyTerrain: battle.hasPseudoWeather('Grassy Terrain'),
        safeguard: !!target.side?.sideConditions?.safeguard,
        mist: !!target.side?.sideConditions?.mist,
        sourceLevel: attacker.level || 0,
        targetLevel: target.level || 0,
        sourceGender: attacker.gender || '',
        targetGender: target.gender || '',
        // Their Pokémon is known to hold nothing only once the battle has shown it lose its item.
        targetItemless: !target.item && (!!target.itemKnown || !!target.prevItem),
      })
    )
      factor = 0;
    if (category === 'Status') return {type, category, factor: factor === 0 ? 0 : 1};
    // Tera Shell: at full HP every hit that would do normal or super effective damage is resisted instead.
    if (targetAbility === 'Tera Shell' && target.maxhp > 0 && target.hp === target.maxhp && factor >= 1) factor = 0.5;
    return {type, category, factor: factor ?? 1};
  }
  // Side panels. Every listed move with its type and factor. side 'own': your Pokémon (request index) attacks theirs;
  // side 'foe': theirs attacks yours. foeIndex: an opponent roster slot instead of their active Pokémon.
  // abilities: the abilities their Pokémon can still have, used only while its ability is not revealed. A move is
  // `uncertain` when those abilities disagree about its type or factor; it then carries the result with no ability
  // at all. Returns null when either Pokémon is missing or a calculation fails; the caller falls back to the type chart.
  // A doubles battle names their Pokémon itself (`foe`, the renderer's copy) and gives `typeOf`, which returns a move's
  // type in the format being played when that differs from Gen 9, or '' (Pokémon Champions).
  panelEntries(side, index, foeIndex, moves, abilities = [], {foe: named = null, typeOf = () => ''} = {}) {
    try {
      const own = this.panelView(index);
      const foe = named || (foeIndex ? this.battle?.farSide.pokemon?.[foeIndex - 1] : this.battle?.farSide.active[0]);
      if (!own || !foe?.speciesForme) return null;
      const known = !!(foe.ability || foe.baseAbility);
      const variants =
        known || !abilities.length ? [foe] : abilities.map(ability => Object.assign(Object.create(foe), {ability}));
      const serverFor = pokemon => ({
        speciesForme: pokemon.speciesForme,
        item: pokemon.item || '',
        ability: pokemon.ability || '',
        baseAbility: pokemon.baseAbility || '',
        moves: [],
        stats: {atk: 1, def: 1, spa: 1, spd: 1, spe: 1},
        hp: pokemon.hp,
        maxhp: pokemon.maxhp,
      });
      const effect = (pokemon, id) =>
        side === 'own'
          ? this.moveEffect(own.view, own.server, pokemon, id, typeOf(id))
          : this.moveEffect(pokemon, serverFor(pokemon), own.view, id, typeOf(id));
      return moves.map(move => {
        const results = variants.map(variant => effect(variant, move.id));
        const agree = results.every(result => result.type === results[0].type && result.factor === results[0].factor);
        const result = agree ? results[0] : effect(foe, move.id);
        return {...move, ...result, blocked: result.category === 'Status' && result.factor === 0, uncertain: !agree};
      });
    } catch {
      return null;
    }
  }
  // Doubles. Moves of one of your Pokémon into another of yours (its partner, or itself for a move like Protect),
  // both by request index. Both abilities are known, so no entry is uncertain. Returns null when a Pokémon is missing.
  allyEntries(index, partnerIndex, moves, typeOf = () => '') {
    try {
      const own = this.panelView(index),
        partner = this.panelView(partnerIndex);
      if (!own || !partner) return null;
      return moves.map(move => {
        const result = this.moveEffect(own.view, own.server, partner.view, move.id, typeOf(move.id));
        return {...move, ...result, blocked: result.category === 'Status' && result.factor === 0, uncertain: false};
      });
    } catch {
      return null;
    }
  }
  // What happened to the held item of one of your Pokémon, as the renderer saw it: the item it lost (Knock Off, a
  // berry it ate) and how it got the one it holds now ('tricked', 'stolen', 'bestowed', 'found', ...).
  ownItemState(pokemon) {
    const client = this.battle?.mySide?.pokemon?.find(p => p.ident === pokemon?.ident);
    return {previous: client?.prevItem || '', effect: client?.itemEffect || ''};
  }
  // The types your Pokémon defends with right now: its Tera type once Terastallized, otherwise what the renderer tracks
  // (form and type changes included), otherwise the species' own types.
  ownTypes(pokemon) {
    // After the battle the last request says "Terastallized" for every turn, so only the replay's own Pokémon is read.
    if (!this.finished && pokemon?.terastallized) return [pokemon.terastallized];
    const client = this.battle?.mySide?.pokemon?.find(p => p.ident === pokemon?.ident);
    const tracked = client?.getTypeList?.();
    return tracked?.length ? tracked : Dex.species.get(pokemon?.details?.split(',')[0] || '').types || [];
  }
  ownStats(index) {
    const server = this.own()?.[index - 1];
    return server?.stats ? {...server.stats} : null;
  }
  // The damage calc (views/calc.js, damage-calc.mjs; v1.82.0). One Pokémon as the battle shows it right now, as plain
  // facts for the calc. side 'own': one of yours, by its place in the request; side 'foe': one of theirs, by its
  // place in their team. null when there is no such Pokémon.
  //   name, level       the form it has now, and its level
  //   species           {types, baseStats, weightkg} of that form, from the app's own data
  //   types             the types it has now when a move or its ability changed them; [] when Terastallized (the
  //                     Tera type is `teraType`, and the calc still needs the species' own types)
  //   ability, item     their names, '' when not known or none; abilityOff: the ability is switched off (Gastro Acid)
  //   lostItem          theirs only: the battle showed it lose its item, so it holds nothing
  //   status, boosts    as the field shows them; a Pokémon on the bench has no boosts
  //   teraType          the type it has Terastallized into, or ''
  //   hp                yours: {current, max}, exact; theirs: {percent}
  //   stats             yours only: the six exact stats, hp being the full HP; null when the request has none
  //   teraOption        yours only: the type it can Terastallize into
  //   nature            theirs only: the nature an open team sheet told, or ''
  //   ident, onField, fainted
  calcMon(side, index) {
    const battle = this.battle;
    if (!battle) return null;
    const dex = battle.dex;
    const species = name => {
      const found = dex.species.get(name);
      return {types: [...found.types], baseStats: {...found.baseStats}, weightkg: found.weightkg};
    };
    const boosts = pokemon =>
      Object.fromEntries(
        ['atk', 'def', 'spa', 'spd', 'spe']
          .filter(stat => pokemon?.boosts?.[stat])
          .map(stat => [stat, pokemon.boosts[stat]]),
      );
    const nameOf = (kind, value) => (value ? dex[kind].get(value).name || '' : '');
    if (side === 'own') {
      const own = this.panelView(index);
      if (!own) return null;
      const {view, server} = own;
      const client = battle.mySide.pokemon.find(pokemon => pokemon.ident === server.ident);
      const onField = !!client && battle.mySide.active.includes(client);
      const name = String(server.details || '').split(',')[0];
      const health = this.ownHealth(server),
        shown = health.condition.match(/^(\d+)\/(\d+)/);
      const full = shown ? Number(shown[2]) : client?.maxhp > 0 && client.maxhp !== 100 ? client.maxhp : 0;
      const tera = view.terastallized || '';
      return {
        side,
        ident: server.ident,
        name,
        level: Number(String(server.details || '').match(/, L(\d+)/)?.[1] || 100),
        species: species(name),
        types: tera || !onField ? [] : client.getTypeList(),
        ability: nameOf('abilities', server.ability || server.baseAbility),
        abilityOff: onField && !!client.volatiles?.gastroacid,
        item: nameOf('items', server.item),
        status: view.status || '',
        boosts: onField ? boosts(client) : {},
        teraType: tera,
        teraOption: server.teraType || '',
        hp: shown ? {current: Number(shown[1]), max: Number(shown[2])} : {percent: health.percent},
        stats: server.stats && full ? {hp: full, ...server.stats} : null,
        onField,
        fainted: !!health.fainted,
      };
    }
    const client = battle.farSide.pokemon?.[index - 1];
    if (!client?.speciesForme) return null;
    const onField = battle.farSide.active.includes(client);
    const name = client.getSpeciesForme();
    return {
      side,
      ident: client.ident,
      name,
      level: client.level,
      species: species(name),
      types: client.terastallized ? [] : client.getTypeList(),
      ability: nameOf('abilities', client.ability || client.baseAbility),
      abilityOff: !!client.volatiles?.gastroacid,
      item: nameOf('items', client.item),
      lostItem: !client.item && !!client.prevItem,
      status: client.status || '',
      boosts: onField ? boosts(client) : {},
      teraType: client.terastallized || '',
      hp: {
        percent: client.fainted
          ? 0
          : Number.isFinite(client.hp) && client.maxhp > 0
            ? Math.max(0, Math.min(100, (client.hp / client.maxhp) * 100))
            : 100,
      },
      nature: client.nature || '',
      onField,
      fainted: !!client.fainted,
    };
  }
  // The damage calc. A form by its name, for a Pokémon that is calculated as its Mega before it Mega Evolves:
  // {types, baseStats, weightkg, ability}, the ability being the form's own.
  calcSpecies(name) {
    const found = this.battle.dex.species.get(name);
    return {
      types: [...found.types],
      baseStats: {...found.baseStats},
      weightkg: found.weightkg,
      ability: found.abilities?.['0'] || '',
    };
  }
  // The damage calc. The field as the battle shows it right now: what both sides share, and for each side its
  // screens and the abilities of its Pokémon on the field other than the one in the calc (Friend Guard, Battery).
  // ownIdent and foeIdent name the two Pokémon in the calc. `abilities` lists every known ability on the field, for
  // the ones that change every Pokémon's damage (the auras, the four Ruin abilities).
  calcField(ownIdent, foeIdent) {
    const battle = this.battle;
    const WEATHER = {
      raindance: 'Rain',
      primordialsea: 'Heavy Rain',
      sunnyday: 'Sun',
      desolateland: 'Harsh Sunshine',
      sandstorm: 'Sand',
      hail: 'Hail',
      snow: 'Snow',
      snowscape: 'Snow',
      deltastream: 'Strong Winds',
    };
    const terrain = ['Electric', 'Grassy', 'Misty', 'Psychic'].find(name => battle.hasPseudoWeather(`${name} Terrain`));
    const abilityOf = value => (value ? battle.dex.abilities.get(value).name || '' : '');
    const mine = (this.own() || [])
      .filter(server => this.ownActive(server))
      .map(server => ({ident: server.ident, ability: abilityOf(server.ability || server.baseAbility)}));
    const theirs = (battle.farSide.active || [])
      .filter(pokemon => pokemon && !pokemon.fainted)
      .map(pokemon => ({ident: pokemon.ident, ability: abilityOf(pokemon.ability || pokemon.baseAbility)}));
    const side = (showdownSide, standing, subject) => ({
      reflect: !!showdownSide?.sideConditions?.reflect,
      lightScreen: !!showdownSide?.sideConditions?.lightscreen,
      auroraVeil: !!showdownSide?.sideConditions?.auroraveil,
      tailwind: !!showdownSide?.sideConditions?.tailwind,
      allyAbilities: standing.filter(found => found.ident !== subject && found.ability).map(found => found.ability),
    });
    return {
      doubles: battle.gameType === 'doubles',
      weather: WEATHER[battle.weather] || '',
      terrain: terrain || '',
      gravity: battle.hasPseudoWeather('Gravity'),
      magicRoom: battle.hasPseudoWeather('Magic Room'),
      wonderRoom: battle.hasPseudoWeather('Wonder Room'),
      abilities: [...mine, ...theirs].map(found => found.ability).filter(Boolean),
      own: side(battle.mySide, mine, ownIdent),
      foe: side(battle.farSide, theirs, foeIdent),
      // How many Pokémon stand on each side, for a move that hits several of them.
      standing: {own: mine.length, foe: theirs.length},
    };
  }
  replay() {
    if (this.battle) {
      this.rememberEnd();
      this.battle.seekTurn(0);
      this.battle.play();
      this.followAnimations();
    }
  }
  // True once the renderer has shown everything in the log: the live battle is caught up, or a replay has reached its last step.
  get atEnd() {
    return !this.battle || this.battle.atQueueEnd;
  }
  // Play on from wherever the replay is paused.
  play() {
    if (this.battle) {
      this.battle.play();
      this.followAnimations();
    }
  }
  // True while a replay is running by itself: the battle has ended, the field is behind the end, and it is not paused.
  get replayRunning() {
    return this.replaying && !this.battle.paused;
  }
  // Hold the replay where it is. play() carries on from there.
  pause() {
    if (this.battle) {
      this.battle.pause();
      this.onUpdate();
    }
  }
  // End-of-battle controls: jump to a turn and hold there.
  get turn() {
    return this.battle?.turn ?? 0;
  }
  // Turn 0 is the pre-battle state; paused there, Showdown shows its own Play overlay. Paused seeks stop at turn 1.
  seekTurn(turn) {
    if (this.battle) {
      this.rememberEnd();
      this.battle.seekTurn(Math.max(1, turn));
      this.battle.pause();
      this.followAnimations();
      this.onUpdate();
    }
  }
  icon(name) {
    return Dex.getPokemonIcon(name);
  }
}
