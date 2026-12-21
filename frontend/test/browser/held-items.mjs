// Held items on the roster buttons and in the side panels, on the simulated server's battle (test/cancel.html).
import {base, openPage, check, settled} from './support.mjs';

export default async function () {
  // Roster marks for the held item (v1.47.0), on the simulated server's battle. 🚫 stands where the item's icon sat once
  // the Pokémon holds nothing; an item that came from another Pokémon shows its icon with no mark; an item that comes back shows its icon again.
  const items = await openPage();
  await items.goto(`${base}/test/cancel.html`);
  await items.waitForSelector('#switch-1');
  await items.keyboard.press('Space');
  await items.locator('#primary').click();
  await items.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await items.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const send = (lines, ownItem) =>
    settled(
      items,
      async ([lines, ownItem]) => {
        const {demoRequest} = await import('/src/demo.mjs');
        const request = structuredClone(demoRequest);
        request.rqid = window.testRqid = (window.testRqid || 1) + 1;
        request.side.pokemon[0].item = ownItem;
        window.testSocket.onmessage({
          data: `>battle-gen9randombattle-12345\n${lines.join('\n')}\n|request|${JSON.stringify(request)}`,
        });
      },
      [lines, ownItem],
    );
  const held = id =>
    items.evaluate(id => {
      const button = document.getElementById(id),
        cell = button.querySelector('.roster-held'),
        mark = cell?.querySelector('.roster-item-mark'),
        icon = cell?.querySelector('.roster-item'),
        box = button.getBoundingClientRect();
      return {
        mark: mark?.textContent || '',
        markSize: mark
          ? `${Math.round(mark.getBoundingClientRect().width)}x${Math.round(mark.getBoundingClientRect().height)}`
          : '',
        icon: icon?.title || '',
        markOverIcon: !!(
          mark &&
          icon &&
          mark.getBoundingClientRect().left < icon.getBoundingClientRect().right &&
          mark.getBoundingClientRect().left > icon.getBoundingClientRect().left
        ),
        heldWidth: cell ? cell.scrollWidth : 0,
        iconLeft: icon ? Math.round(icon.getBoundingClientRect().left) : null,
        size: `${Math.round(box.width)}x${Math.round(box.height)}`,
        label: button.getAttribute('aria-label'),
      };
    }, id);
  // The side panels' item rows (v1.49.0) follow the same events.
  const itemRows = () =>
    items.evaluate(() =>
      Object.fromEntries(
        ['own', 'foe'].map(side => {
          // The item stands in one row with the Tera type (v1.71.0); the row is 40px tall and holds everything in it.
          const row = document.querySelector(`#matchup-${side} .matchup-item`),
            outer = row.closest('.matchup-held').getBoundingClientRect(),
            icons = [...row.querySelectorAll('.item-icon')];
          return [
            side,
            {
              state: row.dataset.state,
              text: row.textContent,
              icons: icons.map(icon => icon.title),
              height: Math.round(outer.height),
              label: row.getAttribute('aria-label') || '',
              gray: icons.length ? getComputedStyle(icons[0]).filter : '',
              smallest: Math.min(...icons.map(icon => Math.round(icon.getBoundingClientRect().width))),
              inside: [...row.querySelectorAll('.item-icon,.item-lost')].every(part => {
                const box = part.getBoundingClientRect();
                return box.left >= outer.left - 0.5 && box.right <= outer.right + 0.5;
              }),
            },
          ];
        }),
      ),
    );
  const foeId = await items.evaluate(() => document.querySelector('#opponent-roster button[data-active="true"]').id);
  const start = {own: await held('switch-1')};
  await items.keyboard.press('2');
  start.foe = await held(foeId);
  await items.keyboard.press('1');
  await send(
    [
      '|-enditem|p1a: Grumpig|Leftovers|[from] move: Knock Off|[of] p2a: Landorus',
      '|-item|p2a: Landorus|Leftovers|[from] move: Trick',
    ],
    '',
  );
  await items.waitForFunction(
    id =>
      document.querySelector(`#${id} .roster-item`)?.title === 'Leftovers' &&
      document.querySelector('#switch-1 .roster-item-lost'),
    foeId,
  );
  const swapped = {own: await held('switch-1')};
  await items.waitForFunction(
    () =>
      document.querySelector('#matchup-own .matchup-item').dataset.state === 'lost' &&
      document.querySelector('#matchup-foe .matchup-item .item-icon')?.title === 'Leftovers',
  );
  const rowsSwapped = await itemRows();
  check(
    rowsSwapped.own.state === 'lost' &&
      rowsSwapped.own.text === '🚫' &&
      rowsSwapped.own.icons.join() === 'Leftovers' &&
      rowsSwapped.own.gray.includes('grayscale') &&
      rowsSwapped.own.label === 'Lost Leftovers' &&
      rowsSwapped.own.height === 40 &&
      rowsSwapped.foe.state === 'held' &&
      rowsSwapped.foe.text === '' &&
      rowsSwapped.foe.icons.join() === 'Leftovers' &&
      rowsSwapped.foe.gray === 'none',
    `Your side panel's item row shows 🚫 and the lost item's icon in gray, and theirs shows the icon of the item it took: ${JSON.stringify(rowsSwapped)}`,
  );
  await items.keyboard.press('2');
  swapped.foe = await held(foeId);
  check(
    start.own.icon === 'Leftovers' &&
      !start.own.mark &&
      swapped.own.mark === '🚫' &&
      !swapped.own.icon &&
      swapped.own.markSize === '24x24' &&
      swapped.own.size === start.own.size &&
      swapped.own.label.includes('Lost Leftovers.'),
    `Your Pokémon that lost its item to Knock Off shows 🚫 in the item icon's 24px square, and the roster button keeps its size: ${JSON.stringify(swapped.own)}`,
  );
  check(
    start.foe.icon === 'Life Orb' &&
      swapped.foe.icon === 'Leftovers' &&
      !swapped.foe.mark &&
      swapped.foe.iconLeft === start.foe.iconLeft &&
      swapped.foe.heldWidth === start.foe.heldWidth &&
      swapped.foe.size === start.foe.size,
    `Their Pokémon that got an item from Trick shows that item's icon with no mark, and nothing beside the icon moves: ${JSON.stringify(swapped.foe)}`,
  );
  await send(['|-enditem|p2a: Landorus|Leftovers|[eat]'], '');
  await items.waitForFunction(id => document.querySelector(`#${id} .roster-item-lost`), foeId);
  const eaten = await held(foeId);
  check(
    eaten.mark === '🚫' && !eaten.icon && eaten.size === start.foe.size,
    `Their Pokémon that used its item up shows 🚫 and no guessed item: ${JSON.stringify(eaten)}`,
  );
  await send(
    ['|-item|p2a: Landorus|Leftovers|[from] move: Recycle', '|-item|p1a: Grumpig|Leftovers|[from] ability: Pickup'],
    'leftovers',
  );
  await items.waitForFunction(
    id => !document.querySelector(`#${id} .roster-item-lost`) && !document.querySelector('#switch-1 .roster-item-lost'),
    foeId,
  );
  const back = {foe: await held(foeId)};
  await items.keyboard.press('1');
  back.own = await held('switch-1');
  check(
    back.foe.icon === 'Leftovers' &&
      !back.foe.mark &&
      back.own.icon === 'Leftovers' &&
      !back.own.mark &&
      back.own.size === start.own.size,
    `An item that comes back (Recycle, Pickup) shows its icon again with no mark: ${JSON.stringify(back)}`,
  );
  // Their Pokémon whose item the battle has not shown: the icon of every item its remaining sets allow, on one row, with no words
  // and no mark, at the size of Martin's iPad. Klawf's sets allow seven, the most of any Pokémon; all seven fit the row, each drawn a little smaller.
  await items.setViewportSize({width: 1000, height: 622});
  await send(['|switch|p2a: Klawf|Klawf, L90, M|100/100', '|turn|17'], 'heavydutyboots');
  await items.waitForFunction(
    () =>
      document.querySelectorAll('#matchup-foe .matchup-item[data-state=possible] .item-icon').length === 7 &&
      document.querySelector('#matchup-own .matchup-item .item-icon')?.title === 'Heavy-Duty Boots',
  );
  const rowsKlawf = await itemRows();
  check(
    rowsKlawf.foe.state === 'possible' &&
      rowsKlawf.foe.text === '' &&
      rowsKlawf.foe.icons.includes('Life Orb') &&
      rowsKlawf.foe.icons.includes('Sitrus Berry') &&
      rowsKlawf.foe.inside &&
      rowsKlawf.foe.smallest >= 16 &&
      rowsKlawf.foe.height === 40,
    `While their item is not known, their item row holds the icon of every item their remaining sets allow, with no words, no ✅ and no ❓, and Klawf's seven fit the row: ${JSON.stringify(rowsKlawf.foe)}`,
  );
  // No item name is printed (v1.49.1): a known item is its icon alone on both sides, with no ✅.
  await send(['|-item|p2a: Klawf|Heavy-Duty Boots|[from] ability: Frisk|[of] p1a: Grumpig'], 'heavydutyboots');
  await items.waitForFunction(() => document.querySelector('#matchup-foe .matchup-item').dataset.state === 'held');
  const rowsBoots = await itemRows();
  check(
    ['own', 'foe'].every(
      side =>
        rowsBoots[side].icons.join() === 'Heavy-Duty Boots' &&
        rowsBoots[side].label === 'Item: Heavy-Duty Boots' &&
        rowsBoots[side].inside &&
        rowsBoots[side].height === 40,
    ) &&
      rowsBoots.foe.text === '' &&
      rowsBoots.own.text === '',
    `The item row shows the item's icon and never its name or ✅: ${JSON.stringify(rowsBoots)}`,
  );
  // Their Pokémon whose sets allow a single item: the item is known without the battle showing it, so the row shows that icon alone.
  await send(['|switch|p2a: Ditto|Ditto, L87|100/100', '|turn|18'], 'heavydutyboots');
  await items.waitForFunction(
    () => document.querySelector('#matchup-foe .matchup-item .item-icon')?.title === 'Choice Scarf',
  );
  const rowsDitto = await itemRows();
  check(
    rowsDitto.foe.state === 'held' && rowsDitto.foe.text === '' && rowsDitto.foe.icons.join() === 'Choice Scarf',
    `An item known because their sets allow only one shows its icon alone, like an item the battle has shown: ${JSON.stringify(rowsDitto.foe)}`,
  );
  await items.close();

  // v1.70.0 (Martin, 2026-12-18): the lines say things about an item without naming it (src/item-clues.mjs), and the
  // item row, the team button's item mark and the Speed badges follow. A page of its own, so nothing earlier has
  // touched your Grumpig. Its Speed is 150 in this battle.
  const clues = await openPage();
  await clues.goto(`${base}/test/cancel.html`);
  await clues.waitForSelector('#switch-1');
  await clues.keyboard.press('Space');
  await clues.locator('#primary').click();
  await clues.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await clues.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const tell = lines =>
    settled(
      clues,
      async lines => {
        const {demoRequest} = await import('/src/demo.mjs');
        const request = structuredClone(demoRequest);
        request.rqid = window.testRqid = (window.testRqid || 1) + 1;
        window.testSocket.onmessage({
          data: `>battle-gen9randombattle-12345\n${lines.join('\n')}\n|request|${JSON.stringify(request)}`,
        });
      },
      lines,
    );
  // Their item row's icons, who the Speed badges say is first (yours/theirs), and the item on their team button.
  const shown = () =>
    clues.evaluate(() => ({
      icons: [...document.querySelectorAll('#matchup-foe .matchup-item .item-icon')].map(icon => icon.title).sort(),
      first: ['own', 'foe']
        .map(side => document.querySelector(`#matchup-${side} .speed-badge`)?.dataset.first || 'none')
        .join('/'),
      roster: document.querySelector('#opponent-roster button[data-active="true"] .roster-item')?.title || '',
    }));
  // Waits until their item row shows these icons and the badges say this, once the field has caught up.
  const until = (icons, first) =>
    clues.waitForFunction(
      ([icons, first]) =>
        [...document.querySelectorAll('#matchup-foe .matchup-item .item-icon')]
          .map(icon => icon.title)
          .sort()
          .join() === icons &&
        ['own', 'foe']
          .map(side => document.querySelector(`#matchup-${side} .speed-badge`)?.dataset.first || 'none')
          .join('/') === first,
      [icons, first],
    );

  // The Choice Scarf is proven when their Pokémon moves first although it is slower without one. Magnezone's Speed is
  // 149 without a Choice Scarf, one below your Grumpig's. Its sets hold Leftovers, a Choice Scarf or an Assault Vest.
  await tell(['|switch|p2a: Magnezone|Magnezone, L84|100/100', '|turn|17']);
  await until('Assault Vest,Choice Scarf,Leftovers', 'false/true');
  const unknown = await shown();
  await tell([
    '|move|p2a: Magnezone|Thunderbolt|p1a: Grumpig',
    '|-damage|p1a: Grumpig|250/297',
    '|move|p1a: Grumpig|Psyshock|p2a: Magnezone',
    '|-damage|p2a: Magnezone|90/100',
    '|',
    '|upkeep',
    '|turn|18',
  ]);
  await until('Choice Scarf', 'false/true');
  const proven = await shown();
  check(
    unknown.roster === '' && proven.roster === 'Choice Scarf',
    `Their Magnezone (149 without a Scarf) moved before your Grumpig (150) with a move of the same priority, so it holds a Choice Scarf: its item row and its team button show the Scarf alone, and it is the faster one: ${JSON.stringify({unknown, proven})}`,
  );

  // Incineroar's sets allow four items, a Choice Scarf among them. Without one its Speed is 146, with one 219.
  await tell(['|switch|p2a: Incineroar|Incineroar, L82, M|100/100', '|turn|19']);
  await until('Assault Vest,Choice Band,Choice Scarf,Heavy-Duty Boots', 'false/true');
  const before = await shown();
  check(
    before.roster === '',
    `Before their Incineroar has moved, its item row lists every item its sets allow, and it counts as the faster one because it can hold a Choice Scarf: ${JSON.stringify(before)}`,
  );
  // One move says nothing about a Choice item.
  await tell([
    '|move|p2a: Incineroar|Flare Blitz|p1a: Grumpig',
    '|-damage|p1a: Grumpig|200/297',
    '|',
    '|upkeep',
    '|turn|20',
  ]);
  await until('Choice Band,Choice Scarf,Heavy-Duty Boots', 'false/true');
  check(
    true,
    'After one move the Choice items are still possible (Flare Blitz is in no Assault Vest set), and it still counts as the faster one',
  );
  // A second, different move in the same stay rules every Choice item out. One item is left, so it is known.
  await tell([
    '|move|p2a: Incineroar|Knock Off|p1a: Grumpig',
    '|-damage|p1a: Grumpig|150/297',
    '|',
    '|upkeep',
    '|turn|21',
  ]);
  await until('Heavy-Duty Boots', 'true/false');
  const twoMoves = await shown();
  check(
    twoMoves.roster === 'Heavy-Duty Boots' &&
      (await clues.evaluate(() => document.querySelector('#matchup-foe .matchup-item').dataset.state)) === 'held',
    `After two different moves their Incineroar holds no Choice item: its item row and its team button show Heavy-Duty Boots alone, and your Grumpig (150) is the faster one against its 146: ${JSON.stringify(twoMoves)}`,
  );
  // A status move rules the Assault Vest out. Tyranitar's Bulky Support holds Leftovers or an Assault Vest.
  await tell([
    '|switch|p2a: Tyranitar|Tyranitar, L78, M|100/100',
    '|turn|22',
    '|move|p2a: Tyranitar|Thunder Wave|p1a: Grumpig',
    '|-status|p1a: Grumpig|par',
    '|',
    '|upkeep',
    '|turn|23',
  ]);
  await clues.waitForFunction(
    () =>
      [...document.querySelectorAll('#matchup-foe .matchup-item .item-icon')].map(icon => icon.title).join() ===
      'Leftovers',
  );
  check(true, "A status move rules the Assault Vest out, so their Tyranitar's item row shows Leftovers alone");
  await clues.close();
}
