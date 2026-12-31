// The offline preview, which is the app's own page with its test battle, at three screen sizes at the same time: the field,
// the move row and team rows, the Select menu and its views, the Start menu, the Pokémon pages and the move pages.
import {
  base,
  engineName,
  openPage,
  appVersion,
  check,
  settled,
  rowCentered,
  startLayout,
  fit,
  height,
  flip,
  pad,
  gamepad,
  ASSETS_BASE,
} from './support.mjs';

export default async function () {
  // The three screen sizes run at the same time, each in its own page, so the block takes as long as one size.
  await Promise.all(
    [
      {width: 1024, height: 650},
      {width: 1180, height: 700},
      {width: 1024, height: 540},
    ].map(async viewport => {
      const page = await openPage({viewport, hasTouch: true, isMobile: true});
      await gamepad(page);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base);
      await page.waitForSelector('#switch-1');
      // Side panels (v1.71.0): the names, then one row per multiplier and type, then the status moves, then the item and the
      // Tera type in one row, then the Speed row.
      await page.waitForFunction(
        () =>
          document.querySelectorAll('#matchup-foe .move-line').length > 1 &&
          [...document.querySelectorAll('.matchup img')].every(image => image.complete),
      );
      const panelState = () =>
        page.evaluate(() =>
          Object.fromEntries(
            ['own', 'foe'].map(side => {
              const panel = document.querySelector(`#matchup-${side}`),
                list = panel.querySelector('.matchup-moves');
              const spot = el => {
                const box = el.getBoundingClientRect();
                return [box.left, box.top, box.width, box.height].map(Math.round).join(',');
              };
              const box = el => el.getBoundingClientRect();
              const rowText = line =>
                line.matches('.type-row')
                  ? `${line.querySelector('.factor').textContent} ${(line.querySelector('.type-chip') || line.querySelector('.panel-move')).textContent} ${line.querySelector('.row-cues').textContent}`.trim()
                  : `${line.querySelector('.factor').textContent} ${line.querySelector('.status-name').textContent} ${line.querySelector('.row-cues')?.textContent || ''}`.trim();
              return [
                side,
                {
                  roleLines: panel.querySelectorAll('.matchup-role').length,
                  first: panel.firstElementChild.className,
                  groups: [...list.querySelectorAll('.move-line')].map(rowText),
                  html: list.innerHTML,
                  lineTops: [...list.querySelectorAll('.move-line')].map(line =>
                    Math.round(line.getBoundingClientRect().top),
                  ),
                  // The space between each row and the row before it, and whether the row is a status move.
                  gaps: [...list.querySelectorAll('.move-line')].slice(1).map((line, index) => ({
                    px:
                      Math.round(
                        (line.getBoundingClientRect().top -
                          list.querySelectorAll('.move-line')[index].getBoundingClientRect().bottom) *
                          10,
                      ) / 10,
                    status: line.matches('.status-row'),
                  })),
                  // Every row's parts: where the multiplier starts, where the move's box starts, and the box's size.
                  rows: [...list.querySelectorAll('.move-line')].map(line => {
                    const factor = line.querySelector('.factor'),
                      label = line.querySelector('.type-chip'),
                      name = line.querySelector('.status-name, .panel-move'),
                      css = getComputedStyle(factor);
                    return {
                      // 'type': a row of possible moves, the type's name in a box of the type's color; 'name': a
                      // known damaging move by its name in such a box (v1.85.0); 'status': a status move by its name.
                      kind: label ? 'type' : line.matches('.name-row') ? 'name' : 'status',
                      // A name's look, a damaging move's or a status move's: its color, its background and its border.
                      nameLook: (named =>
                        named
                          ? `${getComputedStyle(named).color} ${getComputedStyle(named).backgroundColor} ${getComputedStyle(named).borderTopWidth}`
                          : '')(line.querySelector('.move-chip')),
                      factor: line.dataset.factor || '',
                      factorLeft: Math.round(box(factor).left - box(list).left),
                      inside: box(line.lastElementChild).right <= box(list).right + 0.5,
                      parts: line.children.length,
                      marksLast:
                        !label ||
                        (line.lastElementChild.matches('.row-cues') &&
                          box(line.lastElementChild).left >= box(label).right - 0.5),
                      second: Math.round(box(label || name).left),
                      // The box's size, and whether its letters are whole: no name is cut with dots.
                      size: (chip => `${Math.round(box(chip).width)}x${Math.round(box(chip).height)}`)(
                        line.querySelector('.move-chip'),
                      ),
                      whole: (chip => chip.scrollWidth <= chip.clientWidth)(line.querySelector('.move-chip')),
                      letters: getComputedStyle(line.querySelector('.move-chip')).fontSize,
                      color: css.color,
                      background: css.backgroundColor,
                    };
                  }),
                  tera: (row => ({
                    state: row.dataset.state,
                    type: row.dataset.type,
                    label: row.getAttribute('aria-label') || '',
                    gem: row.querySelector('img.tera-gem')?.getAttribute('src') || '',
                    text: row.textContent.trim(),
                    gems: [...row.querySelectorAll('img.tera-gem')].map(gem => gem.getAttribute('src')),
                    gemsInside: [...row.querySelectorAll('img.tera-gem')].every(gem => {
                      const box = gem.getBoundingClientRect(),
                        outer = row.getBoundingClientRect();
                      return (
                        box.width >= 10 &&
                        box.left >= outer.left &&
                        box.right <= outer.right + 0.5 &&
                        box.top >= outer.top &&
                        box.bottom <= outer.bottom + 0.5
                      );
                    }),
                    allLoaded: [...row.querySelectorAll('img.tera-gem')].every(
                      gem => gem.complete && gem.naturalWidth > 0,
                    ),
                    loaded: row.querySelector('img.tera-gem')
                      ? row.querySelector('img.tera-gem').complete && row.querySelector('img.tera-gem').naturalWidth > 0
                      : true,
                    spot: spot(row),
                    gemSize: [...row.querySelectorAll('img.tera-gem')]
                      .map(gem => `${Math.round(box(gem).width)}x${Math.round(box(gem).height)}`)
                      .join(),
                    insidePanel:
                      row.getBoundingClientRect().bottom <=
                      (side === 'own'
                        ? document.querySelector('#app-version').getBoundingClientRect().top
                        : panel.getBoundingClientRect().bottom),
                  }))(panel.querySelector('.matchup-tera')),
                  // The item: its state, its words, the item its icon names, and its icon's size.
                  item: (row => ({
                    state: row.dataset.state,
                    text: row.textContent,
                    icon: row.querySelector('.item-icon')?.title || '',
                    iconSize: (icon => (icon ? `${Math.round(box(icon).width)}x${Math.round(box(icon).height)}` : ''))(
                      row.querySelector('.item-icon'),
                    ),
                    inside: [...row.children].every(
                      part => box(part).right <= box(row.closest('.matchup-held')).right + 0.5,
                    ),
                  }))(panel.querySelector('.matchup-item')),
                  // The rows above the moves (v1.85.0): the item's row, the Tera type's row under it, the ability's row
                  // under that, then the Speed row, and the list of moves right under the Speed row. Where the item's
                  // row is, how tall each row is, how far each starts under the one before, and how far each row's
                  // pictures are from the middle of the panel's own room.
                  held: (row => {
                    const teraRow = panel.querySelector('.matchup-held.tera-line'),
                      ability = panel.querySelector('.matchup-ability'),
                      speed = [...panel.querySelectorAll('.stat-pair')].at(-1);
                    const offCenter = line =>
                      (icons =>
                        Math.round(Math.abs((icons.left + icons.right) / 2 - (box(line).left + box(line).right) / 2)))(
                        box(line.querySelector('.held-icons')),
                      );
                    return {
                      spot: spot(row),
                      top: Math.round(box(row).top),
                      height: Math.round(box(row).height),
                      teraHeight: Math.round(box(teraRow).height),
                      abilityHeight: Math.round(box(ability).height),
                      ability: ability.textContent,
                      abilityWhole: ability.firstElementChild.scrollWidth <= ability.clientWidth,
                      nameGap: Math.round(box(row).top - box(panel.querySelector('.matchup-names')).bottom),
                      teraGap: Math.round(box(teraRow).top - box(row).bottom),
                      abilityGap: Math.round(box(ability).top - box(teraRow).bottom),
                      // From the ability's row down to the first row of stats, and between the rows of stats.
                      speedGap: Math.round(box(panel.querySelector('.stat-pair')).top - box(ability).bottom),
                      statGaps: [...panel.querySelectorAll('.stat-pair')]
                        .slice(1)
                        .map(pair => Math.round(box(pair).top - box(pair.previousElementSibling).bottom)),
                      // The list of moves is the last thing in the panel, right under the Speed row.
                      listGap: Math.round(box(list).top - box(speed).bottom),
                      speedLast:
                        speed.nextElementSibling === list &&
                        list === panel.lastElementChild &&
                        !!speed.querySelector('.speed-badge'),
                      itemAlone: !!row.querySelector('.matchup-item') && !row.querySelector('.matchup-tera'),
                      teraAlone: !!teraRow.querySelector('.matchup-tera') && !teraRow.querySelector('.matchup-item'),
                      offCenter: offCenter(row),
                      teraOffCenter: offCenter(teraRow),
                      names: [...panel.querySelectorAll('.matchup-names > span')]
                        .map(name => name.textContent)
                        .join('>'),
                      cols: panel.querySelectorAll('.matchup-cols').length,
                      order: [...panel.children]
                        .map(part =>
                          part.classList.contains('tera-line') ? 'tera-line' : part.className.split(' ')[0],
                        )
                        .join(),
                    };
                  })(panel.querySelector('.matchup-held')),
                  font: getComputedStyle(list).fontSize,
                  compact: list.dataset.compact,
                  fits: list.scrollHeight <= list.clientHeight,
                  list: spot(list),
                  // The panel's own room, inside its padding: where it starts, and how wide it is.
                  panelRoom: (css => [
                    Math.round(box(panel).left + parseFloat(css.paddingLeft)),
                    0,
                    Math.round(box(panel).width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)),
                  ])(getComputedStyle(panel)),
                  stats: [...panel.querySelectorAll('.stat-pair')].map(spot).join('|'),
                  clear:
                    side === 'foe' ||
                    list.getBoundingClientRect().bottom <=
                      document.querySelector('#app-version').getBoundingClientRect().top,
                },
              ];
            }),
          ),
        );
      const panels = await panelState();
      // v1.70.0 (Martin, 2026-12-18): the role line at the top of each side panel is hidden behind a feature flag
      // (SHOW_ROLE_LINE in src/views/side-panels.js). The panels start with the two names.
      check(
        panels.own.roleLines === 0 &&
          panels.foe.roleLines === 0 &&
          panels.own.first === 'matchup-names' &&
          panels.foe.first === 'matchup-names',
        `Neither side panel has a role line; each starts with a name: ${panels.own.first} / ${panels.foe.first}`,
      );
      // v1.85.0 (Martin, 2026-12-26: "Hide the name of attacker or defender on side panels. Only show either my Mon
      // info or their Mon info"): a panel has one name, its own Pokémon's, and no row of ⚔️ and 🛡️. Before, each
      // panel had both names, the attacker's over ⚔️ and the defender's over 🛡️.
      check(
        panels.own.held.names === 'Grumpig' &&
          panels.foe.held.names === 'Landorus' &&
          panels.own.held.cols === 0 &&
          panels.foe.held.cols === 0,
        `Each panel shows one name, its own Pokémon's, and no row of ⚔️ and 🛡️: ${panels.own.held.names} / ${panels.foe.held.names}`,
      );
      // v1.79.0 (Martin, 2026-12-21: "instead of type pngs showing GROUND PSYCHIC etc we print the name of the move"):
      // a move that is known has a row of its own with its name. All of your own moves are known.
      // v1.85.0 (Martin, 2026-12-26: "Change move names to be outlined like the type pngs are. Then make the color of
      // the box surrounding them match their type"): each name stands in a box of its type's color with a 2px edge, in
      // white letters. The colors are the ones of Showdown's type pictures: Ghost, Fairy, Psychic and Dark here.
      // (v1.79.0 to v1.84.0: plain black names with no box.)
      check(
        JSON.stringify(panels.own.groups) ===
          JSON.stringify(['1x Shadow Ball', '1x Dazzling Gleam', '1x Psyshock', '🌀 Nasty Plot']) &&
          panels.own.rows.map(row => row.kind).join() === 'name,name,name,status' &&
          panels.own.rows.map(row => row.nameLook).join(' | ') ===
            'rgb(255, 255, 255) rgb(99, 99, 181) 2px | rgb(255, 255, 255) rgb(255, 101, 213) 2px | rgb(255, 255, 255) rgb(255, 115, 165) 2px | rgb(255, 255, 255) rgb(115, 90, 74) 2px',
        `Your panel has one row per move, the multiplier first and then the move's name in white letters in a box of its type's color, your status move after the status icon in the same kind of box: ${panels.own.groups.join(' / ')} ${JSON.stringify(panels.own.rows.map(row => row.nameLook))}`,
      );
      check(
        panels.foe.groups[0] === '1x Earth Power ✅' &&
          panels.foe.groups.includes('🌀 Stealth Rock ❓') &&
          panels.foe.groups.every(row =>
            /^((4x|2x|1x|\.5x|\.25x|0x)\??) [A-Z][A-Za-z' -]+( [✅❓])?$|^(🌀|0x) [A-Z][A-Za-z' -]+( [✅❓])?$/u.test(
              row,
            ),
          ) &&
          // A move they are known to have is a row by its name; a type's name stands only for possible moves.
          panels.foe.rows.every(
            (row, at) =>
              row.kind === 'status' ||
              (row.kind === 'name' ? /✅$/u.test(panels.foe.groups[at]) : /❓$/u.test(panels.foe.groups[at])),
          ) &&
          panels.foe.groups.filter(row => row.startsWith('🌀')).every(row => /[✅❓]$/u.test(row)) &&
          !/✅|❓/u.test(panels.own.html) &&
          panels.foe.groups.filter(row => /^[.\d]/.test(row)).every(row => /[✅❓]$/u.test(row)) &&
          panels.foe.groups.join().includes('❓') &&
          new Set(panels.foe.groups.filter(row => /^[.\d]/.test(row)).map(row => row.replace(/ [✅❓]$/u, ''))).size ===
            panels.foe.groups.filter(row => /^[.\d]/.test(row)).length,
        `Their panel has a row by its name with ✅ for every move they are known to have, and one row per multiplier and type with ❓ for the moves their remaining sets only allow; status moves by name after 🌀 with the same marks after the name, and no mark in your own panel: ${panels.foe.groups.join(' / ')}`,
      );
      // v1.49.0: the item row takes 30px of your panel. On the short test screen (540px tall) that left your four rows 50px, so your
      // list was in its compact form there, two rows to a line. v1.70.0: the hidden role line gives the list 16px more, and
      // your four rows fit one to a line on every test screen. The checks of one row per line still skip a compact side.
      // v1.79.0: the rows of Atk, Def, SpA and SpD are back, so on the short test screen (540px tall) both lists are in
      // their compact form again. The iPad's screen is taller, and neither list is compact from 650px up.
      const rowSides = ['own', 'foe'].filter(side => panels[side].compact !== 'true');
      check(
        viewport.height <= 540 || (panels.foe.compact === 'false' && panels.own.compact === 'false'),
        `Neither list is in its compact form on a test screen taller than 540px: ${panels.own.compact} / ${panels.foe.compact} at ${viewport.width}×${viewport.height}`,
      );
      check(
        (!rowSides.includes('foe') || panels.foe.lineTops.length >= 5) &&
          (!rowSides.includes('own') || panels.own.lineTops.length === 4) &&
          rowSides.every(side => new Set(panels[side].lineTops).size === panels[side].lineTops.length),
        `Every row takes a line of its own (${rowSides.join(' and ')}): ${panels.own.lineTops} / ${panels.foe.lineTops}`,
      );
      // v1.99.0 (Martin, 2026-12-28: "I DO want the px between all moves to be the same"): the first status move
      // stands as far under the last damaging move as any row stands under the row before it, which is 4px.
      check(
        rowSides.every(
          side =>
            panels[side].gaps.some(gap => gap.status) && panels[side].gaps.every(gap => Math.abs(gap.px - 4) < 0.6),
        ),
        `Every move row stands 4px under the row before it, the first status move too (${rowSides.join(' and ')}): ${JSON.stringify(panels.own.gaps.map(gap => gap.px))} / ${JSON.stringify(panels.foe.gaps.map(gap => gap.px))}`,
      );
      // Uniform rows: in a panel every multiplier starts at the list's left edge, and every box, a move's name or a
      // type's name, starts at the same place and is the same size, whatever the size of its letters; no name is cut.
      // A status move's 🌀 starts where the multipliers start and its box where the other boxes start. The marks are
      // the last part of a row. (Until v1.84.0 a row of possible moves showed Showdown's 32x14 type picture.)
      const uniform = rowSides.every(side => {
        const rows = panels[side].rows;
        return (
          rows.some(row => row.kind !== 'status') &&
          rows.some(row => row.kind === 'status') &&
          rows.every(row => row.factorLeft === 0) &&
          new Set(rows.map(row => row.second)).size === 1 &&
          new Set(rows.map(row => row.size)).size === 1 &&
          rows.every(row => row.inside && row.whole) &&
          rows.every(row => row.parts === (row.kind === 'status' && side === 'own' ? 2 : 3) && row.marksLast)
        );
      });
      check(
        uniform && !/<img/.test(panels.own.html + panels.foe.html),
        `In each panel the multipliers start at the list's left edge, every move's box starts at one line and all boxes are one size with their names whole, the marks come after the box, and every row stays inside the panel: ${JSON.stringify(panels.foe.rows)}`,
      );
      const foeHalf = panels.foe.rows.find(row => row.factor === '.5x'),
        plain = [...panels.own.rows, ...panels.foe.rows].filter(row => row.factor === '1x');
      check(
        foeHalf.color === 'rgb(20, 107, 54)' &&
          foeHalf.background === 'rgb(201, 237, 214)' &&
          plain.length >= 4 &&
          plain.every(row => row.color === 'rgb(39, 48, 59)' && row.background === 'rgba(0, 0, 0, 0)'),
        `.5x is green on their side, on the green of a Pokémon on the field, and 1x is black with no tint: ${JSON.stringify(foeHalf)}`,
      );
      // The other multiplier colors, read by giving a drawn row each multiplier in turn.
      const labelColors = await page.evaluate(() =>
        Object.fromEntries(
          ['own', 'foe'].map(side => {
            const row = document.querySelector(`#matchup-${side} .type-row`),
              drawn = row.dataset.factor;
            const colors = Object.fromEntries(
              ['4x', '2x', '.5x', '.25x', '0x'].map(value => {
                row.dataset.factor = value;
                const css = getComputedStyle(row.querySelector('.factor'));
                return [value, `${css.color} on ${css.backgroundColor}`];
              }),
            );
            row.dataset.factor = drawn;
            return [side, colors];
          }),
        ),
      );
      // The green of a Pokémon on the field and the red of a fainted one, with the type chart's text colors for those tints.
      const green = 'rgb(20, 107, 54) on rgb(201, 237, 214)',
        red = 'rgb(156, 30, 38) on rgb(243, 196, 196)';
      check(
        JSON.stringify(labelColors) ===
          JSON.stringify({
            own: {'4x': green, '2x': green, '.5x': red, '.25x': red, '0x': red},
            foe: {'4x': red, '2x': red, '.5x': green, '.25x': green, '0x': green},
          }),
        `4x and 2x are green on your side and red on theirs; .5x, .25x and 0x are red on your side and green on theirs: ${JSON.stringify(labelColors)}`,
      );
      // A status move the target is immune to: "0x" stands where 🌀 was, in the colors of a 0x type row, and the name stays in place.
      const blockedRow = await page.evaluate(() =>
        Object.fromEntries(
          ['own', 'foe'].map(side => {
            const row = document.querySelector(`#matchup-${side} .status-row`),
              kept = row.outerHTML,
              nameLeft = row.querySelector('.status-name').getBoundingClientRect().left,
              typeLeft = document.querySelector(`#matchup-${side} .type-row .factor`).getBoundingClientRect().left;
            row.dataset.blocked = 'true';
            row.dataset.factor = '0x';
            row.querySelector('.factor').textContent = '0x';
            const factor = row.querySelector('.factor'),
              css = getComputedStyle(factor),
              result = {
                colors: `${css.color} on ${css.backgroundColor}`,
                lined: Math.abs(factor.getBoundingClientRect().left - typeLeft) < 1,
                still: row.querySelector('.status-name').getBoundingClientRect().left === nameLeft,
              };
            row.outerHTML = kept;
            return [side, result];
          }),
        ),
      );
      check(
        blockedRow.own.colors === red &&
          blockedRow.foe.colors === green &&
          rowSides.every(side => blockedRow[side].lined && blockedRow[side].still),
        `A status move the target is immune to reads 0x in front of its name, red on your side and green on theirs, in line with the other multipliers, and the name does not move: ${JSON.stringify(blockedRow)}`,
      );
      // A status move's name too wide for its row shrinks by itself until it fits; the rows around it keep their font size.
      // The list is as wide as its widest row and stands in the middle of the panel (v1.71.0), so a longer name widens the
      // list and moves its rows sideways together; the name shrinks only once the list is as wide as the panel.
      const longName = await settled(page, () => {
        const panel = document.querySelector('#matchup-own'),
          list = panel.querySelector('.matchup-moves'),
          row = list.querySelector('.status-row'),
          name = row.querySelector('.status-name'),
          kept = name.textContent;
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const look = () => ({
          font: parseFloat(getComputedStyle(name).fontSize),
          fits: name.scrollWidth <= name.clientWidth,
          left: Math.round(name.getBoundingClientRect().left),
          // The name starts where the type labels start, wherever the list stands.
          lined:
            Math.abs(
              name.getBoundingClientRect().left -
                list.querySelector('.type-chip, .panel-move').getBoundingClientRect().left,
            ) < 1,
          list: parseFloat(getComputedStyle(list).fontSize),
          rowTop: Math.round(row.getBoundingClientRect().top),
        });
        // The panel's own size has to change for the list to be fitted again: a pixel narrower, then back.
        const refit = async () => {
          panel.style.width = `${panel.getBoundingClientRect().width - 1}px`;
          await frame();
          panel.style.width = '';
          await frame();
        };
        return (async () => {
          const before = look();
          name.textContent = 'Clangorous Soul';
          const tooWide = name.scrollWidth > name.clientWidth;
          await refit();
          const long = {...look(), tooWide};
          name.textContent = kept;
          await refit();
          return {before, long, back: look()};
        })();
      });
      // A list in its compact form (your list on the 540px screen, since v1.79.0) puts several moves on a line and
      // fits its font to all of them, so a longer name may step the whole list down a pixel there. The name still
      // fits and comes back to its size afterwards.
      check(
        longName.before.fits &&
          longName.long.fits &&
          longName.back.font === longName.before.font &&
          (panels.own.compact === 'true'
            ? longName.long.font >= 8
            : (longName.long.tooWide
                ? longName.long.font < longName.before.font
                : longName.long.font === longName.before.font) &&
              longName.long.font >= 9 &&
              longName.long.lined &&
              longName.long.rowTop === longName.before.rowTop &&
              longName.back.left === longName.before.left &&
              longName.long.list === longName.before.list),
        `A status move's name too wide for its row (Clangorous Soul, where the panel is narrow enough) shrinks by itself until it fits, still starts where the type labels start, stays on its line, leaves the list's font alone, and returns to full size and to its place: ${JSON.stringify(longName)}`,
      );
      check(
        panels.own.tera.state === 'open' &&
          panels.own.tera.type === 'Psychic' &&
          panels.own.tera.text === '' &&
          panels.own.tera.label === 'Tera type: Psychic' &&
          panels.own.tera.gem === './tera/TeraPsychic.png' &&
          panels.own.tera.loaded &&
          ['own', 'foe'].every(side => panels[side].tera.insidePanel),
        `Your Tera type shows as your type's gem from the repository in color with no type name, inside the panel: ${JSON.stringify(panels.own.tera)}`,
      );
      check(
        panels.foe.tera.state === 'open' &&
          panels.foe.tera.gems.length >= 1 &&
          new Set(panels.foe.tera.gems).size === panels.foe.tera.gems.length &&
          panels.foe.tera.gems.every(gem => /^\.\/tera\/Tera[A-Z][a-z]+\.png$/.test(gem) && !gem.includes('Stellar')) &&
          panels.foe.tera.text === '' &&
          panels.foe.tera.allLoaded &&
          panels.foe.tera.gemsInside,
        `While their Tera type is not known, their Tera row holds the gem of every type their remaining sets allow, side by side, with no rainbow gem and no words: ${JSON.stringify(panels.foe.tera.gems)}`,
      );
      // The most types any Pokémon's sets allow is nine (Gothitelle), and the most items seven (Klawf). Nine gems still
      // fit the Tera type's row and seven items the item's row: the app draws the pictures of a row smaller together,
      // on one line. (Until v1.76.0 the two shared one row, on two lines.)
      const crowded = await settled(page, () => {
        const panel = document.querySelector('#matchup-foe'),
          itemRow = panel.querySelector('.matchup-held:not(.tera-line)'),
          teraRow = panel.querySelector('.matchup-held.tera-line'),
          tera = teraRow.querySelector('.matchup-tera'),
          item = itemRow.querySelector('.matchup-item'),
          kept = [itemRow.innerHTML, teraRow.innerHTML],
          outer = [itemRow, teraRow].map(row => row.getBoundingClientRect());
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        // The panel's own size has to change for the row to be fitted again: a pixel narrower, then back.
        const refit = async () => {
          panel.style.width = `${panel.getBoundingClientRect().width - 1}px`;
          await frame();
          panel.style.width = '';
          await frame();
        };
        return (async () => {
          tera.dataset.possible = 'true';
          tera.innerHTML = ['Bug', 'Dark', 'Dragon', 'Electric', 'Fairy', 'Fighting', 'Fire', 'Ghost', 'Grass']
            .map(type => `<img class="tera-gem" src="./tera/Tera${type}.png" alt="" width="22" height="22">`)
            .join('');
          item.dataset.state = 'possible';
          item.innerHTML = `<span class="item-icons">${'<span class="item-icon panel-item"></span>'.repeat(7)}</span>`;
          await refit();
          const rows = [itemRow, teraRow];
          const result = {
            fits: rows.every(row => {
              const after = row.getBoundingClientRect();
              return [...row.querySelectorAll('img.tera-gem, .item-icon')]
                .map(part => part.getBoundingClientRect())
                .every(
                  box =>
                    box.left >= after.left - 0.5 &&
                    box.right <= after.right + 0.5 &&
                    box.top >= after.top - 0.5 &&
                    box.bottom <= after.bottom + 0.5 &&
                    box.width >= 10,
                );
            }),
            sameRow: rows.every((row, at) => {
              const after = row.getBoundingClientRect();
              return (
                Math.round(after.height) === Math.round(outer[at].height) &&
                Math.round(after.top) === Math.round(outer[at].top)
              );
            }),
            smaller: rows.every(row => Number(row.querySelector('.held-icons').style.zoom) < 1),
            widths: rows
              .map(row => Math.round(row.querySelector('img.tera-gem, .item-icon').getBoundingClientRect().width))
              .join(),
          };
          itemRow.innerHTML = kept[0];
          teraRow.innerHTML = kept[1];
          await refit();
          return {
            ...result,
            zoom: rows.map(row => row.querySelector('.held-icons').style.zoom).join(),
          };
        })();
      });
      check(
        crowded.fits && crowded.sameRow && crowded.smaller && crowded.zoom === ',',
        `Nine possible Tera types still fit the Tera type's row and seven possible items the item's row, each drawn smaller on one line; both rows keep their size and place and are at full size again afterwards: ${JSON.stringify(crowded)}`,
      );
      // v1.81.0 (Martin, 2026-12-21: "Also make speed/atk/def/etc. boxes smaller"; then "I rather have kept speed row
      // and lost the atk/def and sp atk/spdef ones"): a random battle's one row of stat boxes is the Speed row, and it
      // is one line tall (40px before). Nothing in a box is larger than 14px, and a multiplier is smaller than the
      // names beside it: 12px at most since v1.85.0, where the names' boxes need the room (14px before).
      const smallBoxes = await page.evaluate(() =>
        Object.fromEntries(
          ['own', 'foe'].map(side => {
            const panel = document.querySelector(`#matchup-${side}`),
              list = panel.querySelector('.matchup-moves'),
              size = part => parseFloat(getComputedStyle(part).fontSize);
            return [
              side,
              {
                labels: [...panel.querySelectorAll('.stat-pair')]
                  .map(pair => pair.querySelector('small')?.textContent || '')
                  .join(),
                heights: [...panel.querySelectorAll('.stat-pair')]
                  .map(pair => Math.round(pair.getBoundingClientRect().height))
                  .join(),
                largest: Math.max(...[...panel.querySelectorAll('.stat-pair strong, .speed-badge')].map(size)),
                listFont: size(list),
                factor: size(list.querySelector('.factor')),
              },
            ];
          }),
        ),
      );
      check(
        ['own', 'foe'].every(
          side =>
            /^(⚔️)?Atk,(⚔️)?SpA,Spe$/.test(smallBoxes[side].labels) &&
            smallBoxes[side].heights === '20,20,20' &&
            smallBoxes[side].largest <= 14 &&
            smallBoxes[side].factor === Math.min(12, smallBoxes[side].listFont),
        ),
        `A random battle's three rows of stat boxes (Atk and Def, SpA and SpD, Speed; v1.96.0) are each one line of 20px with numbers of 14px at most, and the multipliers are 12px at most beside the larger names: ${JSON.stringify(smallBoxes)}`,
      );
      // v1.81.0 (Martin, 2026-12-21: "make the move names in side panels bigger ... The mvoes are most important thing so
      // they should be biggest and easiest to read"): the list's full size is 18px (14px before). The shortest screen
      // leaves less room, so its lists may have stepped down; the two taller ones show the full 18px, with seven rows
      // on their side. (The iPad's own size, 1080×672, shows 18px too; v1.81.0 measured it.)
      const fullSize = viewport.height > 600;
      check(
        ['own', 'foe'].every(
          side =>
            panels[side].fits &&
            (fullSize
              ? panels[side].font === '18px' && panels[side].compact === 'false'
              : parseFloat(panels[side].font) >= 8 && parseFloat(panels[side].font) <= 18),
        ) && panels.own.clear,
        `The move lists fit their boxes${fullSize ? ' at 18px with one move per line on their side' : ', stepped down where needed'}, and yours stays clear of the version badge and the timer at ${viewport.width}×${viewport.height}: ${panels.own.font} / ${panels.foe.font}`,
      );
      // v1.85.0 (Martin, 2026-12-26: "Rearrange side panel info so top to bottom it goes -- name, item, Tera (if random
      // battles), ability, nature, etc., but most important thing is to put moves at bottom"): from the top a panel
      // holds its Pokémon's name, the item's row, the Tera type's row, the ability's row, the Speed row and the moves.
      // (v1.71.0 to v1.84.0: the names, the moves, the item's row, the Tera type's row, the Speed row.) The two rows
      // of Atk, Def, SpA and SpD stay hidden behind their feature flag (SHOW_ATTACK_ROWS in src/views/side-panels.js).
      check(
        ['own', 'foe'].every(
          side =>
            panels[side].held.order ===
              'matchup-names,matchup-held,tera-line,matchup-ability,stat-pair,stat-pair,stat-pair,matchup-moves' &&
            panels[side].stats.split('|').length === 3 &&
            panels[side].held.speedLast &&
            panels[side].held.itemAlone &&
            panels[side].held.teraAlone,
        ),
        `Each panel holds, from the top, its Pokémon's name, the item's row, the Tera type's row, the ability's row, the row of Atk and Def, the row of SpA and SpD (both back in v1.96.0), the Speed row and the moves at the bottom: ${panels.own.held.order} / ${panels.foe.held.order}`,
      );
      check(
        ['own', 'foe'].every(
          side =>
            panels[side].held.nameGap >= 0 &&
            panels[side].held.nameGap <= 8 &&
            panels[side].held.teraGap >= 0 &&
            panels[side].held.teraGap <= 8 &&
            panels[side].held.abilityGap >= 0 &&
            panels[side].held.abilityGap <= 8 &&
            panels[side].held.speedGap >= 0 &&
            panels[side].held.speedGap <= 8 &&
            panels[side].held.listGap >= 0 &&
            panels[side].held.listGap <= 8 &&
            panels[side].held.statGaps.every(gap => gap >= 0 && gap <= 8) &&
            panels[side].held.height === 40 &&
            panels[side].held.teraHeight === 40 &&
            panels[side].held.abilityHeight === 20,
        ),
        `In both panels each row starts right under the one before it, with no empty space between them, down to the moves under the Speed row: ${JSON.stringify(panels.own.held)} / ${JSON.stringify(panels.foe.held)}`,
      );
      // v1.85.0 (Martin, 2026-12-26: "Add Pokemon's ability to side panel"): the ability's row is one line with the
      // ability's name and no label, whole inside the panel. Grumpig's is Thick Fat. Landorus's sets allow one
      // ability, Sheer Force, so theirs is known before the battle shows it.
      check(
        panels.own.held.ability === 'Thick Fat' &&
          panels.foe.held.ability === 'Sheer Force' &&
          panels.own.held.abilityWhole &&
          panels.foe.held.abilityWhole,
        `Each panel shows its Pokémon's ability by name on a row of its own: ${panels.own.held.ability} / ${panels.foe.held.ability}`,
      );
      // The item and the Tera type each stand in the middle of the panel, with pictures of 34px.
      check(
        ['own', 'foe'].every(
          side =>
            panels[side].held.offCenter <= 1 &&
            panels[side].held.teraOffCenter <= 1 &&
            panels[side].item.iconSize === '34x34' &&
            panels[side].tera.gemSize.split(',').every(size => size === '34x34'),
        ),
        `The item and the Tera type each stand in the middle of their own row, each picture 34px: ${JSON.stringify(panels.own.held)} / ${JSON.stringify(panels.foe.held)}`,
      );
      // The rows above the moves have fixed heights, so the moves start at the same height in both panels, however
      // many moves each list holds. (v1.71.0 to v1.84.0: the rows stood under each panel's own list, so the longer
      // list pushed its panel's rows lower.)
      check(
        panels.own.groups.length < panels.foe.groups.length &&
          panels.own.held.top === panels.foe.held.top &&
          panels.own.lineTops[0] === panels.foe.lineTops[0],
        `The item's row and the first move stand at the same height in both panels, with ${panels.own.groups.length} move rows on your side and ${panels.foe.groups.length} on theirs: ${panels.own.held.top} / ${panels.foe.held.top}, ${panels.own.lineTops[0]} / ${panels.foe.lineTops[0]}`,
      );
      // Items (v1.49.0, v1.49.1): the row is the item's icon alone on both sides, with no name and no ✅.
      check(
        panels.own.item.state === 'held' &&
          panels.own.item.text === '' &&
          panels.own.item.icon === 'Leftovers' &&
          panels.foe.item.state === 'held' &&
          panels.foe.item.text === '' &&
          panels.foe.item.icon === 'Life Orb' &&
          panels.own.item.inside &&
          panels.foe.item.inside,
        `Both item rows show the item's icon alone, with no name and no ✅: ${JSON.stringify(panels.own.item)} / ${JSON.stringify(panels.foe.item)}`,
      );
      // The list of moves stands in the middle of the panel: it is as wide as its widest row, with the same room on
      // both sides of it, and every row starts at the list's left edge. On the narrowest test screen their widest row
      // takes the panel's whole width, and the room is none on both sides.
      const middle = side => {
        const [left, , width] = panels[side].list.split(',').map(Number),
          [panelLeft, , panelWidth] = panels[side].panelRoom;
        return [left - panelLeft, panelLeft + panelWidth - (left + width)];
      };
      check(
        rowSides.every(
          side =>
            panels[side].rows.every(row => row.factorLeft === 0) && Math.abs(middle(side)[0] - middle(side)[1]) <= 2,
        ),
        `On both sides the list of moves stands in the middle of the panel, with the same room left and right of it: ${JSON.stringify(['own', 'foe'].map(middle))}`,
      );
      // The cursor on a bench Pokémon changes the rows. The names and the top of each list stay exactly where they were,
      // and the lower rows still start right under the last move row.
      await page.locator('#roster button[data-active="false"][data-fainted="false"]').first().focus();
      await page.waitForFunction(
        before => document.querySelector('#matchup-own .matchup-moves').innerHTML !== before,
        panels.own.html,
      );
      const benchPanels = await panelState();
      check(
        ['own', 'foe'].every(
          side =>
            benchPanels[side].list.split(',')[1] === panels[side].list.split(',')[1] &&
            benchPanels[side].held.listGap === panels[side].held.listGap &&
            benchPanels[side].held.teraGap === panels[side].held.teraGap &&
            benchPanels[side].held.speedGap === panels[side].held.speedGap &&
            benchPanels[side].held.height === 40 &&
            benchPanels[side].held.teraHeight === 40 &&
            benchPanels[side].tera.insidePanel,
        ) && benchPanels.own.html !== panels.own.html,
        `Rows that appear or disappear leave the top of each list where it was, and the item, the Tera type and the Speed row still start right under the last move row, when the cursor goes to the bench: ${benchPanels.own.groups.join(' / ')}`,
      );
      // Up from any roster cell lands on that Pokémon's first move, also from the last cell, which sits under the fourth move and Tera.
      await page.locator('#roster button').last().focus();
      await page.waitForFunction(() => document.querySelectorAll('#choices .moves .move-preview').length === 4);
      const lastCell = await page.evaluate(() => ({
        id: document.activeElement.id,
        tera: document.querySelector('#tera .tera-type').textContent,
        teraEnabled: !document.querySelector('#tera').disabled,
        name: document.activeElement.querySelector('strong').firstChild.textContent,
      }));
      await page.keyboard.press('ArrowUp');
      const afterUp = await page.evaluate(() => ({
        focus: document.activeElement.id,
        tera: document.querySelector('#tera .tera-type').textContent,
        panel: document.querySelector('#matchup-own .matchup-names span').textContent,
      }));
      check(
        lastCell.teraEnabled &&
          afterUp.focus === 'preview-move-1' &&
          afterUp.tera === lastCell.tera &&
          afterUp.panel === lastCell.name,
        `Up from the last roster cell goes to that Pokémon's first move, and the preview stays on it: ${JSON.stringify([lastCell, afterUp])}`,
      );
      // Down from any of its moves goes back to that Pokémon's roster cell, not to the cell under the move.
      await page.keyboard.press('ArrowRight');
      const onSecond = await page.evaluate(() => document.activeElement.id);
      await page.keyboard.press('ArrowDown');
      check(
        onSecond === 'preview-move-2' && (await page.evaluate(() => document.activeElement.id)) === lastCell.id,
        `Down from the second move of the Pokémon in the last roster cell goes back to that cell: ${onSecond} then ${await page.evaluate(() => document.activeElement.id)}`,
      );
      await page.keyboard.press('ArrowUp');
      for (let presses = 0; presses < 4; presses++) await page.keyboard.press('ArrowRight');
      check(
        (await page.evaluate(() => document.activeElement.id)) === 'tera',
        'Right from the fourth move still reaches the Tera button',
      );
      // The same on their side: up from their Pokémon's roster cell is its first move, and down from a move is that cell again.
      await page.keyboard.press('2');
      const foeCell = await page.evaluate(() => document.activeElement.id);
      await page.keyboard.press('ArrowUp');
      const foeUp = await page.evaluate(() => document.activeElement.id);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
      check(
        /^opponent-\d$/.test(foeCell) &&
          foeUp === 'preview-move-1' &&
          (await page.evaluate(() => document.activeElement.id)) === foeCell,
        `On their side, up from ${foeCell} goes to that Pokémon's first move and down from its second move goes back to ${foeCell}: ${foeUp}`,
      );
      await page.keyboard.press('1');
      await page.locator('#roster button[data-active="false"][data-fainted="false"]').first().focus();
      // A list is never cut off. Too tall for its box, it steps its font down; still too tall at 10px, it goes compact: the rows
      // share lines. With room again it returns to what it was.
      const squeezed = await settled(page, () => {
        const panel = document.querySelector('#matchup-foe'),
          list = panel.querySelector('.matchup-moves');
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const look = () => ({
          font: parseFloat(getComputedStyle(list).fontSize),
          compact: list.dataset.compact,
          fits: list.scrollHeight <= list.clientHeight,
          height: list.clientHeight,
          // Two rows that follow each other stand on one line. (Since v1.79.0 the first row can be a move's name,
          // which is too wide to share its line, so any pair counts and not only the first two rows.)
          sameLine: (lines =>
            lines.some(
              (line, at) =>
                at > 0 && Math.abs(line.getBoundingClientRect().top - lines[at - 1].getBoundingClientRect().top) < 2,
            ))([...list.querySelectorAll('.move-line')]),
        });
        return (async () => {
          const before = look();
          // The room the list could take: its own height plus the empty space under the panel's last row (the Speed row). All of it but 75px is taken away
          // (60px until v1.79.0, when rows of type pictures were narrow enough for two to share every line).
          const css = getComputedStyle(panel),
            free =
              panel.getBoundingClientRect().bottom -
              parseFloat(css.paddingBottom) -
              panel.lastElementChild.getBoundingClientRect().bottom;
          panel.style.width = `${panel.getBoundingClientRect().width - 1}px`;
          panel.style.paddingBottom = `${parseFloat(css.paddingBottom) + list.clientHeight + free - 75}px`;
          await frame();
          const small = look();
          panel.style.width = '';
          panel.style.paddingBottom = '';
          await frame();
          return {before, small, back: look()};
        })();
      });
      check(
        squeezed.small.compact === 'true' &&
          squeezed.small.fits &&
          squeezed.small.sameLine &&
          squeezed.small.font >= 8 &&
          squeezed.small.font <= 14 &&
          squeezed.back.font === squeezed.before.font &&
          squeezed.back.compact === squeezed.before.compact &&
          squeezed.back.fits,
        `A move list too tall for one row per line goes compact, with rows sharing lines, instead of being cut off, and returns to what it was with room: ${JSON.stringify(squeezed)}`,
      );
      await page.keyboard.press('ArrowUp');
      // The Foe row is shaded by state: revealed yellow, active green, not revealed dark slate with one large "?".
      const foeRow = await page.evaluate(() => {
        const look = id => {
          const el = document.querySelector(id),
            box = el.getBoundingClientRect();
          return {
            background: getComputedStyle(el).backgroundColor,
            size: `${Math.round(box.width)}x${Math.round(box.height)}`,
          };
        };
        const row = document.querySelector('.team-row[data-side="opponent"]'),
          wasHidden = row.hidden,
          ownHeight = document.querySelector('#switch-1').getBoundingClientRect().height;
        row.hidden = false;
        const unknown = document.querySelector('#opponent-5'),
          mark = unknown.querySelector('.unknown-pokemon'),
          markBox = mark.getBoundingClientRect(),
          cellBox = unknown.getBoundingClientRect();
        const result = {
          active: look('#opponent-1'),
          revealed: look('#opponent-3'),
          unknown: look('#opponent-5'),
          ownHeight: Math.round(ownHeight),
          wordShown: !!unknown.querySelector('strong').getClientRects().length,
          markColor: getComputedStyle(mark).color,
          markSize: parseFloat(getComputedStyle(mark).fontSize),
          centered:
            Math.abs((markBox.left + markBox.right) / 2 - (cellBox.left + cellBox.right) / 2) <= 2 &&
            Math.abs((markBox.top + markBox.bottom) / 2 - (cellBox.top + cellBox.bottom) / 2) <= 6,
        };
        row.hidden = wasHidden;
        return result;
      });
      check(
        foeRow.active.background === 'rgb(201, 237, 214)' &&
          foeRow.revealed.background === 'rgb(251, 238, 181)' &&
          foeRow.unknown.background === 'rgb(74, 85, 96)',
        `Foe row cells are green when active, yellow when revealed and dark slate when not revealed: ${JSON.stringify(foeRow)}`,
      );
      check(
        !foeRow.wordShown && foeRow.markColor === 'rgb(255, 255, 255)' && foeRow.markSize >= 40 && foeRow.centered,
        `An unrevealed Foe cell shows one large centered white "?" and no "Unknown" word: ${JSON.stringify(foeRow)}`,
      );
      check(
        foeRow.active.size === foeRow.revealed.size &&
          foeRow.revealed.size === foeRow.unknown.size &&
          Number(foeRow.unknown.size.split('x')[1]) === foeRow.ownHeight,
        `The shaded Foe cells keep one size, as tall as the own row's cells: ${JSON.stringify(foeRow)}`,
      );
      check(
        await settled(
          page,
          async assetsBase => {
            const source = await fetch('/vendor/pokemon-showdown/battle-animations.ts').then(r => r.text());
            return (
              source.includes(`${JSON.stringify(`${assetsBase}fx/`)} + BattleEffects[id].url`) &&
              !source.includes('window.Dex')
            );
          },
          ASSETS_BASE,
        ),
        "Effect sprite URLs are prefixed with the bucket's fx folder regardless of window.Dex",
      );
      check(
        (await page.locator('#roster button').count()) === 6 &&
          (await page.locator('#opponent-roster button').count()) === 6 &&
          (await page.locator('#roster').isVisible()) &&
          !(await page.locator('#opponent-roster').isVisible()),
        'Six slots per team; your row shows first, one row at a time',
      );
      check(
        (await page.locator('#arena-wrap > #battle-timer').count()) === 1 &&
          (await page.locator('#battle-timer').evaluate(el => {
            const r = el.getBoundingClientRect(),
              w = el.parentElement.getBoundingClientRect();
            const panel = document.querySelector('#matchup-own').getBoundingClientRect();
            return (
              parseFloat(getComputedStyle(el).borderTopWidth) >= 2 &&
              Math.abs(r.bottom - w.bottom) < 20 &&
              r.left >= panel.left - 1 &&
              r.right <= panel.right + 1
            );
          })),
        'The bordered timer clock sits in the bottom-left corner, inside your panel',
      );
      check((await page.locator('#timer-value').innerText()) !== 'Timer off', 'The timer is on without a Timer button');
      const rosterText = await page.locator('#roster button, #opponent-roster button').allInnerTexts();
      check(
        rosterText.length === 12 && rosterText.every(text => !/%|\d+\/\d+|Active/.test(text)),
        `Roster entries show no HP numbers and no Active text: ${rosterText.join(' | ')}`,
      );
      check(
        (await page.locator('#switch-1[data-active=true]').count()) === 1 &&
          (await page.locator('#roster [data-active=true]').count()) === 1,
        'The active Pokémon is marked by attribute, not text',
      );
      check(
        await page.evaluate(
          () =>
            ['#switch-1', '#opponent-1'].every(sel => {
              const css = getComputedStyle(document.querySelector(sel));
              return (
                css.backgroundColor === 'rgb(201, 237, 214)' &&
                css.backgroundImage === 'none' &&
                css.boxShadow === 'none'
              );
            }) &&
            ['#switch-2', '#opponent-2'].every(
              sel => getComputedStyle(document.querySelector(sel)).backgroundColor !== 'rgb(201, 237, 214)',
            ),
        ),
        'Active Pokémon on both rosters are shaded green, with no blue border; bench Pokémon are not',
      );
      await page.locator('#switch-3').focus();
      await pad(page, 3);
      const bumperOpened = await page.evaluate(
        () => document.querySelector('#modal').open && document.querySelector('#modal').dataset.view === 'chat',
      );
      await pad(page, 3);
      check(
        bumperOpened &&
          (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-3',
        'X (button 3) opens the chat from the battle screen and closes it again, back on the same button',
      );
      // Buttons 6 and 7 are the triggers: 6 (ZL) opens the damage calc and 7 (ZR) puts both rings back on the
      // active Pokémon (v1.83.0). Both have their own tests below and in the part damage-calc.
      for (const other of [10, 11]) await pad(page, other);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-3',
        'Buttons 10 and 11 (R3) do nothing on the battle screen',
      );
      await pad(page, 4);
      check(
        (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        "The top left bumper (4) on the own side puts the cursor on the active Pokémon's first move",
      );
      await page.locator('#switch-3').focus();
      await pad(page, 5);
      check(
        (await page.locator('#opponent-roster').isVisible()) &&
          !(await page.locator('#roster').isVisible()) &&
          (await page.evaluate(
            () => document.activeElement.id === 'opponent-1' && document.activeElement.dataset.active === 'true',
          )) &&
          (await page.locator('.move-preview').count()) === 4,
        'The top right bumper (5) flips to the opponent row and focuses their active Pokémon, with its moves in the move row',
      );
      const foeFirstMove = await page.locator('#preview-move-1 strong').innerText();
      await page.locator('#preview-move-1').focus();
      await pad(page, 2);
      await page.waitForSelector('#info-content');
      check(
        (await page.locator('#modal-title').innerText()).startsWith(foeFirstMove.replace(/ ✅$/, '')),
        `R3 on the foe's first move opens that move, not an own move: ${await page.locator('#modal-title').innerText()}`,
      );
      // Left and Right do nothing on a move's page (v1.61.0; Martin, 2026-12-07). Before, they ran through that Pokémon's listed moves.
      const foeMoveTitle = await page.locator('#modal-title').innerText();
      await pad(page, 15);
      const foeMoveAfterRight = await page.locator('#modal-title').innerText();
      await pad(page, 14);
      check(
        foeMoveAfterRight === foeMoveTitle && (await page.locator('#modal-title').innerText()) === foeMoveTitle,
        `Left and right on a foe move page do nothing: ${foeMoveTitle}`,
      );
      await pad(page, 2);
      check((await page.locator('dialog[open]').count()) === 0, 'Y closes the move page it opened');
      await page.locator('#opponent-3').focus();
      check(
        (await page.locator('#opponent-3 strong').innerText()).replace(/\s+/g, ' ') === 'Rotom-Wash PAR',
        'Status sits on the name line of the roster button',
      );
      check(
        (await page.locator('.move-preview').count()) === 4 &&
          (await page.locator('.move-preview:not(.unknown-move)').count()) >= 1 &&
          (await page.locator('.move-preview').first().innerText()).includes('Hydro Pump') &&
          !(await page.locator('#move-1').isVisible()) &&
          (await page.locator('#tera').isDisabled()),
        "The cursor on an opponent shows that Pokémon's known moves in the move row, blanks for the rest",
      );
      await page.locator('#opponent-5').focus();
      check(
        (await page.locator('.move-preview.unknown-move').count()) === 4,
        'An unrevealed opponent shows four blank move slots',
      );
      await page.locator('#opponent-3').focus();
      await page.waitForFunction(
        () => document.querySelector('#matchup-foe .matchup-names > span')?.textContent === 'Rotom-Wash',
        null,
        {timeout: 20000},
      );
      check(
        (await page.locator('#matchup-foe .matchup-names span').first().innerText()) === 'Rotom-Wash',
        'The cursor on an opponent roster button swaps that Pokémon into both side panels',
      );
      await flip(page);
      check(
        (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        "F flips back to your row and focuses your active Pokémon's first move",
      );
      // The two rings (v1.79.0; Martin, 2026-12-21: "do we now have double cursors in random battles too?").
      // v1.83.0 (Martin, 2026-12-26: "undo feature where flipping from their side to my side resets cursors to active
      // mons; make ZR reset both side's cursor to active mons"): a ring stays where it was left when the bumper or B
      // goes back to your row, as in v1.79.0 and v1.80.0, and the bottom right trigger (button 7) or the key R puts
      // both rings back on the active Pokémon. (In v1.81.0 and v1.82.0 the way back to your row did that.)
      const bothNames = () =>
        page.evaluate(() =>
          ['own', 'foe']
            .map(side =>
              document.querySelector(`#matchup-${side} .matchup-names`).textContent.replace(/\s+/g, ' ').trim(),
            )
            .join(' | '),
        );
      const ringOf = id => page.locator(id).getAttribute('data-ring');
      const cursorId = () => page.evaluate(() => document.activeElement.id);
      // The bumper back to your row, just pressed above, left their ring on Rotom-Wash, and the bumper to their row
      // lands the cursor on it again.
      const theirRingKept = `${await bothNames()} / ${await ringOf('#opponent-3')}`;
      await flip(page);
      const landedOnRing = await page.evaluate(
        () => `${document.activeElement.id}:${document.activeElement.dataset.ring}`,
      );
      // B on their row does nothing (v1.95.0: B only takes a choice back, from your own moves; until v1.94.0 it went
      // back to your row). The top bumper to your own row, the key 1, goes back and leaves their ring where it is.
      await page.keyboard.press('Escape');
      const afterB = `${await bothNames()} / ${await ringOf('#opponent-3')} / ${await cursorId()}`;
      await page.keyboard.press('1');
      await page.waitForFunction(() => document.activeElement?.id === 'move-1');
      check(
        / \| Rotom-Wash \/ true$/.test(theirRingKept) &&
          landedOnRing === 'opponent-3:true' &&
          / \| Rotom-Wash \/ true \/ opponent-3$/.test(afterB),
        `Their ring stays on the Pokémon it was left on when the bumper goes back to your row, the bumper to their row lands the cursor on it again, and B on their row does nothing, so their row, the cursor and the ring stay: ${theirRingKept} // ${landedOnRing} // ${afterB}`,
      );
      // Your ring: the cursor on a Pokémon of your bench puts it there. It stays while their row shows and after the
      // bumper back, when the cursor stands on your active Pokémon's moves; its team button then shows the ring.
      const ownNames = () =>
        page.evaluate(() => document.querySelector('#matchup-own .matchup-names > span')?.textContent || '');
      await page.locator('#roster [data-active="true"]').focus();
      const activeName = await ownNames();
      await page.locator('#switch-2').focus();
      const benchName = await ownNames();
      await flip(page);
      const benchOverTheirs = {name: await ownNames(), ring: await ringOf('#switch-2'), focus: await cursorId()};
      await flip(page);
      const benchKept = {focus: await cursorId(), names: await bothNames(), ring: await ringOf('#switch-2')};
      check(
        benchName !== activeName &&
          benchOverTheirs.name === benchName &&
          benchOverTheirs.ring === 'true' &&
          benchOverTheirs.focus === 'opponent-3' &&
          benchKept.focus === 'move-1' &&
          benchKept.names === `${benchName} | Rotom-Wash` &&
          benchKept.ring === 'true',
        `Your ring stays on a bench Pokémon while their row shows and after the bumper back to your moves, with the ring on its team button: ${activeName} / ${benchName} / ${JSON.stringify(benchOverTheirs)} / ${JSON.stringify(benchKept)}`,
      );
      // The bottom right trigger with the cursor on a move: both rings go back to the active Pokémon, and the cursor
      // goes to the first move, because no move is sent (v1.96.0; Martin, 2026-12-28: "pressing zr when cursor is in
      // active mon's move slot should jump cursor to a selected move if a move has been selected, and to its first
      // move otherwise"). Until v1.95.0 the cursor stayed on the move.
      const activeFoe = await page.evaluate(() => document.querySelector('#opponent-roster [data-active="true"]').id);
      await page.locator('#move-2').focus();
      await pad(page, 7);
      await page.waitForFunction(
        () => document.querySelector('#matchup-foe .matchup-names > span')?.textContent === 'Landorus',
        null,
        {timeout: 20000},
      );
      const restFromMove = {
        focus: await cursorId(),
        names: await bothNames(),
        rings: `${await ringOf('#switch-2')},${await ringOf('#opponent-3')},${await ringOf(`#${activeFoe}`)}`,
        open: await page.locator('dialog[open]').count(),
      };
      check(
        restFromMove.focus === 'move-1' &&
          restFromMove.names === `${activeName} | Landorus` &&
          restFromMove.rings === 'false,false,true' &&
          restFromMove.open === 0,
        `The bottom right trigger (button 7) puts both rings back on the active Pokémon, yours and theirs, opens nothing, and takes the cursor from the second move to the first, because no move is sent: ${JSON.stringify(restFromMove)}`,
      );
      // With the cursor on a Pokémon of your bench, the trigger also takes the cursor to your active Pokémon's first
      // move: the ring just left the button the cursor stood on. The key R is the trigger on the keyboard.
      await page.locator('#switch-2').focus();
      const benchAgain = await ownNames();
      await page.keyboard.press('r');
      await page.waitForFunction(() => document.activeElement?.id === 'move-1');
      const restFromBench = {names: await bothNames(), ring: await ringOf('#switch-2')};
      check(
        benchAgain === benchName &&
          restFromBench.names === `${activeName} | Landorus` &&
          restFromBench.ring === 'false',
        `From a Pokémon of your bench the key R puts your ring back and takes the cursor to your active Pokémon's first move: ${benchAgain} / ${JSON.stringify(restFromBench)}`,
      );
      // While their row shows: from a Pokémon of their bench, or from one of its moves, the trigger takes the cursor to
      // their active Pokémon's team button, and their move row shows that Pokémon's moves again. Your ring, left on a
      // bench Pokémon, goes back with it.
      await page.locator('#switch-2').focus();
      await flip(page);
      await page.locator('#opponent-3').focus();
      await page.waitForFunction(
        () => document.querySelector('#matchup-foe .matchup-names > span')?.textContent === 'Rotom-Wash',
        null,
        {timeout: 20000},
      );
      await page.locator('#preview-move-1').focus();
      const onTheirBenchMove = {
        names: await bothNames(),
        owner: await page.locator('.moves').getAttribute('data-owner'),
      };
      await pad(page, 7);
      await page.waitForFunction(id => document.activeElement?.id === id, activeFoe);
      const restOnTheirRow = {
        names: await bothNames(),
        owner: await page.locator('.moves').getAttribute('data-owner'),
        rings: `${await ringOf('#opponent-3')},${await ringOf(`#${activeFoe}`)}`,
        theirRow: await page.locator('#opponent-roster').isVisible(),
      };
      check(
        onTheirBenchMove.names === `${benchName} | Rotom-Wash` &&
          onTheirBenchMove.owner === 'opponent-3' &&
          restOnTheirRow.names === `${activeName} | Landorus` &&
          restOnTheirRow.owner === activeFoe &&
          restOnTheirRow.rings === 'false,true' &&
          restOnTheirRow.theirRow,
        `While their row shows, the trigger pressed on a move of their bench Pokémon puts both rings back, takes the cursor to their active Pokémon's team button and shows that Pokémon's moves, and their row still shows: ${JSON.stringify(onTheirBenchMove)} / ${JSON.stringify(restOnTheirRow)}`,
      );
      // With the cursor on a move of their active Pokémon the cursor stays, because their ring was at rest already.
      await page.locator('#preview-move-2').focus();
      await pad(page, 7);
      const stayedOnTheirMove = await cursorId();
      check(
        stayedOnTheirMove === 'preview-move-2',
        `The trigger pressed on a move of their active Pokémon leaves the cursor on that move: ${stayedOnTheirMove}`,
      );
      await flip(page);
      check(
        (await page.evaluate(() =>
          parseFloat(getComputedStyle(document.querySelector('#switch-1 strong')).fontSize),
        )) >= 14.5,
        'Roster names are larger',
      );
      check(
        await page.evaluate(() => {
          const badge = document.querySelector('#app-version'),
            timer = document.querySelector('#battle-timer');
          const wrap = document.querySelector('#arena-wrap').getBoundingClientRect(),
            r = badge.getBoundingClientRect();
          return (
            /^v\d+\.\d+\.\d+$/.test(badge.textContent) &&
            getComputedStyle(badge).color === getComputedStyle(timer).color &&
            r.left - wrap.left < 20 &&
            r.left === timer.getBoundingClientRect().left &&
            timer.getBoundingClientRect().top - r.bottom >= 2 &&
            timer.getBoundingClientRect().top - r.bottom <= 12
          );
        }),
        `Version badge shows a semver in the timer's blue and sits right on top of the timer box: ${await page.locator('#app-version').innerText()}`,
      );
      // The two names (v1.54.0 showed "vs Name" under the Turn badge, where it covered the field's weather line). v1.57.0: at the very
      // bottom of their side panel, right above the Tera button of the move row, whatever the panel lists. v1.58.0 (Martin, 2026-12-05):
      // three lines that each start at the panel's left edge: your own name, "vs.", their name. On a screen under 600px tall "vs." and
      // their name share one line and your own name is left out, because three lines do not fit under their list there.
      // v1.81.0 (Martin, 2026-12-21: "get rid of the "vs." part in the bototm of opponent side panel"): no line reads "vs.". A
      // single battle has two lines, your name and their name; under 600px tall only their name shows.
      await page.waitForSelector('#arena .turn');
      const foeName = await page.evaluate(() => {
        const name = document.querySelector('#foe-name'),
          box = name.getBoundingClientRect(),
          panel = document.querySelector('#matchup-foe').getBoundingClientRect(),
          listed = document.querySelector('#matchup-foe').lastElementChild.getBoundingClientRect(),
          tera = document.querySelector('#tera').getBoundingClientRect(),
          timer = document.querySelector('#battle-timer').getBoundingClientRect(),
          lines = [...name.children].filter(line => getComputedStyle(line).display !== 'none');
        const apart = other =>
          other.left >= box.right || other.right <= box.left || other.top >= box.bottom || other.bottom <= box.top;
        return {
          lines: lines.map(line => line.textContent),
          rows: new Set(lines.map(line => Math.round(line.getBoundingClientRect().top))).size,
          lefts: lines.map(line => Math.round(line.getBoundingClientRect().left - panel.left)),
          hidden: name.hidden,
          position: getComputedStyle(name).position,
          inPanel:
            box.left >= panel.left && box.right <= panel.right && box.top >= panel.top && box.bottom <= panel.bottom,
          fromBottom: Math.round(panel.bottom - box.bottom),
          levelWithTimer: Math.round(timer.bottom - box.bottom),
          aboveTera: box.bottom <= tera.top && box.left < tera.right && box.right > tera.left,
          underTheList: Math.round(box.top - listed.bottom),
          blue: getComputedStyle(name).color === getComputedStyle(document.querySelector('#app-version')).color,
          clear: [...document.querySelectorAll('#arena .statbar, #arena .turn, #arena .weather em')].every(part =>
            apart(part.getBoundingClientRect()),
          ),
          // The panel keeps the room for the names with or without a battle, so the names appearing move nothing in the panel.
          room: getComputedStyle(document.querySelector('#matchup-foe')).paddingBottom,
        };
      });
      const short = viewport.height < 600;
      check(
        foeName.lines.join('|') === (short ? 'Offline preview' : 'mepc36363636|Offline preview') &&
          foeName.rows === (short ? 1 : 2) &&
          foeName.lefts[0] >= 4 &&
          foeName.lefts[0] <= 10 &&
          (short || new Set(foeName.lefts).size === 1) &&
          !foeName.hidden &&
          foeName.position === 'absolute' &&
          foeName.inPanel &&
          foeName.fromBottom >= 2 &&
          foeName.fromBottom <= 10 &&
          Math.abs(foeName.levelWithTimer) <= (short ? 6 : 0) &&
          foeName.aboveTera &&
          foeName.underTheList >= 2 &&
          foeName.blue &&
          foeName.clear &&
          parseFloat(foeName.room) >= (short ? 20 : 60),
        `Your name and their name stand on two lines, with no "vs.", at the very bottom of their side panel, each starting at the panel's left edge, right above the Tera button, level with the timer box, in the version badge's blue, under everything the panel lists and off the field's Turn badge, weather lines and HP bars (one line, "vs." and their name, on a screen under 600px tall) at ${viewport.width}×${viewport.height}: ${JSON.stringify(foeName)}`,
      );
      // A name of 18 wide letters, the longest Showdown allows, is cut with dots and stays inside the panel.
      const longFoeName = await page.evaluate(() => {
        const line = document.querySelector('#foe-name .their-name'),
          shown = line.textContent;
        line.textContent = 'W'.repeat(18);
        const box = line.getBoundingClientRect(),
          panel = document.querySelector('#matchup-foe').getBoundingClientRect();
        const result = {
          cut: line.scrollWidth > line.clientWidth && getComputedStyle(line).textOverflow === 'ellipsis',
          inPanel: box.left >= panel.left && box.right <= panel.right,
          oneLine: Math.round(box.height) <= 20,
        };
        line.textContent = shown;
        return result;
      });
      check(
        longFoeName.cut && longFoeName.inPanel && longFoeName.oneLine,
        `A name too long for their side panel is cut with dots on its one line and stays inside the panel: ${JSON.stringify(longFoeName)}`,
      );
      if (viewport.width === 1024 && viewport.height === 650) {
        const fresh = await openPage();
        await fresh.goto(`${base}/fresh.html`);
        await fresh.waitForSelector('#switch-1');
        // The icons must load from the page (Chrome's new-tab tiles want a 192px icon, iPad Chrome the apple-touch-icon).
        for (const href of [
          './icons/favicon-32.png',
          './icons/icon-192.png',
          './icons/apple-touch-icon.png',
          './manifest.webmanifest',
        ]) {
          const linked = await page.evaluate(h => !!document.querySelector(`head link[href="${h}"]`), href);
          const status = (await page.request.get(`${base}/${href.slice(2)}`)).status();
          check(linked && status === 200, `${href} is linked in the head and loads (${status})`);
        }
        check(
          (await page.title()) === 'Showdown Pro+',
          `The browser tab reads "Showdown Pro+" (Martin, 2026-12-03): ${await page.title()}`,
        );
        check(
          /\?fresh=\d{13}$/.test(fresh.url()) && (await fresh.locator('#app-version').innerText()) === appVersion,
          `fresh.html redirects to the app under a timestamped query string: ${fresh.url()}`,
        );
        await fresh.close();
      }
      // Chrome 158 reports `align-items:flex-start` under its new name, `flow-start`; Chrome 151, which Playwright 1.62.1 brought until
      // v1.57.0, and WebKit still say `flex-start` (Chromium's "Intent to Ship: CSS flow-start and flow-end alignment keywords", October 2026: the two names
      // mean the same, and either one is reported as flow-start). Both names pass, so a newer browser does not fail this check.
      check(
        await page.evaluate(
          () =>
            ['flex-start', 'flow-start'].includes(
              getComputedStyle(document.querySelector('#battle-timer')).alignItems,
            ) && [...document.querySelectorAll('.timer-who')].every(el => getComputedStyle(el).textAlign === 'left'),
        ),
        'Timer rows are left-justified',
      );
      check(
        (await page.locator('.moves > #tera').count()) === 1 &&
          (await page
            .locator('#tera')
            .evaluate(
              el => el.getBoundingClientRect().right > document.querySelector('#move-4').getBoundingClientRect().right,
            )),
        'Tera sits at the right end of the move row',
      );
      check(
        await page.evaluate(() => {
          const widths = [...document.querySelectorAll('.moves > button')]
            .map(b => Math.round(b.getBoundingClientRect().width))
            .filter(Boolean);
          return widths.length === 5 && new Set(widths).size === 1 && !document.querySelector('.moves > #undo');
        }),
        'Four moves and Tera share one width; there is no Cancel button in the row',
      );
      await page.waitForFunction(
        () => document.querySelector('#matchup-foe .matchup-names span:first-child')?.textContent === 'Landorus',
        null,
        {timeout: 20000},
      );
      await page.locator('#switch-1').focus(); // Focusing the active Pokémon ends the bench preview
      const panelNames = async id => page.locator(`${id} .matchup-names > span`).allInnerTexts();
      check(
        JSON.stringify(await panelNames('#matchup-own')) === '["Grumpig"]' &&
          JSON.stringify(await panelNames('#matchup-foe')) === '["Landorus"]',
        'Each panel names its own Pokémon alone (v1.85.0; the attacker and the defender before)',
      );
      // Query and measure in one evaluate: the panels re-render during animations, and a two-step locator read can land on detached nodes.
      check(
        await page.evaluate(() => {
          const els = [...document.querySelectorAll('.matchup-names span')];
          return (
            els.length > 0 &&
            els.every(
              el => getComputedStyle(el).textOverflow === 'ellipsis' && getComputedStyle(el).overflow === 'hidden',
            )
          );
        }),
        'Panel names clip with an ellipsis',
      );
      // v1.96.0 (Martin, 2026-12-28: "add the rows for atk and sp atk and def and sp def back in. on both sides. above
      // speed ... mkl them look like speed does now"; "do not color boxes at all. just leave them white"). Each panel
      // shows its own Pokémon's Atk and Def, then SpA and SpD, then the Speed row, yours exact and theirs estimated.
      // ⚔️ stands in the higher of Atk and SpA and 🛡️ in the higher of Def and SpD; two equal stats both carry the
      // mark. Only a ⚔️ box has a color: green when the other Pokémon's 🛡️ stands in the other row, red when it
      // stands in the same row, on both sides alike. The preview's Grumpig has 150 in every stat, so it has both
      // marks twice: its Atk runs into Landorus's 🛡️ on Def (red) and its SpA does not (green). Landorus's ⚔️ on
      // Atk has no color, because Grumpig's Def and SpD are equal. (v1.81.0 to v1.95.0 showed the Speed row alone.)
      const statRows = await page.evaluate(() =>
        ['own', 'foe'].map(side =>
          [...document.querySelectorAll(`#matchup-${side} .stat-box`)].map(box => {
            const css = getComputedStyle(box);
            return {
              text: `${box.querySelector('small').textContent}:${box.querySelector('strong').textContent}`,
              cue: box.dataset.stat,
              color: css.backgroundImage === 'none' ? css.backgroundColor : css.backgroundImage,
              whole: box.scrollWidth <= box.clientWidth,
              height: Math.round(box.getBoundingClientRect().height),
            };
          }),
        ),
      );
      const WHITE = 'rgb(255, 255, 255)',
        GREEN = 'rgb(201, 237, 214)',
        RED = 'rgb(243, 196, 196)';
      check(
        statRows[0].map(box => box.text).join() === '⚔️Atk:150,🛡️Def:150,⚔️SpA:150,🛡️SpD:150,Spe:150' &&
          /^⚔️Atk:~\d+,🛡️Def:~\d+,SpA:~\d+,SpD:~\d+,Spe:~\d+$/.test(statRows[1].map(box => box.text).join()) &&
          statRows[0].map(box => box.cue).join() === 'bad,,good,,' &&
          statRows[0].map(box => box.color).join('|') === [RED, WHITE, GREEN, WHITE, WHITE].join('|') &&
          statRows[1].every(box => box.cue === '' && box.color === WHITE) &&
          statRows.flat().every(box => box.whole && box.height === 20),
        `Each panel shows its own Pokémon's Atk, Def, SpA and SpD above its Speed, yours exact and theirs estimated, in white boxes of one line with ⚔️ in the higher attacking stat and 🛡️ in the higher defending stat; a ⚔️ box is red when the other Pokémon's 🛡️ is in its row, green when it is not, and white when the other's two defenses are equal; nothing is cut: ${JSON.stringify(statRows.map(side => side.map(box => `${box.text}:${box.cue}`)))}`,
      );
      // v1.96.0 (Martin, 2026-12-28: "the "Timer on" placeholder is not styled properly. it pops outside of the box
      // holding it when the box shrinks. Fix that bug."): the words stand whole inside the timer's box, which is as
      // tall as it is with a clock in it.
      const timerWords = await page.evaluate(() => {
        const timer = document.querySelector('#battle-timer'),
          value = document.querySelector('#timer-value'),
          box = timer.getBoundingClientRect(),
          words = value.getBoundingClientRect(),
          panel = document.querySelector('#matchup-own').getBoundingClientRect();
        const withWords = box.height;
        const kept = value.textContent;
        value.textContent = '2:30';
        value.dataset.words = 'false';
        const withClock = timer.getBoundingClientRect().height;
        value.textContent = kept;
        value.dataset.words = 'true';
        return {
          text: kept,
          inside: words.right <= box.right - 2 && words.left >= box.left,
          whole: value.scrollWidth <= value.clientWidth,
          inPanel: box.right <= panel.right,
          sameHeight: Math.abs(withWords - withClock) < 0.5,
        };
      });
      check(
        timerWords.text === 'Timer on' &&
          timerWords.inside &&
          timerWords.whole &&
          timerWords.inPanel &&
          timerWords.sameHeight,
        `The words "Timer on" stand whole inside the timer's box, the box stays inside your side panel, and it is as tall with the words as with a clock: ${JSON.stringify(timerWords)}`,
      );
      check(
        (await page.locator('#matchup-own .speed-badge').count()) === 1 &&
          (await page.locator('#matchup-foe .speed-badge').count()) === 1 &&
          ((await page.locator('#matchup-own .speed-badge').innerText()).includes('1') !==
            (await page.locator('#matchup-foe .speed-badge').innerText()).includes('1') ||
            (await page.locator('.speed-badge[data-first=true]').count()) === 2),
        'Exactly one side moves first unless tied',
      );
      await page.locator('#switch-2').focus();
      check(
        (await panelNames('#matchup-own'))[0] === 'Palossand' &&
          (await page.locator('.move-preview').count()) === 4 &&
          !(await page.locator('#move-1').isVisible()) &&
          (await page.locator('.move-preview strong').allInnerTexts()).includes('Earth Power'),
        'Cursor on a bench Pokémon previews its moves and matchup',
      );
      check(
        (await page.locator('#tera .tera-type').innerText()) === 'Water' &&
          (await page.locator('#tera .tera-gem').getAttribute('src')) === './tera/TeraWater.png' &&
          (await page.locator('#tera .tera-gem').evaluate(gem => gem.decode().then(() => gem.naturalWidth > 0))),
        'The Tera button follows the previewed Pokémon, name plus the gem kept in the repository',
      );
      check(
        (await page.locator('.form-tag').count()) === 0 &&
          (await page.evaluate(() => {
            const name = document.querySelector('#switch-1 .mon-name');
            return name.scrollWidth <= name.clientWidth + 1;
          })),
        'Roster names fit; no region tags on the demo team',
      );
      await pad(page, 5);
      await pad(page, 4);
      await page.locator('#switch-2').focus();
      await pad(page, 13);
      check(
        /^preview-move-\d$/.test(await page.evaluate(() => document.activeElement.id)) &&
          (await page.locator('.move-preview').count()) === 4,
        'The cursor can move onto a previewed move without ending the preview',
      );
      check(
        (await page.evaluate(() => getComputedStyle(document.querySelector('#preview-move-1')).opacity)) === '1',
        'Previewed moves are not grayed out',
      );
      await pad(page, 1);
      check(
        (await page.locator('.move-preview').count()) === 4 &&
          !(await page.locator('#notice').innerText()).includes('selected'),
        'Pressing a previewed move selects nothing',
      );
      await page.locator('#switch-2').focus();
      await pad(page, 12);
      check(
        (await page.locator('.move-preview').count()) === 4 &&
          /^preview-move-\d$/.test(await page.evaluate(() => document.activeElement.id)) &&
          (await page.evaluate(() => getComputedStyle(document.querySelector('.move-preview')).borderTopStyle)) ===
            'solid',
        "Up from the bench lands on the benched Pokémon's moves, drawn solid and gray",
      );
      await pad(page, 2);
      check(
        (await page.locator('#modal').isVisible()) && (await page.locator('#modal-title').innerText()) !== '',
        "R3 on a grayed preview move opens that move's info",
      );
      await pad(page, 0);
      check(
        (await page.locator('.move-preview').count()) === 4 &&
          /^preview-move-\d$/.test(await page.evaluate(() => document.activeElement.id)),
        'Closing the info returns to the preview move; the preview stays',
      );
      // v1.95.0 (Martin, 2026-12-28: "i think it should do nothing both on their side and my dside"): B on a Pokémon
      // of your bench does nothing, and the bottom right trigger (ZR, button 7) ends the preview. Until v1.94.0 B
      // went back to your first move.
      await page.locator('#switch-2').focus();
      await pad(page, 0);
      const bOnBench = `${await page.locator('.move-preview').count()}:${await page.evaluate(() => document.activeElement.id)}`;
      await pad(page, 7);
      check(
        bOnBench === '4:switch-2' &&
          (await page.locator('.move-preview').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id === 'move-1')),
        `B on a bench Pokémon does nothing and its moves stay in the move row; the bottom right trigger returns to the active Pokémon's first move and ends the preview: ${bOnBench}`,
      );
      await page.locator('#switch-2').focus();
      await pad(page, 4);
      check(
        (await page.locator('.move-preview').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id === 'move-1')) &&
          (await page.locator('#tera').getAttribute('aria-pressed')) === 'false',
        "The top left bumper on an own bench Pokémon returns to the active Pokémon's first move and ends the preview",
      );
      await page.locator('#switch-2').focus();
      await pad(page, 5);
      await page.locator('#opponent-3').focus();
      await pad(page, 8);
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#opponent-roster').isVisible()) &&
          !(await page.locator('#roster').isVisible()),
        'B in a menu opened from the opponent row only closes the menu and keeps the opponent row',
      );
      // B on one of their Pokémon does nothing (v1.95.0); the top left bumper (button 4) goes to your own row.
      await page.locator('#opponent-3').focus();
      await pad(page, 0);
      const bOnTheirs = `${await page.locator('#opponent-roster').isVisible()}:${await page.evaluate(() => document.activeElement.id)}`;
      await pad(page, 4);
      check(
        bOnTheirs === 'true:opponent-3' &&
          (await page.locator('#roster').isVisible()) &&
          !(await page.locator('#opponent-roster').isVisible()) &&
          (await page.locator('.move-preview').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id === 'move-1')),
        `B on an opponent does nothing and their row stays; the top left bumper flips to the own row and returns to the active Pokémon's first move: ${bOnTheirs}`,
      );
      await pad(page, 5);
      await page.locator('#opponent-3').focus();
      await pad(page, 4);
      check(
        (await page.locator('.move-preview').count()) === 0 &&
          (await page.locator('#move-1').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id === 'move-1')),
        "The top left bumper on an opponent returns to the active Pokémon's first move and ends the preview",
      );
      check(
        (await page.locator('#roster').isVisible()) && !(await page.locator('#opponent-roster').isVisible()),
        'The top left bumper on an opponent flips the team row back to the own side',
      );
      await page.locator('#switch-1').focus();
      check(
        (await page.locator('#tera .tera-type').innerText()) === 'Psychic',
        "Leaving the preview restores the active Pokémon's Tera type",
      );
      check(
        (await page.locator('.info-facts > div[data-cue]:not([data-cue=""])').count()) === 0,
        'No stale cue borders remain outside the panels',
      );
      check((await height(page, '#switch-1')) >= 60, 'Roster buttons are at least 60px tall');
      check((await height(page, '#switch-1 .team-hp')) >= 8, 'Roster HP bars are at least 8px tall');
      check(
        (await page.locator('#switch-4').getAttribute('data-fainted')) === 'true' &&
          (await page.locator('#switch-4').getAttribute('aria-label')).includes('Fainted') &&
          (await page.locator('#switch-4 .status-tag').count()) === 0,
        'Fainted Pokémon are styled and announced, with no tag or numbers',
      );
      await page.screenshot({path: `test-results/${engineName}-battle-${viewport.width}-${viewport.height}.png`});
      check(
        !(await fit(page)).length,
        `Battle and header controls fit ${viewport.width}×${viewport.height}: ${await fit(page)}`,
      );
      await page.locator('#switch-1').focus();
      await pad(page, 8);
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.locator('#modal-title').innerText()) === 'Menu' &&
          (await page
            .locator(
              '#modal #stats, #modal #replays, #modal #typechart, #modal #controls, #modal #options, #modal #admin',
            )
            .count()) === 6 &&
          // v1.96.0: six buttons in two rows of three (nine in three rows before); Errors, Setup, Controller check and
          // GitHub are in the Admin view.
          (await page.locator('.menu-grid button').allInnerTexts()).join(',') ===
            'Ladder stats,Replays,Type chart,Controls,Options,Admin' &&
          (await page.locator('#modal #errors, #modal #setup, #modal #diagnostics, #modal #github').count()) === 0 &&
          (await page.evaluate(() => {
            const box = id => document.querySelector(id).getBoundingClientRect();
            return (
              ['#replays', '#typechart'].every(id => box(id).top === box('#stats').top) &&
              box('#stats').left < box('#replays').left &&
              box('#replays').left < box('#typechart').left &&
              box('#controls').top > box('#stats').top &&
              box('#controls').left === box('#stats').left &&
              ['#options', '#admin'].every(id => box(id).top === box('#controls').top) &&
              box('#options').left === box('#replays').left &&
              box('#admin').left === box('#typechart').left &&
              box('#admin').width === box('#stats').width
            );
          })),
        'Select opens a menu modal with Ladder stats, Replays and Type chart on the first row and Controls, Options and Admin on the second, and no Errors, Setup, Controller check, GitHub, Chat, Source, battle buttons or Open replay',
      );
      check(
        (await rowCentered(page, 'stats', 'typechart')) &&
          (await rowCentered(page, 'controls', 'admin')) &&
          (await page.evaluate(
            () =>
              new Set(
                [...document.querySelectorAll('.menu-grid button')].map(button => {
                  const box = button.getBoundingClientRect();
                  return `${Math.round(box.width)}x${Math.round(box.height)}`;
                }),
              ).size,
          )) === 1,
        'Every row of the Select menu sits in the middle of the menu, three buttons a row, and every button is the same size',
      );
      // v1.92.0 (Martin, 2026-12-27: "Should we save a certain amount of recent games' replays automatically?", "game
      // (1st 2nd 3rd), oiur name vs. their name, and time and date", "we only want 1 page" and "lets do 7 or 6"): the
      // Replays view lists the saved replays, the newest first, seven rows a page, laid out like the team list's.
      // Nine are saved here by hand, so the two oldest stand on a second page (v1.94.0: the app keeps the last 50,
      // and Left and Right turn the page as in the team list; in v1.92.0 and v1.93.0 it kept seven on one page).
      await page.evaluate(() => {
        const at = (day, hour, minute) => new Date(new Date().getFullYear(), 5, day, hour, minute).getTime();
        localStorage.setItem(
          'ps-mve-replays',
          JSON.stringify(
            Array.from({length: 9}, (_, number) => ({
              url: `https://replay.pokemonshowdown.com/gen9championsvgc2026regmcbo3-90${number}`,
              own: 'mepc36363636',
              foe: `Rival ${number + 1}`,
              // v1.93.0: your own Pokémon in the battle, the four brought in a VGC battle and six in a random one.
              // The newest replay has none, as one saved before v1.93.0.
              pokemon:
                number === 0
                  ? undefined
                  : number < 3
                    ? ['Rillaboom', 'Starmie', 'Wyrdeer', 'Feraligatr']
                    : ['Grumpig', 'Palossand', 'Excadrill', 'Amoonguss', 'Breloom', 'Iron Hands'],
              format: number < 3 ? 'VGC Reg M-C Bo3' : 'Random Battle',
              // v1.103.0: the name of the team sent for a VGC battle. The newest replay has none, as one saved
              // before v1.103.0, and a random battle never has one.
              team:
                number === 1 ? 'Sun room v3' : number === 2 ? 'Rain balance with Pelipper and Archaludon' : undefined,
              game: number < 3 ? 3 - number : 0,
              result: ['won', 'lost', 'tied'][number % 3],
              time: at(20 - number, 15, 4),
            })),
          ),
        );
        window.openedLinks = [];
        window.realOpen = window.open;
        window.open = link => window.openedLinks.push(link);
      });
      const replaysView = () =>
        page.evaluate(() => ({
          title: document.querySelector('#modal-title').textContent,
          view: document.querySelector('#modal').dataset.view,
          // v1.103.0: a row is the button with their name, the format, the icons, your team's name, the result and
          // the time. The icons have no words, so a row reads as its five cells of words.
          rows: [...document.querySelectorAll('#replay-list > button[id^="replay-"]')].map(button => {
            const cells = [button];
            for (let at = 0; at < 6; at++) cells.push(cells.at(-1).nextElementSibling);
            // v1.105.0: the star's cell stands right after the button; replays-view.mjs reads it.
            return cells
              .filter(cell => !['team-six', 'replay-star'].includes(cell.className))
              .map(cell => cell.textContent.trim())
              .join(' | ');
          }),
          // v1.103.0: a row of headers stands over the list, one over each column.
          headers: [...document.querySelectorAll('#replay-list > .replay-head')].map(head => head.textContent).join(),
          // The columns stand in this order, the button, the icons and the time as in the team list (v1.93.0), and
          // each header starts where its column starts and stands above the first row.
          columns: (() => {
            const cells = [...document.querySelectorAll('#replay-list > *')],
              heads = cells.slice(0, 7).map(cell => cell.getBoundingClientRect()),
              first = cells.slice(7, 14);
            const places = first.map(cell => Math.round(cell.getBoundingClientRect().left));
            return (
              first.map(cell => (cell.tagName === 'BUTTON' ? 'button' : cell.className)).join() ===
                'button,replay-star,team-used,team-six,team-used,team-used,team-used' &&
              places.every((left, at) => !at || left > places[at - 1]) &&
              heads.every((head, at) => Math.round(head.left) === places[at]) &&
              heads.every(head => head.bottom <= first[0].getBoundingClientRect().top)
            );
          })(),
          // v1.103.0: no words of a column end in dots but a user name or a team's name that is too long for its
          // column: the format, the result and the time always show whole, and so does every header.
          cut: [...document.querySelectorAll('#replay-list > .team-used, #replay-list > .replay-head')]
            .filter(cell => cell.scrollWidth > cell.clientWidth)
            .map(cell => cell.textContent)
            .join(),
          // v1.93.0: each row's icons, by the names their cell says, and how the icons of the first full row lie.
          icons: [...document.querySelectorAll('#replay-list > button[id^="replay-"]')].map(button => {
            const cell = button.nextElementSibling.nextElementSibling.nextElementSibling;
            return `${cell.className}:${cell.getAttribute('aria-label')}:${cell.querySelectorAll('.picon').length}`;
          }),
          iconRow: (() => {
            const cell = document.querySelector('#replay-4')?.nextElementSibling.nextElementSibling.nextElementSibling,
              icons = [...(cell?.querySelectorAll('.picon') || [])].map(icon => icon.getBoundingClientRect()),
              box = cell?.getBoundingClientRect();
            return {
              lines: new Set(icons.map(icon => Math.round(icon.top))).size,
              inside: icons.every(icon => icon.left >= box.left - 1 && icon.right <= box.right + 1),
              afterButton: !!box && box.left >= document.querySelector('#replay-4').getBoundingClientRect().right,
              // v1.103.0: the icons are three quarters of their size, so six stand on one line beside five other columns.
              width: Math.round(icons[0]?.width || 0),
            };
          })(),
          places: document.querySelectorAll('#replay-list > button').length,
          // The color of each row's result word (v1.94.0): Won, Lost and Tie are the first three rows here.
          resultColors: [...document.querySelectorAll('#replay-list > button[id^="replay-"]')]
            .slice(0, 3)
            .map(
              button =>
                getComputedStyle(
                  button.nextElementSibling.nextElementSibling.nextElementSibling.nextElementSibling.nextElementSibling,
                ).color,
            )
            .join(' '),
          status: document.querySelector('#replays-status')?.textContent || '',
          arrows: ['before', 'after'].map(side => document.querySelector('#replays-status')?.dataset[side]).join(),
          focus: document.activeElement.id,
          close: document.querySelector('#modal-close').getClientRects().length,
        }));
      await page.locator('#replays').focus();
      await pad(page, 1);
      const replaysFirst = await replaysView();
      const replaysFit = await fit(page);
      const replayWalk = [];
      let replaysSecond = null;
      // Up on the first row, Down twice, A, Left on the first page, Right, Right on the last page, Down on its last
      // row, Left, then Down six times: every end is an end.
      for (const button of [12, 13, 13, 1, 14, 15, 15, 13, 14, 13, 13, 13, 13, 13, 13]) {
        await pad(page, button);
        const now = await replaysView();
        replayWalk.push(`${now.focus.replace('replay-', '')}@${now.status.replace('Page ', '').replace(' of 2', '')}`);
        if (button === 15) replaysSecond = now;
      }
      const openedLinks = await page.evaluate(() => {
        const links = window.openedLinks;
        window.open = window.realOpen;
        return links.join();
      });
      await pad(page, 0);
      check(
        replaysFirst.title === 'Replays' &&
          replaysFirst.view === 'replays' &&
          replaysFirst.rows.join(' / ') ===
            'Rival 1 | Reg M-C Bo3, Game 3 |  | Won | Jun 20, 3:04 PM / Rival 2 | Reg M-C Bo3, Game 2 | Sun room v3 | Lost | Jun 19, 3:04 PM / Rival 3 | Reg M-C Bo3, Game 1 | Rain balance with Pelipper and Archaludon | Tie | Jun 18, 3:04 PM / Rival 4 | Random Battle | N/A | Won | Jun 17, 3:04 PM / Rival 5 | Random Battle | N/A | Lost | Jun 16, 3:04 PM / Rival 6 | Random Battle | N/A | Tie | Jun 15, 3:04 PM / Rival 7 | Random Battle | N/A | Won | Jun 14, 3:04 PM' &&
          replaysFirst.headers === 'Opponent,Format,Mons,Team Name,Result,Time' &&
          replaysFirst.columns &&
          replaysFirst.cut === 'Rain balance with Pelipper and Archaludon' &&
          replaysFirst.places === 7 &&
          replaysFirst.resultColors === 'rgb(20, 107, 54) rgb(156, 30, 38) rgb(104, 116, 129)' &&
          replaysFirst.status === 'Page 1 of 2' &&
          replaysFirst.arrows === 'false,true' &&
          replaysFirst.icons.join(' / ') ===
            'team-six::0 / team-six:Rillaboom, Starmie, Wyrdeer, Feraligatr:4 / team-six:Rillaboom, Starmie, Wyrdeer, Feraligatr:4 / team-six:Grumpig, Palossand, Excadrill, Amoonguss, Breloom, Iron Hands:6 / team-six:Grumpig, Palossand, Excadrill, Amoonguss, Breloom, Iron Hands:6 / team-six:Grumpig, Palossand, Excadrill, Amoonguss, Breloom, Iron Hands:6 / team-six:Grumpig, Palossand, Excadrill, Amoonguss, Breloom, Iron Hands:6' &&
          replaysFirst.iconRow.lines === 1 &&
          replaysFirst.iconRow.inside &&
          replaysFirst.iconRow.afterButton &&
          replaysFirst.focus === 'replay-1' &&
          replaysFirst.close === 0 &&
          replaysFit,
        `The Replays view of the Select menu lists the seven newest saved replays on its first page, under a page line and a row of headers (Opponent, Format, Mons, Team Name, Result, Time), each header over its column: a button with their user name alone, then the format and the game's number, then the icons of your own Pokémon on one line (four of a VGC battle, six of a random battle, none of a replay saved without them), then your team's name (N/A in a random battle, nothing for a VGC replay saved without it), then Won in green, Lost in red or Tie in gray, then the day and the time with a comma between them; only a team's name too long for its column ends in dots; the cursor is on the newest, there is no × for the controller, and nothing scrolls: ${JSON.stringify(replaysFirst)}`,
      );
      check(
        replayWalk.join() === '1@1,2@1,3@1,3@1,3@1,2@2,2@2,2@2,2@1,3@1,4@1,5@1,6@1,7@1,7@1' &&
          openedLinks === 'https://replay.pokemonshowdown.com/gen9championsvgc2026regmcbo3-902' &&
          replaysSecond.status === 'Page 2 of 2' &&
          replaysSecond.arrows === 'true,false' &&
          replaysSecond.rows.length === 2 &&
          replaysSecond.rows[0].startsWith('Rival 8 | Random Battle | N/A | ') &&
          replaysSecond.places === 7 &&
          (await page.evaluate(() => document.querySelector('#modal').dataset.view)) === 'menu' &&
          (await page.evaluate(() => document.activeElement.id)) === 'replays',
        `In the Replays view Up on the first row and Down on a page's last row go nowhere, A opens the replay under the cursor in a new tab, Right shows the next page with the cursor on its last row when the page is shorter, Left shows the page before, the first and the last page are ends, and B goes back to the Select menu with the cursor on Replays: ${replayWalk.join()} ${openedLinks} ${JSON.stringify(replaysSecond)}`,
      );
      // v1.96.0 (Martin, 2026-12-28: "Id also like to reduce the number of buttons in this menu. We should shoot for
      // 5 or 6. I think we can fold some into an admin menu, like github and controlelr check"): the Select menu has
      // six buttons in two rows of three, and Errors, Setup, Controller check and GitHub are in the Admin view, three
      // in its first row and GitHub alone in the middle of its second. B in the Admin view goes back to the Select
      // menu with the cursor on Admin.
      const menuButtons = () =>
        page.evaluate(() => {
          const grid = document.querySelector('#modal-body .menu-grid').getBoundingClientRect();
          return [...document.querySelectorAll('#modal-body .menu-grid > button')].map(button => {
            const box = button.getBoundingClientRect();
            return `${button.id}:${button.textContent}:${Math.round(box.top - grid.top)}:${Math.round(box.left + box.width / 2 - grid.left - grid.width / 2)}`;
          });
        });
      const selectButtons = await menuButtons();
      await page.locator('#options').focus();
      await pad(page, 12);
      const upFromOptions = await page.evaluate(() => document.activeElement.id);
      await pad(page, 13);
      const downAgain = await page.evaluate(() => document.activeElement.id);
      await page.locator('#admin').focus();
      await pad(page, 1);
      const adminView = {
        title: await page.locator('#modal-title').innerText(),
        view: await page.evaluate(() => document.querySelector('#modal').dataset.view),
        focus: await page.evaluate(() => document.activeElement.id),
        buttons: await menuButtons(),
        fits: (await fit(page)).length === 0,
      };
      const rows = buttons => [...new Set(buttons.map(button => button.split(':')[2]))].length;
      check(
        selectButtons.map(button => button.split(':').slice(0, 2).join(':')).join() ===
          'stats:Ladder stats,replays:Replays,typechart:Type chart,controls:Controls,options:Options,admin:Admin' &&
          rows(selectButtons) === 2 &&
          selectButtons.every((button, at) => button.split(':')[3] === selectButtons[at % 3].split(':')[3]) &&
          upFromOptions === 'replays' &&
          downAgain === 'options',
        `The Select menu has six buttons in two rows of three, Ladder stats, Replays and Type chart over Controls, Options and Admin, and Up and Down go between the rows: ${selectButtons.join(' ')} ${upFromOptions} ${downAgain}`,
      );
      check(
        adminView.title === 'Admin' &&
          adminView.view === 'admin' &&
          adminView.focus === 'errors' &&
          adminView.buttons.map(button => button.split(':').slice(0, 2).join(':')).join() ===
            'errors:Errors,setup:Setup,diagnostics:Controller check,github:GitHub' &&
          rows(adminView.buttons) === 2 &&
          adminView.buttons[3].split(':')[3] === '0' &&
          adminView.buttons[1].split(':')[3] === '0' &&
          adminView.fits,
        `Admin opens the Admin view with the cursor on Errors: Errors, Setup and Controller check in one row and GitHub alone in the middle of the next, with nothing to scroll: ${JSON.stringify(adminView)}`,
      );
      const popup = page.waitForEvent('popup', {timeout: 5000});
      await page.locator('#github').focus();
      await pad(page, 1);
      const opened = await popup;
      check(
        opened.url() === 'https://github.com/mepc36/pokemon-showdown-skins' &&
          (await page.locator('#modal-title').innerText()) === 'Admin',
        `GitHub opens the repository in a new tab and leaves the Admin view open: ${opened.url()}`,
      );
      await opened.close();
      await pad(page, 12);
      const upFromGitHub = await page.evaluate(() => document.activeElement.id);
      // B in Setup comes back to the Admin view with the cursor on Setup; B there goes back to the Select menu with
      // the cursor on Admin.
      await page.locator('#setup').focus();
      await pad(page, 1);
      const inSetup = await page.evaluate(() => document.querySelector('#modal').dataset.view);
      await pad(page, 0);
      const backInAdmin = await page.evaluate(
        () => `${document.querySelector('#modal').dataset.view}:${document.activeElement.id}`,
      );
      await pad(page, 0);
      const backInMenu = await page.evaluate(
        () => `${document.querySelector('#modal').dataset.view}:${document.activeElement.id}`,
      );
      check(
        upFromGitHub === 'setup' && inSetup === 'setup' && backInAdmin === 'admin:setup' && backInMenu === 'menu:admin',
        `Up from GitHub lands on the button above it; B in Setup goes back to the Admin view with the cursor on Setup, and B there goes back to the Select menu with the cursor on Admin: ${upFromGitHub} ${inSetup} ${backInAdmin} ${backInMenu}`,
      );
      // Type chart: our own table, drawn from the type data, fills the view without scrolling, and B goes back to the menu.
      await page.locator('#typechart').focus();
      await pad(page, 1);
      await page.waitForSelector('table.type-chart');
      const chart = await page.evaluate(() => {
        const table = document.querySelector('.type-chart'),
          box = table.getBoundingClientRect(),
          body = document.querySelector('#modal-body');
        const types = [...table.querySelectorAll('thead th[data-type]')].map(cell => cell.textContent);
        const cell = (attacker, defender) => {
          const found = [...table.querySelectorAll('tbody tr')]
            .find(row => row.querySelector('th').textContent === attacker)
            .querySelectorAll('td')[types.indexOf(defender)];
          return `${found.textContent}|${getComputedStyle(found).backgroundColor}`;
        };
        return {
          title: document.querySelector('#modal-title').innerText,
          types: types.length,
          rows: table.querySelectorAll('tbody tr').length,
          images: document.querySelectorAll('#modal img').length,
          fireGrass: cell('Fire', 'Grass'),
          fireWater: cell('Fire', 'Water'),
          normalGhost: cell('Normal', 'Ghost'),
          fireNormal: cell('Fire', 'Normal'),
          tint: getComputedStyle(table.querySelector('tbody th[data-type="Water"]')).backgroundColor,
          top: box.top,
          bottom: box.bottom,
          left: box.left,
          right: box.right,
          scrolls: body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1,
          rowHeight: table.querySelector('tbody tr').getBoundingClientRect().height,
        };
      });
      check(
        chart.title === 'Type chart' &&
          chart.types === 18 &&
          chart.rows === 18 &&
          chart.images === 0 &&
          chart.fireGrass === '2|rgb(201, 237, 214)' &&
          chart.fireWater === '½|rgb(243, 196, 196)' &&
          chart.normalGhost === '0|rgb(74, 85, 96)' &&
          chart.fireNormal === '|rgb(255, 255, 255)' &&
          chart.tint === 'rgb(212, 227, 250)' &&
          chart.top >= 0 &&
          chart.bottom <= viewport.height &&
          chart.left >= 0 &&
          chart.right <= viewport.width &&
          !chart.scrolls &&
          chart.rowHeight >= 20 &&
          !(await fit(page)).length,
        `Type chart is our own 18 by 18 table in the app's colors (2 green, ½ red, 0 dark, 1 empty), inside the screen without scrolling at ${viewport.width}×${viewport.height}: ${JSON.stringify(chart)} ${await fit(page)}`,
      );
      await page.screenshot({path: `test-results/${engineName}-type-chart-${viewport.width}-${viewport.height}.png`});
      await pad(page, 0);
      // v1.83.0 (Martin, 2026-12-26: "Pressing b to return to select menu from one of its submenus puts cursor back on
      // first button (ladder stats), not on the submenu button we were just looking at"): the cursor lands on the
      // button that opened the view. Before, it landed on Ladder stats.
      check(
        (await page.locator('#modal-title').innerText()) === 'Menu' &&
          (await page.evaluate(() => document.activeElement.id)) === 'typechart',
        `B on the Type chart goes back to the Select menu, with the cursor on the Type chart button: ${await page.evaluate(() => document.activeElement.id)}`,
      );
      await pad(page, 0);
      await pad(page, 9);
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.locator('#modal-title').innerText()) === 'Battle' &&
          (await page.locator('#modal-body button').allInnerTexts()).join(',') === 'Connect to Showdown' &&
          (await page.evaluate(() => document.activeElement.id)) === 'primary' &&
          (await rowCentered(page, 'primary')) &&
          (await startLayout(page)) &&
          (await page.evaluate(() => {
            const button = document.querySelector('#primary').getBoundingClientRect(),
              body = document.querySelector('#modal-body').getBoundingClientRect();
            return Math.abs(button.width - (body.width - 48) / 3) < 1;
          })),
        'Before the app is connected, Start opens a menu with one button, Connect to Showdown, in the middle of the menu (v1.91.0; at the left in v1.83.0 to v1.90.0) at the size of a Select menu button, with the cursor on it: no Format, no Challenge User, no Forfeit',
      );
      await pad(page, 0);
      check((await page.locator('dialog[open]').count()) === 0, 'B closes the battle menu');
      await pad(page, 9);
      await pad(page, 9);
      check((await page.locator('dialog[open]').count()) === 0, 'Start pressed again closes the battle menu');
      await pad(page, 8);
      await pad(page, 8);
      check((await page.locator('dialog[open]').count()) === 0, 'Select pressed again closes the Select menu');
      await pad(page, 8);
      check(!(await fit(page)).length, `Menu has no scrolling: ${await fit(page)}`);
      await page.screenshot({path: `test-results/${engineName}-menu-${viewport.width}-${viewport.height}.png`});
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-1',
        'B closes the menu and returns to the battle choices',
      );
      // Both rings at rest (v1.79.0): earlier steps left them on Pokémon of the bench.
      await settled(page, async () => {
        const {app} = await import('/src/app-state.js');
        app.ownRing = null;
        app.foeRing = null;
      });
      await page.locator('#move-1').focus();
      await pad(page, 5);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#opponent-roster').isVisible()) &&
          (await page.evaluate(
            () => document.activeElement.id === 'opponent-1' && document.activeElement.dataset.active === 'true',
          )) &&
          (await page.locator('.move-preview').count()) === 4,
        "The top right bumper from the move row flips to the opponent row, shows their active Pokémon's moves and focuses that Pokémon",
      );
      await page.locator('#opponent-3').focus();
      await pad(page, 5);
      check(
        await page.evaluate(
          () => document.activeElement.id === 'opponent-1' && document.activeElement.dataset.active === 'true',
        ),
        'The top right bumper on the opponent side returns to their active Pokémon',
      );
      await page.locator('#opponent-3').focus();
      await pad(page, 1);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'opponent-3',
        'A on an opponent roster button does nothing; only Y opens the page',
      );
      await flip(page);
      await page.locator('#switch-1').focus();
      await pad(page, 1);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-1',
        "A on your active Pokémon's roster button does nothing",
      );
      await page.locator('#switch-4').focus();
      await pad(page, 1);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-4',
        "A on a fainted Pokémon's roster button does nothing",
      );
      await pad(page, 2);
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.locator('#modal-title').innerText()).includes('Breloom'),
        "Y still opens that Pokémon's page",
      );
      await pad(page, 0);
      await pad(page, 5);
      await pad(page, 4);
      await page.keyboard.press('t');
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        "The top left bumper flips back to the own side on the active Pokémon's first move; T does nothing",
      );
      const fieldBefore = await page.locator('#arena').evaluate(el => el.getBoundingClientRect().width);
      await page.keyboard.press('Tab');
      check(
        (await page.evaluate(() => document.activeElement.id)) === 'stats' &&
          (await page
            .locator('.menu-grid button')
            .first()
            .evaluate(el => el.id)) === 'stats',
        'The menu opens with Ladder stats as the first button and focused',
      );
      await pad(page, 5);
      check(
        (await page.locator('#modal-title').innerText()) === 'Menu',
        'A bumper does nothing while the menu is open',
      );
      // An error in the app's code replaces the open view with the error view; B returns to the battle screen.
      await page.evaluate(() => {
        setTimeout(() => {
          throw new Error('Test failure 1');
        }, 0);
      });
      await page.waitForFunction(() => document.querySelector('#modal').dataset.view === 'error');
      check(
        (await page.locator('#modal-title').innerText()) === 'Error' &&
          (await page.locator('.error-entry p').innerText()) === 'Error: Test failure 1' &&
          (await page.locator('.error-stack').count()) === 1 &&
          (await page.locator('dialog[open]').count()) === 1,
        'An error opens the error view at once, over the menu that was open, with its exact message and stack',
      );
      await page.waitForTimeout(4000);
      check(
        (await page.evaluate(() => document.querySelector('#modal').dataset.view)) === 'error',
        'The error view stays until dismissed',
      );
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        'B dismisses the error view and the cursor returns to where it was before the menu',
      );
      await page.keyboard.press('Tab');
      await page.locator('#admin').click();
      await page.locator('#errors').click();
      check(
        (await page.locator('#modal-title').innerText()) === 'Errors' &&
          (await page.locator('.error-entry').count()) === 1 &&
          (await page.locator('.error-entry p').innerText()) === 'Error: Test failure 1' &&
          (await page.locator('.error-stack').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'clear-errors' &&
          (await page.evaluate(() => document.querySelector('#modal-close').getClientRects().length)) === 0 &&
          (await page.locator('#modal-body [data-nav]').count()) === 1,
        'The Errors view lists the error and opens with the cursor on Clear, its one button; it shows no × for the controller',
      );
      await pad(page, 1);
      check(
        (await page.locator('.error-entry').count()) === 0 &&
          (await page.locator('#modal-body').innerText()).includes('No errors') &&
          (await page.locator('#clear-errors').isDisabled()),
        'Clear empties the list',
      );
      await pad(page, 0);
      check(
        (await page.locator('#modal-title').innerText()) === 'Admin' &&
          (await page.evaluate(() => document.activeElement.id)) === 'errors',
        'B on Errors goes back to the Admin view, which opened it (v1.96.0), with the cursor on the Errors button',
      );
      // The Errors view has four lines a page, and Up and Down turn the page (v1.87.0). Nine warnings make three pages.
      await settled(page, async () => {
        const {reportWarning} = await import('/src/views/errors.js');
        for (let line = 1; line <= 9; line++)
          reportWarning(
            `test-page-${line}`,
            line === 8 ? `Line 8 ${'is a long message that runs on and on. '.repeat(12)}` : `Line ${line} of nine.`,
          );
      });
      await page.locator('#errors').click();
      const errorsView = () =>
        page.evaluate(() => {
          const box = element => {
            const rect = element.getBoundingClientRect();
            return [rect.top, rect.bottom].map(Math.round).join('-');
          };
          const line = document.querySelector('#errors-page'),
            body = document.querySelector('#modal-body'),
            modal = document.querySelector('#modal').getBoundingClientRect();
          return {
            page: line.textContent,
            arrows: `${line.dataset.before},${line.dataset.after}`,
            lines: [...document.querySelectorAll('#errors-list .error-entry p')]
              .map(text => text.textContent.slice(0, 6))
              .join(),
            places: [...document.querySelectorAll('#errors-list > *')].map(place => box(place)).join(),
            pageLine: box(line),
            clear: box(document.querySelector('#clear-errors')),
            focus: document.activeElement.id,
            scrolls: body.scrollHeight > body.clientHeight + 1 || getComputedStyle(body).overflowY !== 'hidden',
            inside: document.querySelector('#clear-errors').getBoundingClientRect().bottom <= modal.bottom,
            close: document.querySelector('#modal-close').getClientRects().length,
          };
        });
      const firstErrors = await errorsView();
      await page.keyboard.press('ArrowUp');
      const upAtFirst = await errorsView();
      await page.keyboard.press('ArrowDown');
      const secondErrors = await errorsView();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowRight');
      const sideways = await errorsView();
      await page.keyboard.press('ArrowDown');
      const thirdErrors = await errorsView();
      await page.keyboard.press('ArrowDown');
      const downAtLast = await errorsView();
      await page.keyboard.press('ArrowUp');
      const backErrors = await errorsView();
      const sameLayout = [upAtFirst, secondErrors, sideways, thirdErrors, downAtLast, backErrors].every(
        view =>
          view.places === firstErrors.places &&
          view.pageLine === firstErrors.pageLine &&
          view.clear === firstErrors.clear &&
          view.focus === 'clear-errors' &&
          !view.scrolls &&
          view.inside &&
          view.close === 0,
      );
      check(
        firstErrors.page === 'Page 1 of 3' &&
          firstErrors.arrows === 'false,true' &&
          firstErrors.lines === 'Line 9,Line 8,Line 7,Line 6' &&
          firstErrors.focus === 'clear-errors' &&
          JSON.stringify(upAtFirst) === JSON.stringify(firstErrors) &&
          secondErrors.page === 'Page 2 of 3' &&
          secondErrors.arrows === 'true,true' &&
          secondErrors.lines === 'Line 5,Line 4,Line 3,Line 2' &&
          JSON.stringify(sideways) === JSON.stringify(secondErrors) &&
          thirdErrors.page === 'Page 3 of 3' &&
          thirdErrors.arrows === 'true,false' &&
          thirdErrors.lines === 'Line 1' &&
          JSON.stringify(downAtLast) === JSON.stringify(thirdErrors) &&
          backErrors.page === 'Page 2 of 3' &&
          firstErrors.places.split(',').length === 4 &&
          sameLayout &&
          !(await fit(page)).length,
        `The Errors view shows four lines a page, the newest first, with a page line and the cursor on Clear. Down shows the four before and Up the four after; the first and the last page are ends; Left and Right do nothing. The four places, the page line and Clear stand in one place on every page, a long message stays in its place, nothing scrolls, and no × shows: ${JSON.stringify([firstErrors, thirdErrors, sameLayout])}`,
      );
      await pad(page, 1);
      check(
        (await page.locator('.error-entry').count()) === 0 &&
          (await page.locator('#errors-page').innerText()) === '' &&
          (await page.locator('#clear-errors').isDisabled()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'modal',
        'Clear on a later page empties the list; the page line is empty and the cursor stands on the view itself',
      );
      await pad(page, 0);
      check(
        (await page.locator('#modal-title').innerText()) === 'Admin' &&
          (await page.evaluate(() => document.activeElement.id)) === 'errors',
        'B on the emptied Errors view goes back to the Admin view, with the cursor on the Errors button',
      );
      // B again goes back to the Select menu with the cursor on Admin, and a third B closes the menu.
      await pad(page, 0);
      check(
        (await page.locator('#modal-title').innerText()) === 'Menu' &&
          (await page.evaluate(() => document.activeElement.id)) === 'admin',
        'B on the Admin view goes back to the Select menu, with the cursor on the Admin button',
      );
      await pad(page, 0);
      // The chat is opened with the key C now that it has no menu button.
      await page.keyboard.press('c');
      const chatTitle = async () => page.locator('#modal-title').innerText();
      const turnCount = await page.locator('#hidden-log .inner > h2').count();
      // The fixture's last heading (Turn 16) has no lines under it, so the chat opens on the turn before it.
      const lastWithLines = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('#hidden-log .inner > *')];
        let title = 'Battle start';
        let lines = 0;
        let shown = 'Battle start';
        for (const node of nodes) {
          if (node.tagName === 'H2') {
            if (lines) shown = title;
            title = node.textContent;
            lines = 0;
          } else lines++;
        }
        return lines ? title : shown;
      });
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.evaluate(() => document.querySelector('#modal').dataset.view)) === 'chat' &&
          (await chatTitle()) === lastWithLines &&
          (await page.locator('.chat-turn').count()) === 1,
        `Chat opens a modal on the last turn with lines: ${await chatTitle()}`,
      );
      check(
        (await page.locator('#arena').evaluate(el => el.getBoundingClientRect().width)) === fieldBefore,
        'The field keeps its size while the chat is open',
      );
      const openedTitle = await chatTitle();
      await pad(page, 12);
      const upMoved = (await chatTitle()) !== openedTitle;
      check(
        turnCount < 2 || openedTitle === 'Battle start' || upMoved,
        `Up shows the previous turn: ${await chatTitle()}`,
      );
      const shownTitle = await chatTitle();
      await pad(page, 14);
      await pad(page, 15);
      // v1.51.0: the chat ends with the text box and Send on one row. The offline preview has no battle on a server, so both are switched off.
      const offRow = () =>
        page.evaluate(() => {
          const box = document.querySelector('#chat-text'),
            send = document.querySelector('#send-chat'),
            spot = el => {
              const r = el.getBoundingClientRect();
              return [r.left, r.top, r.width, r.height].map(Math.round).join(',');
            };
          return {
            box: spot(box),
            send: spot(send),
            off: box.disabled && send.disabled,
            focus: document.activeElement.id,
          };
        });
      const chatRowBefore = await offRow();
      check(
        (await chatTitle()) === shownTitle &&
          (await page.evaluate(() => document.querySelector('#modal').dataset.view)) === 'chat' &&
          chatRowBefore.off &&
          chatRowBefore.focus === 'modal',
        `With no battle on a server the chat's text box and Send are switched off, and the cursor stands on the view itself, which has no × for the controller: ${JSON.stringify(chatRowBefore)}`,
      );
      await pad(page, 13);
      check(!upMoved || (await chatTitle()) === openedTitle, 'Down returns to the opened turn');
      await pad(page, 13);
      check(
        (await chatTitle()) === 'Battle start',
        `Down from the newest turn with lines wraps to Battle start, skipping the empty current turn: ${await chatTitle()}`,
      );
      await pad(page, 12);
      check(
        (await chatTitle()) === lastWithLines,
        `Up from Battle start wraps back to the newest turn with lines: ${await chatTitle()}`,
      );
      const chatRowAfter = await offRow();
      check(
        chatRowAfter.box === chatRowBefore.box && chatRowAfter.send === chatRowBefore.send,
        `The chat's text box and Send keep their place and size from turn to turn: ${chatRowAfter.box} / ${chatRowAfter.send}`,
      );
      check(!(await fit(page)).length, `Chat turn fits without scrolling: ${await fit(page)}`);
      const chatBox = async () =>
        page.evaluate(() => {
          const r = document.querySelector('#modal').getBoundingClientRect();
          return `${Math.round(r.width)}x${Math.round(r.height)}`;
        });
      const sizeLatest = await chatBox();
      await pad(page, 12);
      const sizePrevious = await chatBox();
      await pad(page, 13);
      check(
        sizeLatest === sizePrevious &&
          (await page.evaluate(
            () =>
              document.querySelector('#modal').getBoundingClientRect().height >= Math.min(650, innerHeight - 24) - 1,
          )),
        `Chat modal keeps one size across turns: ${sizeLatest} vs ${sizePrevious}`,
      );
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        'B in the chat closes it, back on the battle screen',
      );
      await page.locator('#switch-1').focus();
      await pad(page, 2);
      await page.waitForSelector('#info-content');
      check(
        (await page.locator('[data-info-tab], .inspection-note').count()) === 0 &&
          (await page.locator('.inspection-footer').innerText()).includes('Page 1 / 2'),
        'Own Pokémon have the main page and the ability page: no Overview tab, no footnote',
      );
      check(
        (await page.locator('#modal-title').innerText()) === 'Grumpig · Lv 92',
        'R3 shows name and level without gender',
      );
      check(
        (await page.locator('.identity-hp strong').innerText()).startsWith('297/297 (100%)') &&
          (await page.locator('.identity-types .type-badge').innerText()) === 'Psychic',
        'Types and exact HP share the banner',
      );
      for (const label of ['Attack', 'Defense', 'Sp. Atk', 'Sp. Def']) {
        check(
          (await page
            .locator('.info-facts > div')
            .filter({has: page.getByText(label, {exact: true})})
            .locator('dd')
            .innerText()) === '150',
          `Exact private ${label} remains available`,
        );
      }
      check(
        (await page.locator('.compact-move').count()) === 4 &&
          (await page.locator('.compact-move button').count()) === 0,
        'Four compact moves cannot open a nested menu',
      );
      check(
        JSON.stringify(await page.locator('.stats-layout dt').allInnerTexts()) ===
          JSON.stringify(['Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed']) &&
          (await page.locator('.identity-speed').count()) === 0,
        'Stats read Attack, Defense, Sp. Atk, Sp. Def, Speed in one row',
      );
      check(
        JSON.stringify(await page.locator('.overview-layout > .info-facts dt').allInnerTexts()) ===
          JSON.stringify(['Ability', 'Item', 'Tera']) &&
          (await page.locator('.overview-layout > .info-facts').innerText()).includes('Thick Fat') &&
          !(await page.locator('#modal-body').innerText()).includes('IVs'),
        'Own overview reads Ability, Item, Tera, without the IV note',
      );
      check(
        (await height(page, '.overview-layout .compact-move')) >=
          0.85 * (await height(page, '.stats-layout .info-facts > div')),
        'R3 move entries are about as tall as the stat cells',
      );
      check(
        (await page
          .locator('.compact-moves')
          .evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)) === 4,
        'Known moves sit in one row of four',
      );
      // SKIP_REMOTE_ASSETS=1 skips this where the assets bucket is unreachable; CI always runs it, against the real bucket.
      if (viewport.height === 540 && !process.env.SKIP_REMOTE_ASSETS) {
        const icons = await settled(
          page,
          async assetsBase => {
            const {itemLabel} = await import('/src/info-components.mjs');
            const sprite = new Image();
            sprite.src = `${assetsBase}sprites/itemicons-sheet.png?v1`;
            await sprite.decode();
            const snapshot = await fetch('/data/gen9randombattle.json').then(r => r.json());
            const items = new Set(
              Object.values(snapshot.pokemon).flatMap(p =>
                Object.values(p.roles).flatMap(r => Object.keys(r.items || {})),
              ),
            );
            return {
              loaded: sprite.naturalWidth === 384,
              missing: [...items].filter(name => !itemLabel(name).includes('class="item-icon"')),
            };
          },
          ASSETS_BASE,
        );
        check(
          icons.loaded && !icons.missing.length,
          `Complete item sheet loads and covers every possible held item: ${icons.missing}`,
        );
      }
      check(!(await fit(page)).length, `Overview fits without scrolling: ${await fit(page)}`);
      await page.screenshot({path: `test-results/${engineName}-overview-${viewport.width}-${viewport.height}.png`});
      await pad(page, 13);
      check(
        (await page.locator('#modal-title').innerText()) === 'Grumpig · Lv 92' &&
          (await page.locator('.inspection-banner').innerText()).includes('297/297') &&
          (await page.locator('.identity-types .type-badge').innerText()) === 'Psychic' &&
          (await page.locator('.overview-layout').count()) === 0 &&
          (await page.locator('.ability-entry strong').innerText()) === 'Thick Fat' &&
          (await page.locator('.ability-entry .move-description').innerText()).length > 20 &&
          (await page.locator('.inspection-footer').innerText()).includes('Page 2 / 2'),
        `Down on an own Pokémon shows its ability page under the same title and banner: ${await page.locator('.ability-entry').innerText()}`,
      );
      check(!(await fit(page)).length, `The ability page fits without scrolling: ${await fit(page)}`);
      await page.screenshot({path: `test-results/${engineName}-ability-${viewport.width}-${viewport.height}.png`});
      await pad(page, 13);
      check(
        (await page.locator('.ability-entry').count()) === 1 &&
          (await page.locator('.inspection-footer').innerText()).includes('Page 2 / 2'),
        'Down on the ability page goes nowhere',
      );
      await pad(page, 12);
      check(
        (await page.locator('.overview-layout').count()) === 1 && (await page.locator('.ability-entry').count()) === 0,
        'Up on the ability page returns to the main page',
      );
      await pad(page, 12);
      check(
        (await page.locator('.overview-layout').count()) === 1 &&
          (await page.locator('.inspection-footer').innerText()).includes('Page 1 / 2'),
        'Up on the main page goes nowhere',
      );
      // Left and Right do nothing on a Pokémon's page (v1.61.0; Martin, 2026-12-07). Before, they went to the next Pokémon of
      // the same team, and the page's footer had "← Pokémon →" buttons that did the same.
      await pad(page, 15);
      const ownAfterRight = await page.locator('#modal-title').innerText();
      await pad(page, 14);
      await pad(page, 14);
      check(
        ownAfterRight.includes('Grumpig') &&
          (await page.locator('#modal-title').innerText()).includes('Grumpig') &&
          (await page.locator('.overview-layout').count()) === 1 &&
          !(await page.locator('.inspection-footer').innerText()).includes('Pokémon'),
        "Left and right on a Pokémon's page do nothing, and the page has no ← Pokémon → buttons",
      );
      await pad(page, 4);
      await pad(page, 5);
      await flip(page);
      await pad(page, 3);
      await pad(page, 11);
      check(
        (await page.locator('#modal-title').innerText()).includes('Grumpig') &&
          (await page.locator('#roster').isVisible()),
        'The bumpers, the side keys, X and R3 inside a page do nothing',
      );
      await pad(page, 2);
      check(
        !(await page.locator('#modal').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-1',
        'One Y closes the whole panel and restores the original roster focus',
      );
      await page.locator('#switch-6').focus();
      await pad(page, 2);
      check(
        (await page.locator('#modal-title').innerText()).includes('Iron Hands') &&
          /0(\/\d+)? \(0%\)/.test(await page.locator('.identity-hp').innerText()) &&
          !(await page.locator('.identity-hp').innerText()).includes('fnt'),
        `The page of the sixth, fainted Pokémon has a banner that reads zero HP and 0%, not fnt: ${await page.locator('.identity-hp').innerText()}`,
      );
      await pad(page, 14);
      await pad(page, 2);
      check(
        (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-6',
        'Left inside a page keeps your row, and closing lands on the opening button',
      );
      check(
        !(await page.locator('#arena .leftbar').isVisible()) && !(await page.locator('#arena .rightbar').isVisible()),
        'Renderer side bars are hidden',
      );
      await page.locator('#switch-1').focus();
      await page.locator('#move-2').focus();
      await pad(page, 2);
      check(
        (await page.locator('#modal-title').innerText()) === 'Shadow Ball' &&
          (await page.locator('#info-content').innerText()).includes('20%'),
        'R3 on a main move opens its detailed effects',
      );
      check(!(await fit(page)).length, `Move details fit: ${await fit(page)}`);
      check(
        await page.evaluate(() => {
          const layout = document.querySelector('.move-detail-layout');
          const desc = layout.querySelector('.move-description'),
            facts = layout.querySelector('.info-facts');
          const labels = [...facts.querySelectorAll('dt')].map(d => d.textContent);
          return (
            desc &&
            facts &&
            desc.getBoundingClientRect().bottom <= facts.getBoundingClientRect().top &&
            getComputedStyle(facts).gridTemplateColumns.split(' ').length === 3 &&
            labels.join('|') === '💥 Power|🎯 Accuracy|🔋 PP|🏃 Priority|🥊 Contact|👥 Target' &&
            /^(?:⚔️|✨|🌀)/u.test(document.querySelector('.move-banner strong').textContent)
          );
        }),
        'Move page: description on top, then two rows of three emoji-led fact boxes, category emoji in the banner',
      );
      await page.screenshot({path: `test-results/${engineName}-move-${viewport.width}-${viewport.height}.png`});
      const moveTitles = [];
      for (const button of [15, 15, 15, 14]) {
        await pad(page, button);
        moveTitles.push(await page.locator('#modal-title').innerText());
      }
      check(
        moveTitles.join('|') === 'Shadow Ball|Shadow Ball|Shadow Ball|Shadow Ball',
        `Left and right on a move page do nothing: ${moveTitles.join('|')}`,
      );
      await pad(page, 13);
      await pad(page, 12);
      check(
        (await page.locator('#modal-title').innerText()) === 'Shadow Ball',
        'Up and down do nothing on a move page',
      );
      await pad(page, 0);
      check(
        (await page.evaluate(() => document.activeElement.id)) === 'move-2',
        'B closes move details directly to the battle move',
      );
      await flip(page);
      await page.locator('#opponent-1').focus();
      await pad(page, 2);
      check(
        /^Landorus · Lv 76 · [✅❓] /u.test(await page.locator('#modal-title').innerText()) &&
          (await page.locator('.info-facts').first().innerText()).includes('Sheer Force') &&
          (await page.locator('.identity-hp').innerText()).includes('31%'),
        'Opponent title shows level and the role badge; cards show the revealed ability and last shown HP',
      );
      check(
        (await page.locator('.overview-layout').count()) === 1 &&
          (await page.evaluate(() =>
            [...document.querySelectorAll('.role-group')].every(
              group => group.querySelector('.role-heading') && group.querySelector('.compact-moves'),
            ),
          )) &&
          (await page.locator('.compact-move[data-revealed="true"]').count()) >= 1,
        'The opponent page uses the own-Pokémon layout, with revealed moves marked and no duplicate role tags',
      );
      // v1.57.0 and v1.58.0 (Martin, 2026-12-05: "make the font a lot bigger these are laughably hard to read", and later that the
      // boxes above "Definitely has" were squeezed together and the heading touched the rows above and below it). Their page takes the
      // roomiest sizes at which it fits: Landorus lists seven moves, so on a screen of 600px or taller its page is in the roomy half, a
      // move's name is at least 17px, a fact's box has at least 5px of room above its text, and "Definitely has" stands at least 8px from
      // the stat boxes above it and 5px from the moves below it. Room that is left enlarges the page, banner and all, never past 1.5
      // times. Nothing runs off the page and no name is cut.
      const fittedPage = await page.evaluate(() => {
        const content = document.querySelector('#info-content'),
          layout = content.querySelector('.overview-layout'),
          dialog = document.querySelector('#modal'),
          name = layout.querySelector('.compact-move strong'),
          heading = layout.querySelector('.role-group .role-heading').getBoundingClientRect(),
          stats = layout.querySelector('.stats-layout').getBoundingClientRect(),
          firstMove = layout.querySelector('.role-group .compact-move, .role-group .no-moves').getBoundingClientRect();
        return {
          tight: Number(getComputedStyle(dialog).getPropertyValue('--tight')),
          size: Number(layout.style.zoom) || 1,
          banner: Number(document.querySelector('#modal .inspection-banner').style.zoom) || 1,
          over: Math.max(content.scrollHeight - content.clientHeight, content.scrollWidth - content.clientWidth),
          cut: [...layout.querySelectorAll('.move-name')].filter(move => move.scrollWidth > move.clientWidth + 1)
            .length,
          nameSize: Math.round(parseFloat(getComputedStyle(name).fontSize) * 10) / 10,
          boxRoom: Math.round(parseFloat(getComputedStyle(layout.querySelector('.info-facts > div')).paddingTop)),
          aboveHeading: Math.round(heading.top - stats.bottom),
          belowHeading: Math.round(firstMove.top - heading.bottom),
        };
      });
      const tall = viewport.height >= 600;
      check(
        fittedPage.tight >= 0 &&
          fittedPage.tight <= (tall ? 0.5 : 1) &&
          fittedPage.size >= 1 &&
          fittedPage.size <= 1.5 &&
          fittedPage.banner === fittedPage.size &&
          fittedPage.over <= 1 &&
          fittedPage.cut === 0 &&
          (!tall ||
            (fittedPage.nameSize >= 17 &&
              fittedPage.boxRoom >= 5 &&
              fittedPage.aboveHeading >= 8 &&
              fittedPage.belowHeading >= 5)),
        `Their Pokémon's page takes the roomiest sizes at which it fits, with room round the text in its boxes and above and below "Definitely has", and is enlarged at most 1.5 times, banner and all, with nothing off the page and no move's name cut at ${viewport.width}×${viewport.height}: ${JSON.stringify(fittedPage)}`,
      );
      const roleTitle = await page.locator('#modal-title').innerText();
      await page.locator('.compact-move').first().click();
      await pad(page, 11);
      check(
        (await page.locator('#modal-title').innerText()) === roleTitle &&
          (await page.locator('.overview-layout').count()) === 1,
        'R3 on a role move never opens another menu',
      );
      await pad(page, 2);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'opponent-1',
        'Y on a role move closes the page, back on the roster button',
      );
      await pad(page, 2);
      check((await page.locator('#modal-title').innerText()) === roleTitle, 'Y opens the page again');
      check(
        (await page.locator('#info-content .move-description').count()) === 0,
        'Role move lists omit power and descriptions',
      );
      check(!(await fit(page)).length, `Role fits without scrolling: ${await fit(page)}`);
      await page.screenshot({
        path: `test-results/${engineName}-possible-role-${viewport.width}-${viewport.height}.png`,
      });
      // Left and Right do nothing on their Pokémon's page either (v1.61.0), so another opponent's page is opened from
      // its own roster button.
      await pad(page, 15);
      const foeAfterRight = await page.locator('#modal-title').innerText();
      await pad(page, 14);
      await pad(page, 14);
      check(
        foeAfterRight === roleTitle && (await page.locator('#modal-title').innerText()) === roleTitle,
        "Left and right on an opponent's page do nothing",
      );
      await pad(page, 2);
      const lastKnownId = await page.evaluate(
        () =>
          [...document.querySelectorAll('#opponent-roster button')]
            .filter(button => !button.querySelector('.unknown-pokemon'))
            .at(-1).id,
      );
      await page.locator(`#${lastKnownId}`).focus();
      await pad(page, 2);
      check(
        (await page.locator('.info-facts > div[data-list="true"]').count()) >= 1 &&
          (await page.locator('.overview-layout > h3').allInnerTexts()).join('|') === 'Stats (before modifiers)' &&
          (await page.locator('.role-group').count()) >= 1 &&
          (await page.locator('.stats-layout dt').allInnerTexts()).join(',') ===
            'Attack,Defense,Sp. Atk,Sp. Def,Speed' &&
          (await page.locator('.stats-layout dd').allInnerTexts()).every(text => text.startsWith('~')),
        `The page of their last known Pokémon (${lastKnownId}) uses the own layout: Ability/Item/Tera cards, five ~estimated stat boxes, one move row per role`,
      );
      check(
        await page.evaluate(() =>
          [...document.querySelectorAll('.overview-layout .role-heading')].every(heading => {
            const range = document.createRange();
            range.selectNodeContents(heading);
            const text = range.getBoundingClientRect(),
              box = heading.getBoundingClientRect();
            return Math.abs((text.left + text.right) / 2 - (box.left + box.right) / 2) <= 1;
          }),
        ),
        'Role names are centered above their moves',
      );
      await pad(page, 2);
      await page.locator('#opponent-5').focus();
      await pad(page, 2);
      check(
        (await page.locator('[data-info-tab]').count()) === 0 &&
          (await page.locator('#modal .type-badge, #modal .compact-move').count()) === 0 &&
          (await page.locator('#modal-title').innerText()).includes('Unknown'),
        'Unknown slots expose neither a guessed identity nor possible sets',
      );
      await pad(page, 15);
      check(
        (await page.locator('#modal-title').innerText()).includes('Unknown'),
        "Right on an unknown slot's page does nothing",
      );
      await pad(page, 2);
      await flip(page);
      for (const id of ['setup', 'diagnostics']) {
        await page.keyboard.press('Tab');
        await page.locator('#admin').click();
        await page.locator(`#${id}`).click();
        check(!(await fit(page)).length, `${id} has no scrolling: ${await fit(page)}`);
        if (id === 'diagnostics') {
          await pad(page, 0);
          check(
            (await page.locator('dialog[open]').count()) === 1 &&
              (await page.locator('#input-log').innerText()).includes('Button 0'),
            'B on the controller check shows its number and does not close the screen',
          );
          await pad(page, 1);
          check(
            (await page.locator('dialog[open]').count()) === 1 &&
              (await page.locator('#input-log').innerText()).includes('Button 1') &&
              (await page.evaluate(() => document.activeElement.id)) === 'save-ignored',
            'The first A on the controller check shows its number and moves the cursor to Save, the one button the view has for the controller',
          );
          const ignoredBefore = await page.evaluate(() => localStorage.getItem('ps-mve-ignored'));
          await pad(page, 1);
          check(
            (await page.locator('dialog[open]').count()) === 0 &&
              (await page.evaluate(() => JSON.parse(localStorage.getItem('ps-mve-ignored') || '[]').join())) ===
                JSON.parse(ignoredBefore || '[]').join(),
            'A on Save closes the controller check, where B only shows its number, and the list of ignored buttons is as it was',
          );
        }
        // B goes back to the Admin view, then to the Select menu, and B again closes it: no view has a × for the
        // controller (v1.87.0).
        for (let presses = 0; presses < 4 && (await page.locator('dialog[open]').count()); presses++)
          await pad(page, 0);
      }
      // Keyboard: Tab and Space open and close the two menus, I a page; 2 goes to their side and 1 back to yours.
      const titleNow = async () =>
        (await page.locator('dialog[open]').count()) ? await page.locator('#modal-title').innerText() : '';
      const keyTitles = [];
      for (const key of ['Tab', 'Tab', 'Space', 'Space']) {
        await page.keyboard.press(key);
        keyTitles.push(await titleNow());
      }
      check(
        keyTitles.join('|') === 'Menu||Battle|',
        `Tab opens and closes the Select menu, Space the Start menu: ${keyTitles.join('|')}`,
      );
      await page.locator('#switch-1').focus();
      await page.keyboard.press('i');
      const pageByKey = await page.locator('dialog[data-view=pokemon][open]').count();
      await page.keyboard.press('i');
      check(
        pageByKey === 1 &&
          (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-1',
        'I opens the page under the cursor and closes it again',
      );
      // Both rings at rest (v1.79.0): earlier steps left them on Pokémon of the bench.
      await settled(page, async () => {
        const {app} = await import('/src/app-state.js');
        app.ownRing = null;
        app.foeRing = null;
      });
      await page.keyboard.press('2');
      const theirSide =
        (await page.locator('#opponent-roster').isVisible()) &&
        (await page.evaluate(() => document.activeElement.id === 'opponent-1'));
      await page.keyboard.press('2');
      const stillTheirs =
        (await page.locator('#opponent-roster').isVisible()) &&
        (await page.evaluate(() => document.activeElement.id === 'opponent-1'));
      await page.keyboard.press('1');
      const backHome =
        (await page.locator('#roster').isVisible()) &&
        (await page.evaluate(() => document.activeElement.id)) === 'move-1';
      await page.locator('#switch-2').focus();
      await page.keyboard.press('1');
      const benchToMove = (await page.evaluate(() => document.activeElement.id)) === 'move-1';
      await page.keyboard.press('2');
      await page.locator('#opponent-3').focus();
      await page.keyboard.press('2');
      const backToActiveFoe = await page.evaluate(
        () => document.activeElement.id === 'opponent-1' && document.activeElement.dataset.active === 'true',
      );
      await page.keyboard.press('1');
      check(
        theirSide &&
          stillTheirs &&
          backHome &&
          benchToMove &&
          backToActiveFoe &&
          (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        '2 goes to their side and, pressed there, returns to their active Pokémon; 1 goes to your side and, pressed there, returns to your first move',
      );
      const rowBefore = await page.locator('#roster').isVisible();
      for (const key of ['f', 'l', 'h', 'x', 't', 'a', 's']) await page.keyboard.press(key);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#roster').isVisible()) === rowBefore &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1' &&
          (await page.locator('#tera').getAttribute('aria-pressed')) === 'false',
        'The removed keys F, L, H, X, A and S, and T, do nothing',
      );
      await page.keyboard.press('Tab');
      await page.locator('#controls').click();
      const controlRows = (await page.locator('.controls-table tbody tr').allInnerTexts()).map(row =>
        row.replace(/\s+/g, ' '),
      );
      check(
        (await page.locator('#modal-title').innerText()) === 'Controls' &&
          (await page.locator('.controls-table thead th').allInnerTexts()).join('|') === '|Controller|Keyboard' &&
          (await page.locator('.controls-table tbody tr').count()) === 12 &&
          !controlRows.some(row => row.includes('challenge A or B')) &&
          !(await page.locator('.controls-table').innerText()).includes('Flip') &&
          // v1.96.0 (Martin, 2026-12-28: "audit the controller page in the select menu ... fix any that arent"): the
          // rows for B, the top bumpers, Y, Select and Start say what the app does now, and the row that said A or B
          // answers a challenge is gone, because B does not.
          [
            'Close a view, or cancel a search or a sent challenge B Escape',
            'Undo your choice, from your own moves or the Pokémon you sent in B Escape',
            'Go to your side, to your sent move or your first move Top left bumper 1',
            'Go to their side, to the Pokémon their cursor is on Top right bumper 2',
            'Open or close the page of a move, a Pokémon or a team Y I',
            'Open or close the Select menu Select Tab',
            'Open or close the Start menu Start Space',
          ].every(wanted => controlRows.includes(wanted)) &&
          controlRows.includes('Open or close the damage calc of the move under the cursor ZL D') &&
          controlRows.includes("Reset both sides' cursors to the active Pokémon ZR R") &&
          (await page.locator('#modal-body button').count()) === 0,
        `Controls lists each action with its controller button and keyboard key: ${(await page.locator('.controls-table tbody td').allInnerTexts()).join(',')}`,
      );
      check(
        !(await fit(page)).length &&
          (await page.evaluate(() => {
            const dialog = document.querySelector('#modal');
            return dialog.scrollHeight <= dialog.clientHeight + 1;
          })),
        `Controls fit without scrolling: ${await fit(page)}`,
      );
      await page.screenshot({path: `test-results/${engineName}-controls-${viewport.width}-${viewport.height}.png`});
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.locator('#modal-title').innerText()) === 'Menu' &&
          (await page.evaluate(() => document.activeElement.id)) === 'controls',
        `B on Controls goes back to the Select menu, with the cursor on the Controls button: ${await page.evaluate(() => document.activeElement.id)}`,
      );
      await pad(page, 0);
      check((await page.locator('dialog[open]').count()) === 0, 'A second B closes the Select menu');
      await page.route('**/users/mepc36363636.json', route =>
        route.fulfill({
          json: {userid: 'mepc36363636', ratings: {gen9randombattle: {elo: 1375.16, gxe: 54.5, w: 228, l: 244}}},
        }),
      );
      await page.keyboard.press('Tab');
      await page.locator('#stats').click();
      await page.waitForFunction(() => document.querySelector('#modal-body').textContent.includes('1375'));
      check(
        (await page.locator('#modal-title').innerText()) === 'Ladder stats' &&
          (await page.locator('#modal .info-facts').first().locator('dt').allInnerTexts()).join('|') ===
            'GXE|Elo|Peak Elo' &&
          (await page.locator('#modal .info-facts').first().locator('dd').allInnerTexts()).join('|') ===
            '54.5%|1375|1375' &&
          !(await page.locator('#modal-body').innerText()).includes('estimated win chance') &&
          (await page.locator('#modal-body').innerText()).includes('Last successful check') &&
          (await page.locator('.stats-columns h3').allInnerTexts()).slice(0, 2).join('|') ===
            'All time|Since last reset' &&
          (await page.locator('.stats-columns dd').allInnerTexts()).join('|') === '228|244|0|0' &&
          (await page.evaluate(() => {
            const [first, second] = [...document.querySelectorAll('.stats-columns > div')].map(el =>
              el.getBoundingClientRect(),
            );
            return first.top === second.top && first.right <= second.left;
          })),
        `Ladder stats reads GXE, Elo, Peak Elo, then the all-time and since-last-reset counts side by side, with the last check and no GXE note or link: ${(await page.locator('#modal dd').allInnerTexts()).join('|')}`,
      );
      check(!(await fit(page)).length, `Ladder stats fit: ${await fit(page)}`);
      await page.screenshot({path: `test-results/${engineName}-ladder-stats-${viewport.width}-${viewport.height}.png`});
      await pad(page, 0);
      check(
        (await page.locator('#modal-title').innerText()) === 'Menu' &&
          (await page.evaluate(() => document.activeElement.id)) === 'stats',
        'B on Ladder stats goes back to the Select menu, with the cursor on the Ladder stats button',
      );
      await pad(page, 0);
      check(
        errors.every(message => message.includes('Test failure 1')),
        `No runtime errors other than the one the check threw: ${errors.join(', ')}`,
      );
      await page.close();
    }),
  );
}
