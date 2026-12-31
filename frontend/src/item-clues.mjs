// What the battle's lines say about the item of each of their Pokémon without naming it (v1.70.0; Martin, 2026-12-18:
// "infer items from move selections. specifically to infer whether or not enemy has a choice item. so if they use
// different moves they dont ahve choice item"). Showdown's log names most items when they act. These rules are for
// the ones that stay silent. Each rule was read in Showdown's code (data/items.ts, data/conditions.ts, data/moves.ts,
// sim/battle-actions.ts at commit 71f3f31) and run against its simulator in thousands of random battles.
//
// A clue is {item, has, unless}:
//   item    the item's id ("choicescarf")
//   has     true: the Pokémon holds it. false: it does not.
//   unless  ids of abilities that explain the same lines without the item. The clue counts only for a Pokémon that
//           cannot have one of them (narrowSets in possible-sets.mjs decides that).
//
// The rules, and the line each is read from:
//   no Choice item     It chose two different moves in one stay on the field. A Choice item lets its holder choose only
//                      the move it used first (choicelock in data/conditions.ts).
//   no Assault Vest    It chose a status move. An Assault Vest lets its holder choose none (onDisableMove).
//   no Leftovers       A turn ended with it below full HP and no heal from an item came. Black Sludge heals a Poison
//                      type the same way, so it is ruled out for one too. Heal Block stops the heal.
//   no Life Orb        Its attack did damage to your Pokémon and cost it no HP. Sheer Force and Magic Guard take none.
//   no Rocky Helmet    Your contact move did damage to it and cost your Pokémon no HP.
//   Heavy-Duty Boots   It came in onto Stealth Rock, or onto Spikes while standing on the ground, and took no damage.
//                      Magic Guard takes none either. Toxic Spikes and Sticky Web are not read: too much else explains them.
//   no Air Balloon     It came in and no line said that it floats on its balloon. An Air Balloon is announced the moment
//                      its holder comes in (onStart of airballoon in data/items.ts), unless Gravity is up. So a
//                      Pokémon that can hold only a balloon or one other item shows the other item as soon as it has
//                      come in (v1.105.0; Martin, 2026-12-30: "It can only ahve 2 items life orb and balloon. So
//                      since ballon didnt pop it must have life orb. Do we identify like that today?"). The line is
//                      looked for until the next move or the next turn starts, because two Pokémon that come in
//                      together write both of their switch lines first and their announcements after them.
//   Choice Scarf       It moved first in a turn where both chose a move of the same priority, and your Pokémon was faster
//                      than it can be without a Scarf. The caller gives the two Speeds (`speeds`).
//
// What holds for every rule:
//   Klutz switches an item off, so every clue carries it in `unless`. Magic Room does the same: no rule reads a line
//   while it is up.
//   A move the Pokémon did not choose is not read as its choice: one that carries "[from]" was called by another move
//   or by an ability (Sleep Talk, Dancer, Magic Bounce, Instruct). Struggle is not a choice either.
//   When the log shows the Pokémon's item change (Trick, Knock Off, a berry it ate), its clues are dropped: from then
//   on the item is known, or known to be gone, and the item row says so.
//   Illusion: a disguised Zoroark writes its lines under the name of the Pokémon it looks like, and nothing tells them
//   apart until the Illusion ends. When it ends, every clue of the Pokémon it looked like is dropped, and none is kept
//   for that Pokémon until their Zoroark has fainted. Before the Illusion ends for the first time, a clue can be wrong
//   in this one way, as an item or a move the log names can be.
import {Dex} from '@pkmn/dex';

const id = value =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const CHOICE_ITEMS = ['choiceband', 'choicescarf', 'choicespecs'];
// Moves that replace themselves in the moveset when they work, which ends a Choice lock on them.
const REPLACED_MOVES = new Set(['transform', 'mimic', 'sketch']);
// Lines that end the part of the log one move or one switch wrote.
const ACTIONS = new Set(['move', 'switch', 'drag', 'cant', 'turn', 'upkeep', 'win', 'tie', '']);
// What sets the turn order apart from Speed and is announced before the move.
const ORDER_CHANGERS = /^(item: Quick Claw|ability: Quick Draw|Custap Berry|item: Custap Berry)$/;

const parse = line => {
  const parts = String(line).split('|');
  const who = parts[2] || '';
  const position = who.match(/^(p\d[a-z]): /)?.[1] || '';
  return {
    type: parts[1] || '',
    parts,
    position,
    side: position.slice(0, 2),
    ident: position ? `${position.slice(0, 2)}: ${who.slice(who.indexOf(': ') + 2)}` : '',
    from: (String(line).match(/\|\[from\] ?([^|]*)/)?.[1] || '').trim(),
  };
};
// "73/100", "250/301 par", "0 fnt" -> the part of full HP that is left, from 0 to 1; null when the text has no HP.
const health = text => {
  if (/^0 fnt/.test(text || '')) return 0;
  const found = String(text || '').match(/^(\d+)\/(\d+)/);
  return found ? Number(found[1]) / Number(found[2]) : null;
};

// lines   the battle's lines played so far, as the server sent them ("|move|p2a: Gengar|Shadow Ball|p1a: Blissey")
// theirs  their side's id, "p1" or "p2"
// own     ident ("p1: Blissey") -> {ability, item} of your Pokémon as the latest request has them, or null
// speeds  index of one of their move lines -> {own, theirs, trickRoom}: your Pokémon's Speed and the highest Speed
//         theirs can have without a Choice Scarf, both as they stood when that line was played; or null
// Returns a Map: ident of one of their Pokémon ("p2: Gengar") -> its clues.
export function itemClues(lines, {theirs = 'p2', own = () => null, speeds = () => null} = {}) {
  const clues = new Map(); // ident -> [{item, has, unless}]
  const active = {}; // position -> {ident, species, hp, chosen: Set, healBlock}
  // Illusion: the Pokémon their Zoroark has been seen disguised as, by ident, with Zoroark's own ident. While that
  // Zoroark lives, any stay of the Pokémon it looks like can be Zoroark's, so no clue is kept for it.
  const disguises = new Map();
  const hazards = {}; // side -> Set of hazard ids
  const tera = new Map(); // ident -> the type it Terastallized into
  const everHeld = new Map(); // ident of your Pokémon -> ids of items the log has shown it hold
  let magicRoom = false;
  let gravity = false;
  // This turn, for the Choice Scarf rule: the index of their move line when it was the turn's first action.
  let turn = null;

  const add = (holder, item, has, unless) => {
    if (disguises.has(holder.ident)) return;
    const list = clues.get(holder.ident) || [];
    if (list.some(clue => clue.item === item && clue.has === has)) return;
    list.push({item, has, unless: ['klutz', ...unless]});
    clues.set(holder.ident, list);
  };
  const ownFacts = ident => {
    const facts = own(ident);
    if (!facts) return null;
    return {ability: id(facts.ability), items: new Set([id(facts.item), ...(everHeld.get(ident) || [])])};
  };
  // The lines one move or one switch wrote: from the line after `at` up to the next action.
  const span = at => {
    const found = [];
    for (let next = at + 1; next < lines.length; next++) {
      const line = parse(lines[next]);
      if (ACTIONS.has(line.type)) {
        // The battle ended here: what would have come next never happened (a Pokémon that came in onto Stealth Rock
        // as the other side's last one fainted took no damage, in a simulated battle).
        const over = ['win', 'tie'].includes(line.type === '' ? parse(lines[next + 1] || '').type : line.type);
        return {found, end: line, complete: !over};
      }
      found.push(line);
    }
    // The lines after this one have not all been played yet: nothing can be said to be missing.
    return {found, end: null, complete: false};
  };
  const types = holder =>
    tera.has(holder.ident) ? [tera.get(holder.ident)] : Dex.species.get(holder.species).types || [];

  for (const [at, raw] of lines.entries()) {
    const line = parse(raw);
    const {type, parts, position, side} = line;
    const holder = active[position];

    // Air Balloon: the next move, or the next turn, starts. Every Pokémon of theirs that came in since has written
    // what it writes as it comes in, so one with no balloon line holds no balloon.
    if (type === 'move' || type === 'cant' || type === 'turn')
      for (const standing of Object.values(active)) {
        if (standing.balloon && !standing.fainted) add(standing, 'airballoon', false, []);
        standing.balloon = false;
      }

    if (type === 'turn') turn = {first: true, theirMove: null};
    else if (type === '-fieldstart' && id(parts[2]).endsWith('magicroom')) magicRoom = true;
    else if (type === '-fieldend' && id(parts[2]).endsWith('magicroom')) magicRoom = false;
    else if (type === '-fieldstart' && id(parts[2]).endsWith('gravity')) gravity = true;
    else if (type === '-fieldend' && id(parts[2]).endsWith('gravity')) gravity = false;
    else if (type === '-sidestart' || type === '-sideend') {
      const where = (parts[2] || '').slice(0, 2),
        hazard = id((parts[3] || '').replace(/^move: /, ''));
      hazards[where] ||= new Set();
      if (type === '-sidestart') hazards[where].add(hazard);
      else hazards[where].delete(hazard);
    } else if (type === '-swapsideconditions') {
      [hazards.p1, hazards.p2] = [hazards.p2, hazards.p1];
    } else if (type === '-terastallize' && line.ident) tera.set(line.ident, parts[3] || '');
    else if (type === 'faint' && holder) {
      holder.fainted = true;
      // Their Zoroark is gone: the Pokémon it looked like is itself from now on.
      for (const [disguise, zoroark] of disguises) if (zoroark === holder.ident) disguises.delete(disguise);
    }
    // A Choice lock ends when its move leaves the moveset: a Scarf Ditto that used Transform chooses freely afterwards.
    else if (type === '-transform' && holder) holder.chosen = new Set();
    else if (type === '-start' && holder && id(parts[3]).endsWith('healblock')) holder.healBlock = true;
    else if (type === '-end' && holder && id(parts[3]).endsWith('healblock')) holder.healBlock = false;

    if ((type === '-damage' || type === '-heal' || type === '-sethp') && holder) {
      const left = health(parts[3]);
      if (left !== null) {
        holder.hp = left;
        if (left >= 1) holder.fullThisBlock = true;
      }
    }

    // An item changed hands or went away: the log now says what the Pokémon holds.
    if (type === '-item' || type === '-enditem') {
      // A stolen item's line names the thief first and the Pokémon it was taken from after "[of]".
      const victim = String(raw).match(/\|\[of\] (p\d)[a-z]: ([^|]*)/);
      if (victim && victim[1] === theirs) clues.delete(`${victim[1]}: ${victim[2]}`);
      if (side === theirs) {
        clues.delete(line.ident);
        if (holder) {
          holder.balloon = false;
          holder.chosen = new Set();
          // It chose this turn's move before it held the new item (Pickpocket handed a Weavile an Assault Vest, and it
          // went on to use Swords Dance), so that move says nothing about the item.
          holder.newItem = true;
        }
      } else if (line.ident) {
        const held = everHeld.get(line.ident) || new Set();
        held.add(id(parts[3]));
        everHeld.set(line.ident, held);
      }
    }

    if (type === 'replace' && holder) {
      // The Illusion ended: this stay's lines were Zoroark's, and so may any earlier stay of the same Pokémon have been.
      if (side === theirs) {
        clues.delete(holder.ident);
        disguises.set(holder.ident, line.ident);
      }
      active[position] = {
        ...holder,
        ident: line.ident,
        species: (parts[3] || '').split(',')[0],
        chosen: new Set(),
        balloon: false,
      };
    }

    if (type === 'switch' || type === 'drag') {
      if (turn) turn.first = false;
      const left = health(parts[4]);
      const arrived = {
        ident: line.ident,
        species: (parts[3] || '').split(',')[0],
        hp: left === null ? 1 : left,
        chosen: new Set(),
        healBlock: false,
        fainted: false,
        fullThisBlock: false,
        // An Air Balloon is announced as its holder comes in, unless Gravity or Magic Room is up.
        balloon: side === theirs && !magicRoom && !gravity,
      };
      active[position] = arrived;
      // Heavy-Duty Boots: it came in onto hazards that hurt it, and no hazard line follows.
      if (side === theirs && !magicRoom) {
        const laid = hazards[side] || new Set();
        const grounded = !types(arrived).includes('Flying');
        const hurts = laid.has('stealthrock') || (laid.has('spikes') && grounded);
        if (hurts) {
          const after = span(at);
          const hit = after.found.some(
            next => next.type === '-damage' && next.position === position && /^(Stealth Rock|Spikes)$/.test(next.from),
          );
          // Another Pokémon in this place before the lines end (a second switch) means the lines are not this one's alone.
          const alone = after.complete && !['switch', 'drag'].includes(after.end.type);
          const changed = after.found.some(
            next => ['-item', '-enditem', 'replace'].includes(next.type) && next.position === position,
          );
          if (!hit && alone && !changed)
            add(arrived, 'heavydutyboots', true, laid.has('stealthrock') ? ['magicguard'] : ['magicguard', 'levitate']);
        }
      }
    }

    if (type === '-activate' || type === '-enditem') {
      if (turn && side === theirs && ORDER_CHANGERS.test(parts[3] || '')) turn.first = false;
    }
    if (type === 'cant' && turn) turn.first = false;

    if (type === 'move' && holder) {
      const move = Dex.moves.get(parts[3]);
      const after = span(at);
      // A Choice-locked Pokémon made to use another move (Dancer) writes the move's line and fails: "[still]", then a
      // bare "-fail". That line is not a choice, and neither is any other move that failed this way (Sucker Punch).
      const failed = /\|\[still\]/.test(raw) && String(lines[at + 1] || '') === `|-fail|${parts[2]}`;
      const chosen = (!line.from || line.from.toLowerCase() === 'lockedmove') && move.id !== 'struggle' && !failed;
      const direct = target =>
        after.found.some(next => next.type === '-damage' && next.position === target && !next.from);
      const fainted = target => after.found.some(next => next.type === 'faint' && next.position === target);
      const other = Object.keys(active).find(place => place.slice(0, 2) !== side);

      if (side === theirs) {
        if (chosen && !magicRoom && !holder.newItem) {
          if (!REPLACED_MOVES.has(move.id)) holder.chosen.add(move.id);
          if (holder.chosen.size > 1) for (const item of CHOICE_ITEMS) add(holder, item, false, []);
          if (move.category === 'Status' && move.id !== 'mefirst') add(holder, 'assaultvest', false, []);
        }
        // Life Orb: its recoil comes right after the attack's damage, unless the attacker is forced out (Red Card).
        if (
          !magicRoom &&
          move.category !== 'Status' &&
          after.complete &&
          other &&
          direct(other) &&
          !fainted(position) &&
          !(after.end.type === 'drag' && after.end.position === position) &&
          !after.found.some(next => next.type === '-damage' && next.position === position && /Life Orb/.test(next.from))
        )
          add(holder, 'lifeorb', false, ['magicguard', 'sheerforce']);
        // Choice Scarf: the turn's first action is a move they chose.
        if (turn?.first && chosen) turn.theirMove = {at, move, holder, position};
        if (turn) turn.first = false;
      } else {
        // Rocky Helmet: your contact move hurt their Pokémon itself, and your Pokémon lost nothing to a helmet.
        const facts = ownFacts(line.ident);
        const target = active[other];
        if (
          !magicRoom &&
          facts &&
          target &&
          move.flags?.contact &&
          move.id !== 'shellsidearm' &&
          after.complete &&
          direct(other) &&
          !fainted(other) &&
          !fainted(position) &&
          !['longreach', 'magicguard'].includes(facts.ability) &&
          !facts.items.has('protectivepads') &&
          !(move.flags.punch && facts.items.has('punchingglove')) &&
          !after.found.some(
            next => next.type === '-damage' && next.position === position && /Rocky Helmet/.test(next.from),
          )
        )
          add(target, 'rockyhelmet', false, []);
        // Choice Scarf: your Pokémon chose a move too, later in the same turn, of the same priority.
        const first = turn?.theirMove;
        const speed = first ? speeds(first.at) : null;
        if (
          first &&
          chosen &&
          speed &&
          facts &&
          !magicRoom &&
          active[first.position] === first.holder &&
          first.move.priority === move.priority &&
          first.move.id !== 'grassyglide' &&
          move.id !== 'grassyglide' &&
          !['stall', 'myceliummight', 'prankster', 'galewings', 'triage', 'quickdraw'].includes(facts.ability) &&
          !facts.items.has('laggingtail') &&
          !facts.items.has('fullincense') &&
          !facts.items.has('quickclaw') &&
          !facts.items.has('custapberry') &&
          !speed.trickRoom &&
          speed.own > speed.theirs
        )
          add(first.holder, 'choicescarf', true, [
            ...(first.move.category === 'Status' ? ['prankster'] : []),
            ...(first.move.type === 'Flying' ? ['galewings'] : []),
            ...(first.move.flags?.heal ? ['triage'] : []),
          ]);
        if (turn) {
          turn.first = false;
          turn.theirMove = null;
        }
      }
    }

    // The end of a turn: Leftovers would have healed every Pokémon that was below full HP.
    if (type === '' && parse(lines[at + 1] || '').type !== 't:') {
      for (const standing of Object.values(active)) {
        standing.blockStart = standing.hp;
        standing.fullThisBlock = standing.hp >= 1;
        // Heal Block can end later in the same end of turn than Leftovers would have healed.
        standing.blockedThisBlock = standing.healBlock;
        standing.inBlock = true;
      }
    }
    if (type === 'upkeep') {
      for (const [place, standing] of Object.entries(active)) {
        const inBlock = standing.inBlock;
        standing.inBlock = false;
        if (place.slice(0, 2) !== theirs || !inBlock || magicRoom) continue;
        if (standing.fainted || standing.healBlock || standing.blockedThisBlock || standing.fullThisBlock) continue;
        const healed = (() => {
          for (let back = at - 1; back >= 0; back--) {
            const before = parse(lines[back]);
            if (before.type === '') return false;
            if (before.type === '-heal' && before.position === place && /^item: /.test(before.from)) return true;
          }
          return false;
        })();
        if (healed) continue;
        add(standing, 'leftovers', false, []);
        if (types(standing).includes('Poison')) add(standing, 'blacksludge', false, []);
      }
    }
    if (type === 'turn')
      for (const standing of Object.values(active)) {
        standing.inBlock = false;
        standing.newItem = false;
      }
  }
  return clues;
}
