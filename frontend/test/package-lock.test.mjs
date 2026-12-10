import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// v1.66.1. CI installs with `npm ci`, which refuses a lock file that disagrees with package.json. v1.66.0 raised the
// app's version by replacing the text "version": "1.65.0" in both files, and Playwright was at 1.65.0 too, so the lock
// file then said playwright@1.66.0 and every job of run #317 failed at `npm ci`. Nothing on Anthropic's machine runs
// `npm ci` before a merge, so these tests look at the lock file instead.
// Raise the app's version with `npm version --no-git-tag-version X.Y.Z`, never by replacing text.
const read = name => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
const manifest = read('package.json'),
  lock = read('package-lock.json');

test("the lock file carries the app's own version", () => {
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[''].version, manifest.version);
});

test('a package pinned to one version in package.json has that version in the lock file', () => {
  const pinned = Object.entries({...manifest.dependencies, ...manifest.devDependencies}).filter(([, wanted]) =>
    /^\d+\.\d+\.\d+/.test(wanted),
  );
  assert.ok(pinned.some(([name]) => name === 'playwright'));
  for (const [name, wanted] of pinned)
    assert.equal(lock.packages[`node_modules/${name}`]?.version, wanted, `${name} in package-lock.json`);
});

test('every package in the lock file has the version of the file it is downloaded from', () => {
  const packages = Object.entries(lock.packages).filter(([, entry]) => entry.resolved);
  assert.ok(packages.length > 20);
  for (const [name, entry] of packages)
    assert.ok(entry.resolved.endsWith(`-${entry.version}.tgz`), `${name}: ${entry.version} but ${entry.resolved}`);
});
