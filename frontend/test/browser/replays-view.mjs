// The Replays view's favorites and deleting (v1.105.0; Martin, 2026-12-30: "replay mgmt -- deletions? favoriting?
// sorting?. i bring these up so that its easy to recall replays. maybe favorites would also avoid beign deleted. We
// would need a "favorites only" sorting button then. We also might want ability to delete replays. However we need
// to keep UI clean and flat (not a ton of submenus, maybe only a confirmation one)", then "Ye si like replay mockups").
// The view's rows, columns, pages and replaying are checked in offline-preview and live-battle.
import {base, openPage, check, pad, gamepad, fit} from './support.mjs';

export default async function () {
  for (const [width, height] of [
    [1080, 672],
    [1000, 540],
  ]) {
    const page = await openPage({viewport: {width, height}});
    await gamepad(page);
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    // Nine replays saved by hand, the newest first: "Rival 1" to "Rival 9". None is a favorite.
    await page.addInitScript(() => {
      if (localStorage.getItem('ps-mve-replays')) return;
      localStorage.setItem(
        'ps-mve-replays',
        JSON.stringify(
          Array.from({length: 9}, (_, number) => ({
            url: `https://replay.pokemonshowdown.com/gen9randombattle-80${number}`,
            own: 'mepc36363636',
            foe: `Rival ${number + 1}`,
            format: 'Random Battle',
            game: 0,
            team: '',
            pokemon: ['Grumpig', 'Palossand', 'Excadrill', 'Amoonguss', 'Breloom', 'Iron Hands'],
            result: ['won', 'lost', 'tied'][number % 3],
            time: new Date(2026, 5, 20 - number, 15, 4).getTime(),
          })),
        ),
      );
    });
    await page.goto(`${base}/`);
    await page.waitForSelector('#move-1');
    await page.keyboard.press('Tab');
    await page.locator('#replays').click();
    await page.waitForSelector('#replay-list');
    const view = () =>
      page.evaluate(() => {
        const box = element => {
          const found = element.getBoundingClientRect();
          return [found.left, found.top, found.width, found.height].map(Math.round).join();
        };
        const modal = document.querySelector('#modal');
        return {
          view: modal.dataset.view,
          title: document.querySelector('#modal-title').textContent,
          focus: document.activeElement.id,
          rows: [...document.querySelectorAll('#replay-list button[id^="replay-"]')]
            .map(button => button.textContent)
            .join(),
          // One star cell a row: ★, ☆, or _ for a place with no replay.
          stars: [...document.querySelectorAll('#replay-list .replay-star')]
            .map(star => star.textContent || '_')
            .join(''),
          status: document.querySelector('#replays-status')?.textContent ?? null,
          tabs: [...document.querySelectorAll('.replay-tab')]
            .map(tab => `${tab.textContent}${tab.dataset.on === 'true' ? '*' : ''}`)
            .join(' | '),
          keys: document.querySelector('.replay-keys')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
          saved: JSON.parse(localStorage.getItem('ps-mve-replays') || '[]')
            .map(replay => `${replay.foe.replace('Rival ', '')}${replay.favorite ? '★' : ''}`)
            .join(),
          // Where the view, the tabs, the list and the key line stand: nothing may move as stars and tabs change.
          places: ['#modal', '.replay-tabs', '#replay-list', '.replay-keys', '#replay-list button']
            .map(selector => document.querySelector(selector))
            .map(element => (element ? box(element) : '-'))
            .join(' / '),
          // The star's column stands right after the opponent's button and before the format.
          starAt: (() => {
            const cells = [...document.querySelectorAll('#replay-list > *')].slice(7, 10);
            return cells.map(cell => cell.className || cell.tagName).join();
          })(),
        };
      });
    const opened = await view();
    check(
      opened.view === 'replays' &&
        opened.focus === 'replay-1' &&
        opened.rows === 'Rival 1,Rival 2,Rival 3,Rival 4,Rival 5,Rival 6,Rival 7' &&
        opened.stars === '☆☆☆☆☆☆☆' &&
        opened.status === 'Page 1 of 2' &&
        opened.tabs === 'All* | ★ Favorites' &&
        opened.keys === 'AWatch Y★ Favorite XDelete LRAll / Favorites' &&
        /^BUTTON,replay-star,team-used$/.test(opened.starAt.replace(/\s+/g, '')) &&
        (await fit(page)).length === 0,
      `At ${width} by ${height} the Replays view opens on the All tab with a gray star after each opponent's button, the two tabs, and the line of keys under the list, and it fits: ${JSON.stringify(opened)}`,
    );
    // Y (button 2) stars the replay under the cursor and saves it; Y again takes the star away. Nothing moves.
    await pad(page, 2);
    const starred = await view();
    await pad(page, 2);
    const unstarred = await view();
    await pad(page, 2);
    await pad(page, 13);
    await pad(page, 13);
    await pad(page, 2);
    const two = await view();
    check(
      starred.stars === '★☆☆☆☆☆☆' &&
        starred.saved.startsWith('1★,2,3,') &&
        starred.focus === 'replay-1' &&
        starred.places === opened.places &&
        unstarred.stars === '☆☆☆☆☆☆☆' &&
        unstarred.saved.startsWith('1,2,3,') &&
        two.stars === '★☆★☆☆☆☆' &&
        two.focus === 'replay-3' &&
        two.saved.startsWith('1★,2,3★,4,') &&
        two.places === opened.places,
      `Y marks the replay under the cursor a favorite and Y again takes the mark away; the star is saved, the cursor stays on its row, and nothing in the view moves: ${JSON.stringify({starred: starred.stars, unstarred: unstarred.stars, two: two.stars, saved: two.saved})}`,
    );
    // The top right bumper (button 5) lists the favorites alone; the top left bumper (button 4) lists all again.
    await pad(page, 5);
    const favorites = await view();
    await pad(page, 5);
    const favoritesAgain = await view();
    check(
      favorites.tabs === 'All | ★ Favorites*' &&
        favorites.rows === 'Rival 1,Rival 3' &&
        favorites.stars === '★★_____' &&
        favorites.status === '' &&
        favorites.focus === 'replay-1' &&
        favorites.places === opened.places &&
        JSON.stringify(favoritesAgain) === JSON.stringify(favorites),
      `The top right bumper shows the Favorites tab with the starred replays alone, the newest first, in the same places; pressed again it changes nothing: ${JSON.stringify(favorites)}`,
    );
    // X (button 3) asks before it deletes. The cursor starts on "Keep replay", and B goes back to the replay.
    await pad(page, 13);
    await pad(page, 3);
    const question = await page.evaluate(() => ({
      view: document.querySelector('#modal').dataset.view,
      title: document.querySelector('#modal-title').textContent,
      words: document.querySelector('#modal-body').innerText.replace(/\s+/g, ' ').trim(),
      buttons: [...document.querySelectorAll('#modal-body button')].map(button => button.textContent).join(' | '),
      focus: document.activeElement.id,
      red: getComputedStyle(document.querySelector('#delete-replay')).borderTopColor,
      sameSize: (() => {
        const [keep, remove] = ['#keep-replay', '#delete-replay'].map(id =>
          document.querySelector(id).getBoundingClientRect(),
        );
        return keep.width === remove.width && keep.height === remove.height && keep.top === remove.top;
      })(),
    }));
    const questionFits = (await fit(page)).length === 0;
    await pad(page, 0);
    const kept = await view();
    check(
      question.view === 'replaydelete' &&
        question.title === 'Delete this replay?' &&
        question.words.startsWith('Rival 3 ★ Random Battle · Tie · Jun 18, 3:04 PM It is taken off this list') &&
        question.buttons === 'Keep replay | Delete replay' &&
        question.focus === 'keep-replay' &&
        question.red === 'rgb(156, 30, 38)' &&
        question.sameSize &&
        questionFits &&
        kept.view === 'replays' &&
        kept.focus === 'replay-2' &&
        kept.rows === 'Rival 1,Rival 3' &&
        kept.tabs === 'All | ★ Favorites*',
      `X on a replay opens "Delete this replay?" with the replay's words, the cursor on "Keep replay" and a red "Delete replay" of the same size; B goes back to the Favorites tab with the cursor on that replay and deletes nothing: ${JSON.stringify(question)}`,
    );
    // X, Right, A deletes it: it is off the list, starred or not, and the cursor takes the replay left on the page.
    await pad(page, 3);
    await pad(page, 15);
    const onDelete = await page.evaluate(() => document.activeElement.id);
    await pad(page, 1);
    const deleted = await view();
    // Y on the last favorite empties the tab: the list keeps its places and the page line says so.
    await pad(page, 2);
    const empty = await view();
    // With no replay under the cursor Y and X do nothing.
    await pad(page, 2);
    await pad(page, 3);
    const stillEmpty = await view();
    await pad(page, 4);
    const all = await view();
    check(
      onDelete === 'delete-replay' &&
        deleted.view === 'replays' &&
        deleted.rows === 'Rival 1' &&
        deleted.focus === 'replay-1' &&
        deleted.saved === '1★,2,4,5,6,7,8,9' &&
        empty.rows === '' &&
        empty.stars === '_______' &&
        empty.status === 'No favorite yet' &&
        empty.focus === 'modal' &&
        empty.places.replace(/ \/ [^/]*$/, '') === opened.places.replace(/ \/ [^/]*$/, '') &&
        JSON.stringify(stillEmpty) === JSON.stringify(empty) &&
        all.tabs === 'All* | ★ Favorites' &&
        all.rows === 'Rival 1,Rival 2,Rival 4,Rival 5,Rival 6,Rival 7,Rival 8' &&
        all.stars === '☆☆☆☆☆☆☆' &&
        all.status === 'Page 1 of 2' &&
        all.focus === 'replay-1',
      `A on "Delete replay" takes the replay off the list for good; a Favorites tab with no favorite keeps its places and says "No favorite yet"; the top left bumper lists all replays again, without the deleted one: ${JSON.stringify({deleted: deleted.saved, empty: empty.status, all: all.rows})}`,
    );
    // The keyboard does the same with I, C, 1 and 2, and B leaves the view for the Select menu.
    await page.keyboard.press('i');
    await page.keyboard.press('2');
    const byKeys = await view();
    await page.keyboard.press('c');
    const keyQuestion = await page.evaluate(() => document.querySelector('#modal').dataset.view);
    await page.keyboard.press('Escape');
    await page.keyboard.press('1');
    await page.keyboard.press('Escape');
    const left = await page.evaluate(() => [document.querySelector('#modal').dataset.view, document.activeElement.id]);
    check(
      byKeys.tabs === 'All | ★ Favorites*' &&
        byKeys.rows === 'Rival 1' &&
        keyQuestion === 'replaydelete' &&
        left.join() === 'menu,replays' &&
        errors.length === 0,
      `The keys I, C, 1 and 2 do what Y, X and the bumpers do, B goes back to the Select menu with the cursor on Replays, and no page error was raised: ${JSON.stringify([byKeys.rows, keyQuestion, left, errors])}`,
    );
    await page.close();
  }
}
