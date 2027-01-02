# Tests

All commands run from the root of the repository, after `npm install`. The mocha tests only need Node.js. They
write to `radata*` folders in the current folder or to temporary folders, and remove them.

| Command | What it runs | Time |
| --- | --- | --- |
| `npm test` | `common.js`, with `rad/rad.js` and `sea/sea.js` in the same process | 1 min |
| `npm run testsea` | `sea/sea.js` alone | 15 s |
| `npx mocha --exit test/sea/nodeauth.js` | accounts over a relay | 1 s |
| `npx mocha --exit test/sea/pq.js`, or `upstream.js`, `webauthn.js` | kinds of keys and the move of accounts to a new key; the SEA tests of amark/gun; passkeys | 5 s to 1 min |
| `npx mocha --exit test/rad/rad.js`, or `book.js`, `migrate.js` | storage | 1 to 30 s |
| `npx mocha --exit test/bug/<name>.js` | one regression test | seconds |
| see [panic/util](./panic/util/README.md) | one test with real relays and browsers | seconds to minutes |

`--exit` is needed because open GUN instances keep the process alive. Run one file of `test/bug` at a time: they
load different parts of GUN.

For the browser tests, serve the repository (`WWW=. npm start`) and open `/test/mocha.html` (the main suite, with
RAD on IndexedDB) and `/test/rad/mocha.html` (Book).

## In this folder

| File | Purpose |
| --- | --- |
| `common.js` | main suite: YSON, utilities, the chain API, the wire, localStorage |
| `mocha.html`, `mocha.js`, `mocha.css`, `expect.js` | the main suite in a browser; mocha and expect.js are copies of those libraries, and the Node.js tests use `expect.js` too |
| `trace.html`, `trace.js` | debugging aid: draws GUN messages as a sequence diagram |
| `gun.html` | empty page with GUN and jQuery, to try things in the console |

## Folders

### `bug/`

Regression tests, one file for each issue or area; the header of each says what went wrong. Exception:
`1243.js` needs a Heroku account and deploys an app. Do not run it by accident.

### `rad/`: storage

| File | Purpose |
| --- | --- |
| `rad.js` | Radix, Radisk, GUN on RAD, splitting files and failing writes |
| `book.js`, `mocha.html` | Book and the Book based `rad.js`, in Node.js and in a browser |
| `migrate.js` | reading, repairing and upgrading the data of older releases; uses the fixtures below |
| `old/`, `old2020json/` | fixtures: data written by the releases in the folder names. `old/snapshots.js` holds all of `old/` as one script |
| `generate-migrate-test.js` | **a generator, not a test**: `node test/rad/generate-migrate-test.js` replaces the tracked fixtures in `old/`, with data that it writes with the old releases from npm. It changes them only when everything has succeeded. Do not run it to test; `--live` checks upgrades without changing the fixtures |
| `bench.js`, `browser.html` | write speed to a relay on port 8765, from Node.js or a browser |
| `bench_splits.js` | speed and integrity while files are split |
| `book.html` | page to try Book by hand |

### `sea/`: security and accounts

`sea.js` is the suite, `nodeauth.js` tests accounts between Node.js clients and a relay, and `sea.html` is a page
that prints the steps of an account to the console. `webauthn.js` tests passkeys.

Two files are the tests of amark/gun, as they are there (January 2027): `pq.js` (kinds of keys, post-quantum
encryption, and the move of P-256 accounts to a new key; 7 of its tests need Node.js 24) and `upstream.js` (its
`test/sea/sea.js`; two tests are skipped, each with the reason). `sea.old.js` is the SEA from before those
changes, which `pq.js` starts as an old peer.

### `panic/`: real relays and browsers

These need packages that are not in `package.json`; see [panic/util/README.md](./panic/util/README.md).

| Test | What it checks |
| --- | --- |
| `1putackget`, `2getget`, `3puts`, `4putackdedup` | basic networking: acknowledgements and requests, and that there are not too many |
| `axe/1no_self` to `axe/5mob` | routing: no useless connections, who is asked, who is subscribed, spreading browsers over relays |
| `axe/data_balance`, `axe/data_balance_webrtc`, `axe/load_balance` | only the requested data is sent, recovery after a crash of the relay, limited requests |
| `holy-grail`, `on-recovery` | recovery after the relay has crashed |
| `holy-basic` | a browser catches up after a 404 page and Back, after a reload, and after its socket closed (from amark/gun; also needs `panic-manager`) |
| `security/proto-faith` | raw attack messages over a WebSocket change neither a user's signed data nor `Object.prototype`, on the relay and in the browser (from amark/gun; also needs `panic-manager`) |
| `s2s-all`, `b2s2s2b`, `curl-server` | sync between relays |
| `no-override`, `set`, `map-late-subscribe`, `large-nodes`, `bulkimport`, `lexical` | reading and writing through a relay |
| `users`, `who`, `thread`, `user-paste`, `shocknet` | SEA accounts and encrypted messages |
| `radisk`, `level` | storage of the relay survives a restart |
| `load`, `chat`, `chat-user`, `latency`, `speak`, `scale`, `infinite-scroll` | load and speed; the sizes are at the top of each file |
| `livestream` | demo with a camera; loads scripts from a CDN, so it does not run by itself |

### Others

- `https/`: self-signed certificate for localhost, used by `bug/https-relay.js`. Its key is public.
- `ptsd/`: benchmarks. Open `ptsd.html` (API), `radix.html` (Radix) or `memory.html` and `memdisk.html` (memory) in a
  browser; run `memdisk.js` and `streampipe.js` with Node.js. `benchmark.js` is a copy of that library, `ptsd.js` its
  page, `perf.js` and `radix.js` the cases, `spam.js` a load generator.
- `server/`: `http.js` is a minimal relay to try `node-write.js` and `node-client.js` against.
- `hub/`: `hub-test.js` tries `lib/hub.js` by hand on this folder; the other files are there to be watched or ignored.
- `normalize/`: page to try `lib/normalize.js`, `lib/meta.js` and `lib/monotype.js`.
