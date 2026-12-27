// Reading the VGC format and the account's uploaded teams from messages the server sends to our app.
// Nothing here draws server HTML: the pages are read as text and only names and team text are kept.
import {toID, isVgcFormat, isVgcBo3Format} from './protocol.mjs';

// The server lists its formats once, right after the connection opens:
//   |formats|,1|S/V Singles|[Gen 9] Random Battle,4f|…|,1|Champions|…|[Gen 9 Champions] VGC 2026 Reg M-C,5e|…
// A part that starts with a comma opens a section, and the part after it is the section's name. Every other part
// is a format's name, a comma, and a number in base 16. In that number 1 means the server makes the team itself
// and 2 means the format can be searched for on the ladder (rooms.ts, where the server builds this list).
// The VGC format this app plays is the first Champions VGC regulation in that list that can be searched for. The
// server lists the current regulation first, so a new regulation is picked up without a new version of this app.
// `wanted` says which kind of format is looked for: a VGC regulation, or (pickVgcBo3Format) its best-of-three.
export function pickVgcFormat(value, wanted = isVgcFormat) {
  const parts = String(value || '').split('|');
  for (let at = 0; at < parts.length; at++) {
    if (parts[at].startsWith(',')) {
      at++;
      continue;
    }
    const comma = parts[at].lastIndexOf(',');
    if (comma < 1) continue;
    const name = parts[at].slice(0, comma),
      code = parseInt(parts[at].slice(comma + 1), 16) || 0;
    if (wanted(toID(name)) && code & 2 && !(code & 1)) return {id: toID(name), name};
  }
  return null;
}
// Every format the server lists, by its id, with the server's own name for it: {gen9ou: '[Gen 9] OU', …}. The value is
// the |formats| line read above: a part that starts with "," opens a section and the next part is the section's name;
// every other part is "NAME,CODE".
export function formatNames(value) {
  const names = {},
    parts = String(value || '').split('|');
  for (let at = 0; at < parts.length; at++) {
    if (parts[at].startsWith(',')) {
      at++;
      continue;
    }
    const comma = parts[at].lastIndexOf(',');
    if (comma > 0) names[toID(parts[at].slice(0, comma))] = parts[at].slice(0, comma);
  }
  return names;
}
// The best-of-three format this app plays: the first Champions VGC best-of-three in the server's list that can be
// searched for, picked the same way (v1.73.0). null when the server lists none.
export const pickVgcBo3Format = value => pickVgcFormat(value, isVgcBo3Format);
// "[Gen 9 Champions] VGC 2026 Reg M-C" reads "VGC Reg M-C" on a button.
// The best-of-three format, "[Gen 9 Champions] VGC 2026 Reg M-C (Bo3)", reads "VGC Reg M-C Bo3".
export const shortFormatName = name => {
  const reg = String(name || '').match(/Reg(?:ulation)? ([A-Za-z-]+)/),
    series = /\(Bo3\)/i.test(String(name || '')) ? ' Bo3' : '';
  return reg ? `VGC Reg ${reg[1]}${series}` : `VGC${series}`;
};

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»'};
const decode = text =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) =>
    code[0] === '#'
      ? String.fromCodePoint(/^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
      : (ENTITIES[code.toLowerCase()] ?? whole),
  );
const plain = html => decode(html.replace(/<[^>]*>/g, ''));

// The page "view-teams-all" lists the account's uploaded teams, newest first (server/chat-plugins/teams.ts, preview()).
// Each team is: <strong>TITLE (Private)</strong> … <small>Format: FORMAT NAME</small> … href="/view-team-ID-PASSWORD",
// and inside that link one <psicon pokemon="NAME" /> for each of the team's Pokémon, which `pokemon` keeps.
// The password of a private team is not kept: the owner reads a private team by its number alone.
export function parseTeamList(html) {
  const teams = [];
  for (const piece of String(html || '')
    .split('<hr />')
    .slice(1)) {
    const title = piece.match(/<strong>([\s\S]*?)<\/strong>/),
      format = piece.match(/<small>Format: ([\s\S]*?)<\/small>/),
      id = piece.match(/href="\/view-team-(\d+)/);
    if (!title || !format || !id) continue;
    teams.push({
      id: Number(id[1]),
      title: plain(title[1])
        .replace(/ \(Private\)$/, '')
        .trim(),
      format: toID(plain(format[1])),
      formatName: plain(format[1]).trim(),
      pokemon: [...piece.matchAll(/<psicon pokemon="([^"]*)"/g)].map(found => decode(found[1]).trim()).filter(Boolean),
    });
  }
  return teams;
}
// The page "view-team-ID" shows one team (renderTeam()): the same heading as in the list, then one block per Pokémon,
// with <hr /> between blocks and <br /> between lines. Without the icons a block is the teambuilder's own export text:
//   Greninja @ Focus Sash / Ability: Protean / Level: 50 / EVs: 2 HP / 32 SpA / 32 Spe / Timid Nature / - Round …
// Returns {title, format, text}; text is empty when the page holds no team (an error page, for example).
export function parseTeamPage(html) {
  const [head, ...blocks] = String(html || '').split('<hr />');
  const title = head.match(/<strong>([\s\S]*?)<\/strong>/),
    format = head.match(/<small>Format: ([\s\S]*?)<\/small>/);
  const sets = blocks
    .map(block =>
      plain(block.replace(/<br\s*\/?>/g, '\n'))
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .join('\n'),
    )
    .filter(Boolean);
  return {
    title: title
      ? plain(title[1])
          .replace(/ \(Private\)$/, '')
          .trim()
      : '',
    format: format ? toID(plain(format[1])) : '',
    text: title && format ? sets.join('\n\n') : '',
    error:
      title && format
        ? ''
        : plain(String(html || '').replace(/<br\s*\/?>/g, ' '))
            .trim()
            .slice(0, 200),
  };
}
// A team's export text becomes one entry per Pokémon, for the view that shows a team. The first line of a block is
//   Species @ Item        or        Nickname (Species) (F) @ Item
// and the lines after it are "Ability: …", "EVs: …", "Timid Nature" and one "- Move" per move.
export function parseSets(text) {
  return String(text || '')
    .split(/\n\s*\n/)
    .map(block =>
      block
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean),
    )
    .filter(lines => lines.length)
    .map(([first, ...rest]) => {
      const [left, item = ''] = first.split(' @ ');
      const named = left.replace(/ \((?:M|F)\)$/, '').trim();
      const value = label =>
        rest
          .find(line => line.startsWith(`${label}: `))
          ?.slice(label.length + 2)
          .trim() || '';
      return {
        species: named.match(/\(([^()]+)\)$/)?.[1].trim() || named,
        item: item.trim(),
        ability: value('Ability'),
        spread: value('EVs'),
        nature: rest.find(line => / Nature$/.test(line))?.replace(/ Nature$/, '') || '',
        moves: rest.filter(line => line.startsWith('- ')).map(line => line.slice(2).trim()),
      };
    });
}
// The natures of the team the app last sent for a VGC battle, kept in this browser so a reload during the battle
// still has them. The server's request tells your stats, item, ability and moves, and never your nature.
//   rememberNatures(storage, text)  keeps [species, nature] for each Pokémon of a team's export text
//   sentNatures(storage)            reads them back; [] when nothing is kept
export const NATURES_KEY = 'ps-mve-vgc-natures';
export function rememberNatures(storage, text) {
  storage.setItem(
    NATURES_KEY,
    JSON.stringify(
      parseSets(text)
        .filter(set => set.species && set.nature)
        .map(set => [set.species, set.nature]),
    ),
  );
}
export function sentNatures(storage) {
  try {
    const kept = JSON.parse(storage.getItem(NATURES_KEY));
    return Array.isArray(kept) ? kept.filter(entry => Array.isArray(entry) && entry.length === 2) : [];
  } catch {
    return [];
  }
}
// "Your team was rejected for the following reasons:||||- REASON||- REASON" becomes its list of reasons.
export function teamProblems(popup) {
  if (!/^Your team was rejected/.test(popup || '')) return null;
  return popup
    .split('||')
    .slice(1)
    .map(line => line.replace(/^- /, '').trim())
    .filter(Boolean);
}

// The order of the VGC team list (v1.67.0; Martin, 2026-12-14: "Relist it in terms of most recently used. Most recently
// used at top, least recently used at bottom"). A team is used when it is marked with A as the team the battles
// use. `used` holds, for a team's number, the time it was last marked. The team that is marked now and has no time,
// because it was marked before v1.67.0, stands after the teams with a time and before the rest. Teams that were
// never marked stand last, in alphabetical order whatever the case of the letters, with numbers in their order
// ("Team 2" before "Team 10").
const byName = new Intl.Collator('en', {sensitivity: 'base', numeric: true});
export function teamsByLastUse(teams, used = {}, chosenId = null) {
  const time = team => {
    const marked = Number(used?.[team.id]);
    return Number.isFinite(marked) && marked > 0 ? marked : team.id === chosenId ? 0.5 : 0;
  };
  return [...teams].sort((first, second) => time(second) - time(first) || byName.compare(first.title, second.title));
}

// What a team's button says about when the team was last used (Martin, 2026-12-14: "mark the buttons containing team
// name with the date they were last used on far right too"): the day, like "Dec 14", with the year when it is not
// this year, and "Never" for a team that was never marked. `time` and `now` are times in milliseconds.
export function lastUsedLabel(time, now = Date.now()) {
  if (!Number.isFinite(time) || time <= 0) return 'Never';
  const used = new Date(time),
    sameYear = used.getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : {year: 'numeric'}),
  }).format(used);
}
