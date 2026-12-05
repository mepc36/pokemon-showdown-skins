// The wrapper round Showdown's battlefield, on its own test page (test/renderer.html).
import {base, openPage, check} from './support.mjs';

export default async function () {
  const renderer = await openPage();
  await renderer.goto(`${base}/test/renderer.html`);
  await renderer.waitForFunction(() => typeof document.querySelector('#run').onclick === 'function');
  await renderer.locator('#run').click();
  await renderer.waitForFunction(
    () =>
      document.querySelector('#results').textContent.includes('All checks passed') ||
      document.querySelector('#results').textContent.includes('FAIL'),
  );
  const rendererResult = await renderer.locator('#results').innerText();
  check(!rendererResult.includes('FAIL'), rendererResult);
  await renderer.close();
}
