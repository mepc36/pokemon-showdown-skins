// The sets data cannot be downloaded: your own pages still work, and an opponent's page offers a retry.
import {base, openPage, check, flip} from './support.mjs';

export default async function () {
  const failed = await openPage();
  await failed.route('**/data/gen9randombattle.json', route => route.fulfill({status: 503, body: 'Unavailable'}));
  await failed.goto(base);
  await failed.waitForSelector('#switch-1');
  await failed.locator('#switch-1').focus();
  await failed.keyboard.press('i');
  check((await failed.locator('.compact-move').count()) === 4, 'Known moves survive unavailable set data');
  check((await failed.locator('#retry-sets').count()) === 0, 'Own Pokémon never show a set-data retry page');
  await failed.keyboard.press('i');
  await flip(failed);
  await failed.locator('#opponent-1').focus();
  await failed.keyboard.press('i');
  // The retry page is the opponent's first page; Down would turn to the ability page.
  await failed.waitForSelector('#retry-sets');
  await failed.unroute('**/data/gen9randombattle.json');
  await failed.keyboard.press('Enter');
  await failed.waitForSelector('.overview-layout');
  check(
    (await failed.locator('.overview-layout').count()) === 1,
    'Retry restores a possible-role page at the same depth',
  );
  await failed.close();
}
