// Reading the VGC format and the account's uploaded teams from messages the server sends to our app.
// Nothing here draws server HTML: the pages are read as text and only names and team text are kept.
import {toID, isVgcFormat} from './protocol.mjs';

// The server lists its formats once, right after the connection opens:
//   |formats|,1|S/V Singles|[Gen 9] Random Battle,4f|…|,1|Champions|…|[Gen 9 Champions] VGC 2026 Reg M-C,5e|…
// A part that starts with a comma opens a section, and the part after it is the section's name. Every other part
// is a format's name, a comma, and a number in base 16. In that number 1 means the server makes the team itself
// and 2 means the format can be searched for on the ladder (rooms.ts, where the server builds this list).
// The VGC format this app plays is the first Champions VGC regulation in that list that can be searched for. The
// server lists the current regulation first, so a new regulation is picked up without a new version of this app.
export function pickVgcFormat(value) {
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
    if (isVgcFormat(toID(name)) && code & 2 && !(code & 1)) return {id: toID(name), name};
  }
  return null;
}
// "[Gen 9 Champions] VGC 2026 Reg M-C" reads "VGC Reg M-C" on a button.
export const shortFormatName = name => {
  const reg = String(name || '').match(/Reg(?:ulation)? ([A-Za-z-]+)/);
  return reg ? `VGC Reg ${reg[1]}` : 'VGC';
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
// Each team is: <strong>TITLE (Private)</strong> … <small>Format: FORMAT NAME</small> … href="/view-team-ID-PASSWORD".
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
// "Your team was rejected for the following reasons:||||- REASON||- REASON" becomes its list of reasons.
export function teamProblems(popup) {
  if (!/^Your team was rejected/.test(popup || '')) return null;
  return popup
    .split('||')
    .slice(1)
    .map(line => line.replace(/^- /, '').trim())
    .filter(Boolean);
}
