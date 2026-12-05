#!/usr/bin/env python3
"""Downloads the files of one folder of Showdown's server onto this machine's disk.

Used by .github/workflows/sync-assets.yml, which then uploads the downloaded files to the assets bucket.

    python3 download_folder.py https://play.pokemonshowdown.com/sprites/gen5/ /tmp/assets/sprites/gen5
    python3 download_folder.py https://play.pokemonshowdown.com/audio/ /tmp/assets/audio --suffix .mp3
    python3 download_folder.py https://play.pokemonshowdown.com/sprites/ /tmp/assets/sprites --only itemicons-sheet.png

Why the workflow does not let rclone copy straight from Showdown's server into the bucket (it did until 2026-12-05):
Cloudflare stands in front of Showdown's server and shrinks some images without changing how they look. Its reply to a
download then carries "cf-polished: ok, orig_size=59731" and "content-length: 58601". rclone first asks for a file's
size with a separate HEAD request, and that answer was sometimes the size of the original file. The download that
followed was the smaller file, complete, and the upload failed with "ContentLength=59731 with Body length 58601".
Many files of the first upload failed that way.

So this script never asks for a size ahead of the download. A file counts as complete when the number of bytes that
arrived equals the "content-length" of the very reply that carried them. Python's http client checks that itself and
raises IncompleteRead when a download ends early. A file that ends early is downloaded again from its first byte, up
to ATTEMPTS times, and is never left on disk half written. A file that still fails is named at the end and the script
ends with an error, so the workflow's run turns red.

Only the folder itself is read, not the folders inside it. No more than RATE requests a second go to Showdown's server.
"""
import argparse
import html.parser
import http.client
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ATTEMPTS = 5          # tries for one file before it counts as failed
RATE = 20             # requests a second to Showdown's server, across all threads
THREADS = 8
TIMEOUT = 60          # seconds without a byte before a request is given up
USER_AGENT = 'showdownpro-assets-sync (+https://github.com/mepc36/pokemon-showdown-skins)'


class Links(html.parser.HTMLParser):
    """Collects the address of every link on a folder's listing page."""

    def __init__(self):
        super().__init__()
        self.found = []

    def handle_starttag(self, tag, attributes):
        if tag == 'a':
            self.found.extend(value for name, value in attributes if name == 'href' and value)


def file_names(listing_html):
    """The files a listing page links to, as (address part, name on disk). Folders and other links are left out."""
    parser = Links()
    parser.feed(listing_html)
    files = {}
    for link in parser.found:
        part = link[2:] if link.startswith('./') else link
        # A file of this folder is a plain relative name: no folder in it, no scheme, no query, not the way up.
        if not part or part.endswith('/') or '/' in part or part[0] in '?#.' or ':' in part:
            continue
        name = urllib.parse.unquote(part)
        if '/' in name or '\\' in name or name in ('.', '..') or '\x00' in name:
            continue
        files[name] = part
    return sorted((part, name) for name, part in files.items())


class Pace:
    """Lets at most `rate` requests start per second, whichever thread asks."""

    def __init__(self, rate):
        self.gap, self.next_start, self.lock = 1 / rate, 0.0, threading.Lock()

    def wait(self):
        with self.lock:
            now = time.monotonic()
            start = max(now, self.next_start)
            self.next_start = start + self.gap
        if start > now:
            time.sleep(start - now)


def fetch(address, pace):
    """The complete body of one address. Raises when the reply is an error or ends before its announced length."""
    pace.wait()
    request = urllib.request.Request(address, headers={'User-Agent': USER_AGENT, 'Accept': '*/*'})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as reply:
        body = reply.read()  # raises http.client.IncompleteRead when fewer bytes arrive than "content-length" says
        announced = reply.headers.get('Content-Length')
        if announced is not None and int(announced) != len(body):
            raise http.client.IncompleteRead(body, int(announced) - len(body))
        return body


def fetch_with_retries(address, pace):
    for attempt in range(1, ATTEMPTS + 1):
        try:
            return fetch(address, pace)
        except urllib.error.HTTPError as error:
            # 404 and the like will not change on a second try. A busy or failing server (429, 5xx) may.
            if error.code not in (408, 425, 429) and error.code < 500 or attempt == ATTEMPTS:
                raise
        except (http.client.HTTPException, urllib.error.URLError, OSError):
            if attempt == ATTEMPTS:
                raise
        time.sleep(2 ** attempt)


def download(part, name, source, destination, pace):
    body = fetch_with_retries(urllib.parse.urljoin(source, part), pace)
    if not body:
        raise ValueError('the file is empty')
    # Written under another name first, so a file is on disk under its own name only when all of it is there.
    unfinished = os.path.join(destination, f'.{name}.unfinished')
    with open(unfinished, 'wb') as output:
        output.write(body)
    os.replace(unfinished, os.path.join(destination, name))
    return len(body)


def main():
    options = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    options.add_argument('source', help="the folder's address on Showdown's server, ending with a slash")
    options.add_argument('destination', help='the folder on this machine to download into')
    options.add_argument('--suffix', help='download only files whose name ends with this, such as .mp3')
    options.add_argument('--only', nargs='+', help='download only the files with exactly these names')
    chosen = options.parse_args()
    if not chosen.source.endswith('/'):
        sys.exit(f'The address must end with a slash: {chosen.source}')
    pace = Pace(RATE)
    try:
        listing = fetch_with_retries(chosen.source, pace).decode('utf-8', 'replace')
    except Exception as error:  # the folder's page did not load at all
        sys.exit(f'ERROR: the list of files at {chosen.source} did not load: {error!r}')
    files = file_names(listing)
    if chosen.suffix:
        files = [(part, name) for part, name in files if name.endswith(chosen.suffix)]
    if chosen.only:
        missing = sorted(set(chosen.only) - {name for _, name in files})
        if missing:
            sys.exit(f'ERROR: {chosen.source} does not list {", ".join(missing)}')
        files = [(part, name) for part, name in files if name in chosen.only]
    if not files:
        # An empty list means the listing page changed its form, not that Showdown deleted a whole folder.
        sys.exit(f'ERROR: no file was found in the list at {chosen.source}. Its page may have changed its form.')
    os.makedirs(chosen.destination, exist_ok=True)
    failures, total_bytes = [], 0

    def one(entry):
        part, name = entry
        try:
            return name, download(part, name, chosen.source, chosen.destination, pace), None
        except Exception as error:
            return name, 0, repr(error)

    with ThreadPoolExecutor(max_workers=THREADS) as pool:
        for name, size, error in pool.map(one, files):
            total_bytes += size
            if error:
                failures.append((name, error))
    for name, error in failures:
        print(f'ERROR: {name}: not downloaded after {ATTEMPTS} tries: {error}', flush=True)
    print(f'{chosen.source}: {len(files) - len(failures)} of {len(files)} files downloaded, '
          f'{total_bytes / 1048576:.1f} MiB, {len(failures)} failed', flush=True)
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
