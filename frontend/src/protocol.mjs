import {RANDOM, VGC, VGC_BO3, formatOf} from './formats.mjs';

export const toID = value =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
// The format a battle room belongs to, read from the room's own id ("battle-FORMAT-NUMBER").
export const roomFormat = value => String(value || '').match(/^battle-([a-z0-9]+)-[a-z0-9-]+$/)?.[1] || '';
// The formats and what recognises each are in formats.mjs. These ask it about an id or about a battle room.
// A Pokémon Champions VGC regulation, such as gen9championsvgc2026regmc.
export const isVgcFormat = id => VGC.matches(id);
// The same regulation's best-of-three format, such as gen9championsvgc2026regmdbo3.
export const isVgcBo3Format = id => VGC_BO3.matches(id);
// A team the account uploaded for either kind of VGC format can be played in both.
export const isVgcTeamFormat = id => VGC.matches(id) || VGC_BO3.matches(id);
// The room of a best-of-three series, "game-bestof3-FORMATID-NUMBER" (server/rooms.ts), in a format this app plays as
// a series. Each game of the series is an ordinary battle room. seriesFormat is that room's format id, or ''.
export const seriesFormat = value => {
  const id = String(value || '').match(/^game-bestof\d+-([a-z0-9]+)-[a-z0-9-]+$/)?.[1] || '';
  return formatOf(id)?.series ? id : '';
};
export const isSeriesRoom = value => !!seriesFormat(value);
// Whether a battle room is one game of a series.
export const isSeriesGameRoom = value => !!formatOf(roomFormat(value))?.series;
// This app plays Gen 9 Random Battle (singles) and the Champions VGC regulations (doubles), best-of-three included.
export const isBattleRoom = value => !!formatOf(roomFormat(value));
export const isRandomRoom = value => formatOf(roomFormat(value)) === RANDOM;
export const isDoublesRoom = value => !!formatOf(roomFormat(value))?.doubles;
// Whether the battle of this room has a total clock beside the turn's clock (the fact `totalClock` in formats.mjs).
export const hasTotalClock = value => !!formatOf(roomFormat(value))?.totalClock;

// A user as the server writes one in chat and private messages: a rank character (or a space), the name, and
// sometimes "@" with a status after it. This returns the name alone.
export const userName = identity => {
  const name = String(identity ?? '').slice(1);
  const at = name.indexOf('@');
  return at < 0 ? name : name.slice(0, at);
};

export function parsePacket(packet) {
  const lines = String(packet).split('\n');
  const room = lines[0]?.startsWith('>') ? lines.shift().slice(1) : '';
  return {room, lines: lines.filter(Boolean)};
}

export function splitLine(line) {
  const index = line.indexOf('|', 1);
  return index < 0 ? [line.slice(1), ''] : [line.slice(1, index), line.slice(index + 1)];
}

export function availableChoices(request) {
  if (!request || request.wait || request.teamPreview) return {moves: [], switches: [], tera: false};
  const active = request.active?.[0];
  const team = request.side?.pokemon || [];
  const reviving = team.some(p => p.reviving);
  return {
    moves: request.forceSwitch
      ? []
      : (active?.moves || []).map((move, i) => ({
          ...move,
          index: i + 1,
          enabled: !move.disabled,
        })),
    switches: team.map((pokemon, i) => ({
      ...pokemon,
      index: i + 1,
      enabled:
        !active?.trapped &&
        (reviving ? /fnt/.test(pokemon.condition) : !pokemon.active && !/fnt/.test(pokemon.condition)),
    })),
    tera: !request.forceSwitch && !!active?.canTerastallize,
  };
}

export function choiceCommand(request, kind, index, tera = false) {
  const choices = availableChoices(request);
  const allowed = kind === 'move' ? choices.moves : kind === 'switch' ? choices.switches : [];
  if (!Number.isInteger(index) || !allowed.some(c => c.index === index && c.enabled)) {
    throw new Error('That choice is no longer available.');
  }
  if (tera && (kind !== 'move' || !choices.tera)) throw new Error('Terastallizing is unavailable.');
  if (!Number.isSafeInteger(request.rqid)) throw new Error('Waiting for a fresh server request.');
  return `/choose ${kind} ${index}${tera ? ' terastallize' : ''}|${request.rqid}`;
}

// Feed only simulator events to the renderer. Never render room chat or server HTML.
// showteam (v1.72.0) is one side's open team sheet in a VGC battle: a packed team, which Showdown's own client code
// reads to put each Pokémon's item, ability, moves and nature on that side's Pokémon.
const rendererEvents = new Set(
  'player teamsize gametype gen tier rated rule clearpoke poke showteam teampreview start turn switch drag replace swap detailschange move cant faint win tie upkeep done seed t:'.split(
    ' ',
  ),
);
export const isBattleEvent = line => {
  const [type] = splitLine(line);
  return rendererEvents.has(type) || /^-[a-zA-Z]/.test(type);
};
