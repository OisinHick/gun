# changes.md — cleanup/modernize-2026 branch log

Detailed record of the cleanup in December 2026, phase by phase. The short list for users is in
[CHANGELOG.md](./CHANGELOG.md).

## Status and handover (2026-12-26)

- **State.** Phases 1 to 8 are finished, and no known bugs are open. The work is on `cleanup/modernize-2026` of
  [OisinHick/gun](https://github.com/OisinHick/gun), which has everything of amark/gun `e66754c`. `master` of the fork is level
  with that commit. There is no pull request for this branch. Pull request 1366 to amark/gun has the older Azure adapter.
- **Documentation.** `README.md`, this file, and the [wiki](https://github.com/OisinHick/gun/wiki), which is a repository
  of its own (`gun.wiki.git`, branch `master`).
- **How to work on it.** Edit `gun.js`, `sea.js` and `lib/`. Then run `npm run unbuild` and `npm run unbuildSea`, which write
  `src/`, `sea/` and `gun.min.js`. Format with `npx prettier --write`. The tests are listed in `README.md`, and those with
  several relays and browsers in `test/panic/util/README.md`.
- **Careful.** `lib/service.js`, `lib/restart.js` and `lib/reboot.js` change the system: they install a systemd unit or a cron
  entry. `npm start` uses the first two. In a test, pass `service: false`, and look at `crontab -l` afterwards.
- **To do.**
  - Try `lib/azure.js` with a real Azure account. It was tested with the Azurite emulator.
  - Turn on GitHub Actions for the fork. The steps of `ci.yml` pass locally, but have not run on GitHub.
  - Tests that were not run: see "Left open" in Phase 7.
- **Limits.** Large nodes can still arrive incomplete between two peers that both run older versions. `require('gun')` in an ES
  module bundle for Node fails, `import` works. Relays that reach each other through a proxy on a private network need
  `dialback: true`.

The sections below are a log: each one describes the state at its own time, and later phases correct earlier ones.

## Baseline (before any changes) — 2026-12-24

| Suite | Command | Result |
|---|---|---|
| core | `npx mocha --exit test/common.js` | **181 passing, 11 pending, 1 FAILING (pre-existing)** |
| sea | `npx mocha --exit test/sea/sea.js` | 42 passing, 1 pending |
| radisk migration | `npx mocha --exit test/rad/migrate.js` | 31 passing |

Pre-existing failure (NOT caused by this work, must not get worse):
- `Gun > API > once on link to nothing deep @mimiza` — 2000ms timeout in test/common.js.

Environment: node v26.15.1, npm 11.21.3, deps installed fresh (`npm install`, 114 packages).

## Key architectural facts established (guide all edits)

1. **Generated vs source**: `lib/unbuild.js` SPLITS the monolith `gun.js` into `src/*.js`
   (`npm run unbuild`) and `sea.js` into `sea/*.js` (`npm run unbuildSea`). `gun.min.js` is
   uglify output. Therefore: **edit `gun.js` / `sea.js` / `lib/*.js` only; never hand-edit
   `src/`, `sea/` (generated), or `gun.min.js`.** Regenerate after source edits.
   Note: `src/book.js` IS consumed at runtime by root `rad.js` + `test/rad/book.html`, so
   `src/` cannot be deleted — but nothing else loads it (browser.js/axe.js/nts.js/lib/server.js
   all load `gun.js` directly).
2. `lib/` files are the **published npm API surface** (package.json has no `files` field).
   Users `require('gun/lib/rs3')` etc. In-repo-unreferenced ≠ dead for adapters/plugins.
   Deletion restricted to: broken modules, clearly-experimental internals, zero-mention files.
3. `index.js` → `lib/server.js` → `gun.js` + storage/wire plugins. `browser.js` is the browser entry.

## Phase 1 — dead & broken code removal

Verification method for every file: repo-wide word-boundary grep of all mentions
(code, tests, examples, html, md, json — excluding vendored `test/mocha.js`,
`gun.min.js`, `.repowise` index, and test-data dirs), plus a load test
(`node -e "require(...)"`) where relevant. Known false positives ruled out:
"Carole"/"Barolet" (contact names) matched `role`, "Viafore" matched `afore`,
"graphs"/"erase" matched `ras`, `test/mocha.js` internal `require('./utils')`
is mocha's own module, not `lib/utils.js`.

### Batch 1 (2026-12-24) — 15 files, 1,234 lines deleted

**Broken on load (crash or missing dependency):**
| File | Lines | Evidence |
|---|---|---|
| `lib/hot.js` | 122 | Throws `ReferenceError: meta is not defined` on require; 0 refs |
| `lib/mobile.js` | 27 | **Restored later, see Phase 5.** Removed because it is ESM and fails under `require` in Node; it is meant for Metro (React Native), and the React Native guide tells people to import it |
| `lib/uws.js` | 30 | `require('uws')` — package not in dependencies; only other ref is a commented-out require in `test/sea/sea_old.js`; self-labelled "Experimental" |
| `lib/match.js` | 90 | `require('../src/type')` — target does not exist; the live `Gun.text.match` is defined inside `gun.js` itself (deprecated-shim section, ~line 2218) and used by `sea/certify.js`; standalone copy redundant + broken |

**Self-declared dead / unmaintained / deprecated / experimental:**
| File | Lines | Evidence |
|---|---|---|
| `lib/ipfs.js` | 45 | Header: "IPFS PLUGIN NOT OFFICIALLY MAINTAINED! PROBABLY WON'T WORK!"; 0 refs |
| `lib/radisk2.js` | 525 | Prints "RADISK 2!!!!" on load; abandoned v2 experiment; 0 refs (live adapter is `lib/radisk.js`) |
| `lib/rls.js` | 46 | **Restored later, see Phase 7.** Header: "DEPRECATED: use lib/rindexed.js or lib/ropfs.js instead"; only ref is a commented-out script tag |
| `lib/ras.js` | 129 | **Restored later, see Phase 5.** Removed because it prints a deprecation notice; it works, and the React Native guide documents it |
| `lib/wsproto.js` | 104 | Standalone WebSocket wrapper superseded by `lib/ws.js` (138 refs); 0 real refs (only its own doc comment) |
| `lib/untitled.js` | 49 | Orphaned put-dispatch fragment; 0 refs |
| `lib/role.js` | 60 | Experimental (`Gun.debug=1`, `console.log('********')`, unresolved design notes); 0 real refs |
| `lib/afore.js` | 13 | **Restored later, see Phase 7.** 13-line listener-chain helper; 0 real refs |

**Trivial zero-ref internals:**
| File | Lines | Evidence |
|---|---|---|
| `lib/nomem.js` | 10 | **Restored later, see Phase 7.** /dev/null store stub; 0 refs |
| `lib/rmem.js` | 21 | **Restored later, see Phase 7.** In-memory store stub; 0 refs |
| `test/index.js` | 18 | Entirely commented out (`@std/esm` era), requires nonexistent `../lib/server.mjs` |

**Explicitly kept after audit** (not dead — do not re-litigate without new evidence):
root `as.js`/`axe.js`/`nts.js`/`rad.js` (live example/test-page refs), `lib/text-encoding/`
(consumed by `sea/shim.js` and the react-native example shims), `lib/utils.js`
(deprecated compat shim — published surface, kept), `lib/erase.js`, `lib/forget.js`,
`lib/mix.js`, `lib/book.js`, `lib/unset.js` (user-facing opt-in plugins = published API),
`lib/fork.js`, `lib/jsonp.js` (live refs from `lib/restart.js`, `lib/wsp.js`), `sea/secret.js`,
`sea/https.js`, `test/mocha.js` (vendored, loaded by `test/mocha.html`).

**Post-batch tests (clean DB each run):**
- `npx mocha --exit` → **183 passing, 11 pending, 0 failing** (matches baseline exactly)
- `npx mocha --exit test/sea/sea.js` → **42 passing, 1 pending** (baseline)
- `npx mocha --exit test/rad/migrate.js` → **31 passing** (baseline)

## Phase 2 — stale artifacts & test hygiene

### Batch 2 (2026-12-24) — 25 test files deleted, 1 packaging bug fixed

**Deleted (zero references from any runner, npm script, CI workflow, or live suite;
each verified broken or scratch):**
| Path | Why dead |
|---|---|
| `test/old/` (11 files, 52K) | Broken relative requires (written for wrong directory depth: `./expect`, `../gun`, `../lib/file` don't resolve from `test/old/`); requires unpublished `theory` package; `all.js` begins with `return;` making the rest unreachable |
| `test/tmp/` (11 files, 300K) | Scratch directory (contacts.html 244K demo dump, mitra/, bigsync.js, one-off html pages); zero references |
| `test/sea/sea_old.js` | Superseded by `test/sea/sea.js` (run via `npm run testsea`); requires deleted `./uws` and broken `./s3`, `./wsp/server` |
| `test/rad/rad.book.spec.js` | Requires `../../lib/radisk3` — a library that does not exist and never shipped |

**Fixed:**
- `package.json` `prepublishOnly` reminder referenced `test/rad/unified.html`, which does
  not exist (confirmed via repo-wide find). Pointed it at the real `test/rad/mocha.html`.
  (Reminder string only — no executed path was broken.)

**Explicitly kept after audit:**
- `test/bug/` — all 6 regression tests smoke-tested: they LOAD OK (earlier "broken require"
  report was a false alarm; `../../gun`, `../../lib/*`, `../expect` all resolve correctly).
- `test/https/` — required by `test/panic/scale.js` + `speak.js` (`require('gun/test/https/test')`).
- `test/normalize/` — `lib/normalize.js` is live (script-tagged by `examples/party.html`,
  `examples/docs.html`).
- `test/rad/old/` + `test/rad/old2020json/` — LIVE FIXTURES for `test/rad/migrate.js`
  historical-snapshot & crash-recovery tests (lines 719, 974, 1244, 2611).
- `test/ptsd/`, `test/hub/`, `test/server/`, `test/debug/` — small manual/stress test pages,
  functional, zero refs but not broken; left in place (low deletion value).

**Post-batch tests (clean DB each run):**
- `npx mocha --exit` → **183 passing, 11 pending, 0 failing** (baseline)
- `npx mocha --exit test/rad/migrate.js` → **31 passing** (baseline; fixtures intact)
- `npx mocha --exit test/sea/sea.js` → **42 passing, 1 pending** (baseline)

## Phase 3 — readability & modernization (source-of-truth files, test-gated)

### Batch 3 (2026-12-24) — 3 dead plugins deleted, list.js cleaned, README modernized

**Deleted: `lib/not.js` (16 lines) — broken stub, zero refs.**
- *Corrected in Phase 5:* tested against the current engine, `.not(callback)` never calls its
  callback, so nothing that works today depends on it. The API page of the wiki did mention it.
- Defined `Gun.chain.not`; nothing in the repo requires or loads it (word-boundary grep
  over js/html/json — no script tags in any test page either).
- Code is broken beyond use: `this.get(ought, {not: cb})` passes a *function* where a
  graph key is expected; the only success path evaluates a bare `need.to.implement;`
  → `ReferenceError`; its bug-report link points at gitter.im (Gitter is defunct).
- The only `.not()` tests (`describe('some nots')`, test/common.js:5786) sit behind the
  author's `return;` guard (see finding below) and target an older internal API.

**Deleted: `lib/evict.js` (64 lines) — dead no-op, zero refs.**
- Nothing requires it; `lib/server.js:24` has `//require('./evict');` commented out.
- Its memory-eviction wiring is commented out by the author; the soul tracking it does
  (`gun._.evict.*`) has zero readers anywhere in the repo.
- `lib/radisk.js`'s internal `evict()` is unrelated (its own local function).

**Deleted: `lib/super.js` (37 lines) — dead, zero refs.**
- `Gun.subs` / super-peer subscription tracking has zero references anywhere (the `.subs`
  hits in gun.js:1498, src/on.js:10, lib/promise.js:31 are unrelated event-object props).
- Not loaded by core; contains empty if/else branches; no-op in browsers (`if(Gun.window){ return }`).

**Cleaned: `lib/list.js`.**
- Removed the trailing dead test IIFE (unreachable scratch beginning with `return;`).
- Removed stray debug `console.log("last is", val)` inside `gun.last` (author debug leftover,
  not functionality).
- File KEPT: `Gun.chain.list` is a working published plugin — unlike the three above,
  deleting it would break anyone who requires it, and it is not broken.

**Docs: README.md modernized (commits 0f73efc content + 48a9f33 line-endings).**
- Grammar fix; invalid HTML attr `vlign` → `valign` (6 occurrences).
- Replaced the ~3,000-char single-line contributor shoutout (which the file itself admits
  is "infinitely old & way out of date") with a concise thanks + links to the maintained
  wiki/contributors pages. Drafted by Claude Code, reviewed line-by-line.
- Testing section updated: mocha is a devDependency (`npx mocha --exit` / `npm test`),
  DB-clear command corrected to `rm -rf radata data.json radatatest`.
- Defunct Zeet.co deploy subsection removed (service rebranded to Vercel in 2016).
- CRLF → LF normalization (README was the only tracked text file with CRLF; committed
  separately as a purely mechanical change).

**Finding (documented, deliberately NOT actioned): ~half of test/common.js is author-disabled.**
- The file contains ~340 `it()` blocks, but a full run registers only ~193
  (182 passing + 11 pending for common.js alone).
- Cause — author `return;` guards at describe-body level:
  - Lines 763 / 875 / 902: `describe('ify'/'Schedule'/'Union')` return immediately after
    printing "TODO: BUG! Upgrade ... tests to new internal API!".
  - Line 4521 (inside `describe('API')`): stops registration of everything after it —
    including `describe('some nots')` (5786), `random` (6116), `prototype crash` (6451),
    `map able` (6552). Verified: `mocha -g "some nots"` matches 0 tests.
  - Lines 4610, 4792, 4825, 4875, 7307-7309: further guards inside the API body.
  - Line 8607: `describe('Streams')` returns with the same TODO message.
- **Hazard:** behind the guards at 4792/4825 sit `it.only(...)` tests — if anyone removes
  a `return;` without auditing, mocha would collapse the whole suite to a single test.
- `describe('talk to live server tests')` (4184-4200) is block-commented out (it hits a
  live heroku server).
- Re-enabling these tests means rewriting them against the current internal API — a
  behavior-changing project of its own, out of scope for this behavior-preserving pass.
  Documented here so future work knows the suite's true coverage boundary.

**Post-batch tests (clean DB each run):**
- `npx mocha --exit` → **183 passing, 11 pending, 0 failing** (baseline)
- `npx mocha --exit test/rad/migrate.js` → **31 passing** (baseline)
- `npx mocha --exit test/sea/sea.js` → **42 passing, 1 pending** (baseline)

### Batch 4 (2026-12-24) — lib module readability pass (comments + dead code only)

**Policy for published lib modules:** code lines stay byte-identical; only
explanatory header comments, misleading-comment fixes, and provably-dead line
removals. No var→let/const conversions or renames in this pass — deliberate,
to keep diffs zero-risk reviewable for a "precise piece of kit" whose test
suite is ~half author-disabled. A conversion pass can follow as a separate,
gated batch if wanted.

| File | Change |
|---|---|
| `lib/later.js` | Header comment (delayed subscription open; loads `open` plugin) |
| `lib/unset.js` | Header comment (unlink semantics via `node._.put._['#']` soul → null) |
| `lib/then.js` | Header comment + fixed misleading comment on `.then()` — it claimed "promise for the data, key" but a Promise resolves a single value: the `key` from `gun.once()` is silently dropped. Quirk documented, behavior unchanged |
| `lib/path.js` | Header comment + removed one dead commented-out line |
| `lib/stats.js` | Header comment + removed dead code: unused module-level `exec`/`noop` (only use was a commented-out `exec("top -b -n 1")` line), orphaned `//}, 1000 * 15);`, `//return;`. Verified `console.STAT` — installed here — is a LIVE cross-module instrumentation surface (gun.js, lib/store.js, lib/wire.js, lib/radisk.js, lib/rindexed.js, lib/radmigtmp.js, src/dup.js) and kept it |
| `lib/multicast.js` | Header comment (UDP multicast mesh transport; note: loaded BY DEFAULT via lib/server.js:25, opt out `{multicast: false}` / `MULTICAST=false`) |
| `lib/env.js` | Header comment (env/path normalization infra required by server/service/shunt/wire/rfs/rs3/serve/fence/exit/email + stats/multicast). Author's original "lol so much code" comment kept |

**Also fixed (commit abed4cd):** `test/panic/level.js` had 5 requires pointing
outside the repo (`../../../index`, `../../../lib/level` from a two-levels-deep
file) — repointed to `../../index` / `../../lib/level` (both exist; `node --check`
passes). Note: that manual panic test additionally needs panic-server/
panic-manager/leveldown/encoding-down/levelup (not deps of this checkout) to run.

**Investigated & kept:** `test/panic/` (31+ files) is the author's manual
load/soak-test infrastructure — needs the npm packages panic-server (1.1.1) &
panic-manager (1.2.0), which still exist on the registry, so revivable, not dead.
`test/rad/crash.js` & `recover.js` are NOT broken (earlier report was a false
alarm — the `../lib/file` require is commented out; real requires use correct
`../../` depth and lib/fsrm.js + test/expect.js exist).

**Post-batch verification:** `node --check` on all 7 files; module-load smoke
tests (chain plugins, env, stats, multicast, and the full `lib/server.js`
require graph); full suite **183 passing, 11 pending, 0 failing** (baseline).

### Held-out opt-in plugins — audit result (2026-12-24): ALL KEPT

The previously held-out "possible dead code" set was audited; every file is
either functional public API or an intentional marker:

| File | Verdict | Evidence |
|---|---|---|
| `lib/erase.js` (28 ln) | KEEP — functional plugin | `root.on('put')` handler that erases null-valued entries from the graph; opt-in via `require('gun/lib/erase')`; zero internal refs but a real public API surface |
| `lib/forget.js` (20 ln) | KEEP — functional plugin | history-forgetting via `opt.forget`; same opt-in pattern |
| `lib/mix.js` (16 ln) | KEEP — functional plugin | overrides `Gun.state.node` with `Gun.HAM` merge logic; opt-in |
| `lib/book.js` (1 ln) | KEEP — intentional tombstone | prints "Officially moved to gun.js core, use gun/src/book.js on own." — a migration marker, not dead code; `src/book.js` (9.2 KB) is the real implementation, required by `src/index.js` |
| `kit/web.js` + `kit/web.css` (36 KB) | KEEP (held) | author's browser dev kit (mobile console view, ears); ZERO references anywhere in repo/docs — but external pages could hotlink from the gun repo; deletion is the user's call |
| `test/rad/book.js` + `book.html` | KEEP — live manual browser test pair | `book.html` loads `src/book.js` (which sets `setTimeout.Book`) + root `rad.js`; `book.js` uses `setTimeout.Book` in browser — the `lib/book` tombstone require is a Node-only fallback that never fires on that page; not run by any Node runner (by design) |

**Docs/types consistency check:** no references to ANY module deleted in
batches 1–3 (`lib/not`, `lib/evict`, `lib/super`, `lib/ipfs`, `lib/match`, …)
in `types/`, `*.d.ts`, `README.md`, `AGENTS.md`, or `test/mocha.html` —
deletions left no dangling doc references.

### gun.js comment pass (commit 9d5497c)

Claude Code comments-only pass over `gun.js` (2,649 → 2,876 lines): file
header explaining module structure / chain API / HAM merge / mesh/DAM /
entry points / the `onto` middleware convention; section dividers for all
19 internal modules; function-level comments on the CRDT core (`ham`/`put`/
`fire`/`back`), chain in/out handlers, get/put/set internals, mesh routing,
websocket reconnect and the localStorage adapter.

**Acceptance gate verified:** `git diff --numstat gun.js` = **227 added /
0 deleted** (zero code lines touched), `node --check` OK, full suite
183/11/0 baseline. Two comments corrected during hand-review (header +
shims divider claimed `Gun.*` helpers; the section actually defines
module-local `Type.*`/`Node`/`Val`/`Graph`).

### Latent-issue investigations (found during the comment review)

1. **Dangling `Gun.obj` / `Gun.text` references — DOCUMENTED, DEFERRED.**
   The chain `output()` LEX-get branch (gun.js ~line 1042) calls
   `Gun.obj.map` / `Gun.obj.empty` / `Gun.text.match`, and `lib/mix.js`
   calls `Gun.obj.copy` — but nothing in the repo ever assigns `Gun.obj` or
   `Gun.text`. Root cause: the deprecated-shims section that defines
   `Type.obj`/`Type.text` is guarded by `if(''+u == typeof Gun){ return }`
   and `Gun` is not a module-level identifier in Node (each USE section
   declares its own local `var Gun = USE('./root')`), so **the whole shim
   section is a no-op in Node** — it only runs in browsers where
   `window.Gun` is global. The identical dangling calls exist on master
   (gun.js:927-928 there) — pre-existing, NOT a batch-1 regression (the
   deleted `lib/match.js` was a standalone export, never required by
   anything). A repro attempt (`g.get('chat').get({'~':'b'}).once(...)`)
   did NOT reach the branch — reachability via the public API is
   unproven. A trial fix (re-export `Gun.obj`/`Gun.text` at the section
   end) was REVERTED: it is a no-op in both environments (unreachable in
   Node; `Type` *is* `Gun` in browsers) and real fixes need hot-path
   surgery on a zero-coverage branch. Deferred as a design decision.
2. **`lib/server.js` `opt.super`/`opt.faith` defaulting — UNDERSTOOD, LEFT
   UNTOUCHED.** `var u` (server.js:4) is never assigned, so
   `if(u === root.opt.super)` is `undefined === undefined` → true when the
   option is absent → **the server defaults `opt.super` and `opt.faith` to
   true via an accidental path**. Fragile but load-bearing (removing it
   changes server behavior); documented, not touched.
3. **`node -e "const Gun = require('./gun')"` throws — NOT A BUG.** A
   top-level `const Gun` in a `node -e` script (script context = global
   lexical scope) is in TDZ while `require()` runs; gun.js's module-level
   shim IIFE does `typeof Gun`, which hits the TDZ binding and throws
   "Gun is not defined". Real consumers are unaffected (CommonJS/ESM
   module-scoped `const`/`var` never enter the global lexical env). No
   action; noted because it masquerades as a load failure.

### Batch 6 (2026-12-24) — examples/ prune (Claude Code audit + hand verification)

Read-only Claude Code audit over all of `examples/` (239 files), then every
candidate hand-verified (content, references inside+outside examples/, git
tracking) before deletion.

**Deleted (12 tracked entries):**

| File | Reason |
|---|---|
| `examples/Main.js` | Broken orphan: 33 ES imports from `./iris/js/...` but `examples/iris` is a **broken symlink** to `node_modules/iris-messenger/src` (not installed). Zero references |
| `examples/iris` | Broken symlink, tracked in git — same cause as Main.js |
| `examples/basic/emoji.html` | 2-line "Moved to ./chat.html" redirect stub |
| `examples/basic/paste.html` | 2-line "Moved to ./note.html" redirect stub |
| `examples/basic/user.html` | 2-line "Moved to ./post.html" redirect stub |
| `examples/chat/user.html` | Dead: SEA script commented out → `gun.user` undefined → body never runs; entire file a no-op |
| `examples/hapi.js` | Broken against modern npm: requires deprecated unscoped `hapi`/`inert` (now `@hapi/*`). `express.js` remains the maintained framework example |
| `examples/start.js.html` | 21-line XHR hash-loader scratch; not a Gun demo; zero references |
| `examples/vanilla/{screen,todo,user,video}.html` | CDN rewrites duplicating `basic/*` + `todo/index.html`; `video.html` hard-codes defunct `gun-us/gun-eu.herokuapp.com` peers. Zero references; directory removed |

**Kept (audit correction):** `examples/react/todo.html` — documented as a
project template in `examples/react/README.md` (the audit's outside-examples
reference check missed this internal one).

**Why examples/ is runtime infrastructure, not just demos:** `examples/http.js`
is the npm `start` relay entry (package.json, Dockerfile, `lib/tune.sh`,
`lib/reboot.js`, needs `restart.js`); `install.sh`/`https.sh`/`relay.service`
are run/copied by `lib/service.js` `demo()`; `examples/jquery.js` is test
infrastructure for ~35 `test/panic/*` files + `test/gun.html`/`trace.html`/
`ptsd/*.html`/`normalize.html`; `examples/infinite-scroll/*` is loaded by
`test/panic/infinite-scroll/index.js`; `smoothie.js`+`stats.html` are a pair;
`index.html`/`style.css`/`pop.png` are the public relay site. All verified
present after the prune.

**Trimmed:** `examples/contact/index.html` — removed the commented-out
`/Users/mark/Dropbox/...` script block (5 lines); live tags untouched.

**Audit bonus:** no example references ANY module deleted in batches 1–3.

**Post-batch verification:** full suite **183 passing / 11 pending / 0 failing**
(unchanged — nothing in `test/` requires the pruned files).

### Batch 7 (2026-12-24) — test/common.js dead-comment-block cleanup

`test/common.js` (8,793 lines) held 33 `/* */` blocks. Every one was
classified before touching anything (parser inventory + manual reads):

- **Kept** 11 single-line inline comments inside active code (removing them
  would modify code lines), 2 inline multi-line comments inside active
  statements (6794-6796, 6801-6803), and 5 descriptive/design notes
  ("Biggest challenges so far", JSON graph sketch, cache-reasoning notes,
  chain-architecture notes, Depp API sample trace).
- **Deleted 13 disabled/dead blocks (~494 lines)** plus one in-line comment
  strip on an active `}` line:

| Lines | Content |
|---|---|
| 49-71 | disabled 'verbose console.log debugging' test |
| 337-352 | disabled `it.skip('sum')` |
| 1228-1235 | disabled localhost-peer setup |
| 2906-2928 | disabled 'get recursive map' test |
| 4184-4200 | disabled 'talk to live server' test (defunct heroku URLs) |
| 4204-4217 | commented-out scratch (`nl/app` debugging) |
| 4274-4336 | disabled 'Memory management' test |
| 4434-4449 | disabled 'circular contexts are not copied' test |
| 6641-6697 | disabled deprecated `.set` test ("API 0.3 BREAKING CHANGE") |
| 7617-7624 | commented-out `put()` scratch |
| 7664-7845 | **182 lines — author's own note: "TODO: These tests should be deleted."** |
| 7858-7861 | commented-out assertions inside an active test |
| 8099-8161 | disabled 'simulate json app' ("This test didn't work...") |
| 8407-8412 | `}/*,` → `}` on 8407 + deleted commented-out `group2` fixture |

**Investigated, kept as intentional author markers:** `describe('Streams')`
(now ~line 8106) is deliberately disabled at the top by the author —
`console.log("TODO: BUG! Upgrade UNION tests to new internal API!");
return;`. That guard is the "stray `return;`" flagged in earlier notes (it
is at ~8607, not 1225). Kept — it documents a known TODO.

**Result:** 8,793 → 8,294 lines. **Verification:** `node --check`, full
suite **183/11/0 unchanged** (common.js is the harness itself — the suite
is the gate). Pre-edit backup: `/workspace/.scratch/common.js.bak`.

### Batch 8 (2026-12-24) — core lib modules comment pass (Claude Code, reviewed)

Comments-only Claude Code pass over the 14 core library modules, applying
the gun.js lessons (zero-deletion gate + verify-every-claim). **Total
+770 / −0** after restoring one trailing space the pass stripped from
utils.js — all 14 files are additions-only:

| File | +ln | File | +ln |
|---|---|---|---|
| `lib/radisk.js` | 165 | `lib/normalize.js` | 39 |
| `lib/store.js` | 75 | `lib/resync.js` | 44 |
| `lib/pq.js` | 63 | `lib/ignore.js` | 37 |
| `lib/wire.js` | 57 | `lib/shunt.js` | 37 |
| `lib/meta.js` | 46 | `lib/rfs.js` | 35 |
| `lib/yson.js` | 46 | `lib/les.js` | 49 |
| `lib/utils.js` | 40 | `lib/lex.js` | 42 |

Headers cover: purpose, real load path (verified by grep), exports and
consumers, data flow, gotchas (yoda style, single-letter vars, hoisting,
global side effects). radisk.js documents the on-disk layout (chunk files
named after their lowest key, `!` first chunk, `%1C` directory marker).

**Gate verified:** `git diff --numstat` = 0 deletions on all 14;
`node --check` × 14; full suite **183/11/0**.

**Accuracy spot-checks (all verified true):** wire.js `opt.puff` default 9
(gun.js:1893); radisk `!` chunk origin + `module.exports = Radisk`;
rfs.js `module.exports = Store` (Claude self-corrected this one in-file);
store.js `false && id` (line 79); pq.js `SEA.pq.verify` dangling route
(sea/verify.js:19, guarded); les.js `gc_enable` ternary quirk.

**Suspicious code found — documented in-place as comments, NOT fixed**
(comments-only pass; zero behavior change):

- `lib/les.js`: `gc_enable: false` cannot disable GC (`opt.gc_enable ?
  opt.gc_enable : true` yields true for false); `dequeueNode`/`collectNode`
  remove the queue head instead of the matching entry (can TypeError on a
  one-entry queue); the timer is never cleared/unref'd; bare
  `require("gun")` fails outside browsers (pre-existing on master; dormant
  — nothing requires les in Node).
- `lib/pq.js`: `sea/verify.js` routes `c` payloads to `SEA.pq.verify`,
  which is never defined (safe: existence-guarded).
- `lib/normalize.js`: implicit globals (`sAdd`, `pAdd`, `n2`, `t2`);
  `$.extend(true, baseOpt, customOpt)` mutates shared defaults (custom
  options leak into later calls); `get(o, 'str')` returns the property
  named by the first character; `h1` listed twice.
- `lib/store.js`: `count`, `obj_empty`, `statp` unused; `false && id` is
  a permanently-disabled argument.
- `lib/ignore.js`: in fast-path buckets, a `build/` pattern also matches a
  file named `build`.
- `gun.js:2490` + `lib/utils.js:99`: `Type.obj = Type.boj || {...}` —
  `boj` is a typo for `obj`, making the `||` guard inert (always assigns
  the fresh literal). Harmless: nothing defines `Type.obj` earlier, and
  the shims section is a no-op in Node (browser-only guard) — consistent
  with the batch-5 dangling-`Gun.obj` investigation.

### Batch 9 (2026-12-24) — safe issue fixes (behavior-preserving, suite-gated)

Fixed the batch-8 findings that are *provably* behavior-preserving — no
observable change in any reachable code path. Verified: `node --check` ×3,
full 3-suite re-run green (**183-11-0 / 31-0 / 42-1**), `require('./gun')`
load smoke.

**Fixed:**

- `gun.js:2490` + `lib/utils.js:99` — `Type.obj = Type.boj || {...}` →
  `Type.obj = Type.obj || {...}`. The `boj` typo made the `||` guard inert.
  Proven safe: (a) the two lines are byte-identical (`diff`); (b) `Type.obj`
  has no earlier assignment anywhere (`grep`), so at gun.js:2490
  `Type.obj || {...}` ≡ `Type.boj || {...}` (both undefined → fresh literal);
  (c) in browsers utils.js loads after gun.js, and "keep vs overwrite" is
  unobservable because the literals are identical. Now matches the standard
  `X = X || ...` shim pattern.

- `lib/normalize.js` `moveSpace()` — `sAdd`, `pAdd`, `n2` were implicit
  globals (assignment without declaration; would throw in strict mode). Now
  proper function-local `var` declarations. Proven safe: no `window.*` reads
  anywhere (`grep`); uses are function-local.

- `lib/normalize.js` `next()` — `t2` was an implicit global; now declared in
  the existing `var` list. Same verification.

**Reviewed and deliberately NOT fixed** (would change behavior; left
documented per batch 8 — these need explicit user approval):

- `lib/store.js:79` `false && id` — the commented line 78 (`//}, id, DBG &&
  ...)`) shows the author *intentionally* disabled the `id` argument. Removing
  it would shift `DBG` into the 4th positional arg (a different bug). This is
  a disabled feature, not a defect. Left as-is. (Narrowed from the earlier
  "safe" proposal after inspection.)
- `lib/normalize.js` shared-defaults mutation (`$.extend(true, baseOpt,
  customOpt)` mutates `baseOpt`, leaking options across calls) — a real bug
  but changing live behavior. Left documented.
- `lib/les.js` dormant bugs (gc_enable ternary, queue-head removal, bare
  `require("gun")`) — the module is dormant in Node (nothing requires it) and
  fixing it changes behavior of a currently-unreachable module. Left documented.
- `test/rad/{crash,recover}.js` — the "broken require" note was stale: the
  active requires use correct `../../` paths, `lib/file.js` exists, and both
  pass `node --check`. Not broken; left as-is.

## Phase 4 — documentation cleanup

README.md was modernized under Phase 3 / Batch 3. The remaining doc surfaces
(`types/*.d.ts`, `examples/`, `RELEASE.md`, `SECURITY.md`, `CHANGELOG.md`,
`AGENTS.md`) were audited in batch 9: **clean** — no stale references to any
of the 40+ files deleted across this branch (checked `lib/` paths and require
statements), and the type declarations reference no dangling APIs
(`Gun.obj`/`Gun.text`/deleted modules). No doc changes were needed. (There is
no `docs/` directory in this repo.)

**Build-artifact note (`src/`):** `src/*.js` and `sea/*.js` are generated from `gun.js` and
`sea.js` by `lib/unbuild.js`. Phase 4 left `src/` out of date on purpose; Phase 5 regenerated
both, so that they match their sources again.

## Pre-push history hygiene (2026-12-25)

Before pushing to the fork, the branch was found to accidentally track 5 local
agent/editor config paths (7 files) that do not exist on master and are not
part of the cleanup: `.claude/`, `.codex/`, `.vscode/`, `AGENTS.md`, and
`.github/copilot-instructions.md`. They were swept into the batch-2 commit by
a blanket `git add -A` (that commit's intent was test-file deletions only).

Because the branch had never been pushed, the paths were removed from every
commit in `master..HEAD` with `git filter-branch --index-filter` (a history
rewrite). Verified: the pre- and post-rewrite tips differ only by those 7
files (111 deletions; no code touched); no commit tree in the branch contains
them; `require('./gun')` still loads; a secret-pattern scan of the full
pushed diff returns 0 matches. All commit hashes from batch 2 onward changed —
the hash references in this document were remapped to the post-rewrite hashes.
The dotfiles remain on disk as untracked local config (backed up under
`/workspace/.scratch/dotfiles-backup/` before the rewrite). The pushed branch
publishes none of these paths in any commit.

## Test results after each batch

| Batch | Command | Result |
|---|---|---|
| 1 | `npx mocha --exit` / sea / migrate | 183-11-0 / 42-1-0 / 31-0-0 (baseline) |
| 2 | `npx mocha --exit` / migrate / sea | 183-11-0 / 31-0 / 42-1-0 (baseline) |
| 3 | `npx mocha --exit` / migrate / sea | 183-11-0 / 31-0 / 42-1-0 (baseline) |
| 4 | `npx mocha --exit` + load smoke tests | 183-11-0 (baseline) |
| 5 | investigation only (no code changes) | 183-11-0 at 9d5497c |
| 6 | `npx mocha --exit` after examples prune | 183-11-0 |
| 7 | `node --check` + `npx mocha --exit` after common.js cleanup | 183-11-0 |
| 8 | `node --check` ×14 + `npx mocha --exit` after lib comment pass | 183-11-0 |
| 9 | `node --check` ×3 + 3-suite re-run after safe fixes | 183-11-0 / 31-0 / 42-1 |
| pre-push | history-rewrite verification (tip diff, per-commit tree scan, load smoke, secret scan) | no code touched; GUN_LOADS_OK; 0 secret matches |

## Phase 5 — readability pass over the whole codebase (2026-12-25)

Goal: clear names, useful comments, current syntax and no dead code in every file, with the same
behaviour as before.

### What changed

- **Names.** One- and two-letter variables were given names that say what they hold, in `gun.js`,
  `sea.js`, `lib/`, `test/`, `examples/` and the scripts inside the HTML pages. Loop counters and
  names that are part of an API kept their form. Property names on the wire, on disk and on the
  chain (`put`, `get`, `#`, `>`, `_`, `tag`, `ack`, ...) are unchanged, since other peers, stored
  data and plugins rely on them.
- **Comments.** Files and non-obvious functions now say what they are for. Jokes, notes to self and
  commented-out code were removed; warnings that still apply were kept and reworded.
- **Syntax.** `const`/`let`, arrow functions and braces where they do not change meaning. Shipped
  files stay within ES2017. Files that are loaded with a `<script>` tag keep their top-level `var`s,
  because other scripts use them as globals.
- **Formatting.** Prettier, with the settings now in `.prettierrc.json`.
- **Generated files.** `src/` and `sea/` were regenerated from `gun.js` and `sea.js`.

Left alone: vendored code (`test/mocha.js`, `test/expect.js`, `test/json2.js`, `lib/text-encoding`,
`lib/ison.js`, `lib/wave.js`, jQuery, smoothie, the React Native copies of SEA and webview-crypto),
stored test fixtures (`test/rad/old*`), and `gun.min.js` (see below).

### How it was checked

- Each renamed file was parsed before and after, and the two syntax trees compared with the names of
  local variables ignored. They had to be equal. Files with a deliberate change are listed below.
- The Node suites were run on the result (table at the end).
- 52 HTML pages were opened in headless Chromium from the old and the new tree, without network.
  Each page reported the same script errors, or none, in both.
- `test/mocha.html` and `test/rad/mocha.html` were run in headless Chromium on both trees:
  182 passing in the first, 34 in the second. "Read across the pages" in the second fails at random
  in both trees (5 of 10 runs before, 4 of 10 after, with the same random seeds). `test/sea/sea.html`
  stops with the same error in both.
- Not run: the PANIC tests (they need several machines or browsers), the React Native, Angular and
  Vue/SQLite example apps, and anything that needs a cloud account.

### Fixed

| File | Fault |
|---|---|
| `lib/reboot.js` | Replaced the whole crontab if it contained the letters "no" anywhere. Now only starts a new one if `crontab` says that there is none |
| `lib/shunt.js` | Treated `/srv/app2` as being inside `/srv/app` when rewriting paths |
| `lib/rs3.js` | Without the AWS SDK it failed on an undefined name; now it throws `AWS_SDK_NOT_INSTALLED` |
| `rad.js`, `lib/time.js` | Used an undeclared variable |
| `examples/infinite-scroll` | Undeclared variable, and options that leaked between instances |
| `examples/vue/index.html` | Misspelled variable in a log message, which threw |
| `examples/relay-sqlite-example` | Syntax error in `src/router/index.ts`; about 270 lines of dead code removed |
| `test/ptsd` | Benchmarks read the source of their own functions; they now do so in a way that does not depend on formatting |
| `npm run e2e` | Pointed to a file that does not exist. Removed in Phase 6, with its test |

Code that could only throw, fail to load or do nothing, now working. Each was run before and after:

| File | Before | Now |
|---|---|---|
| `sea.js` `user.alive()` | always rejected | resolves if a user is logged in, otherwise rejects as before |
| `sea.js` `user.trust(other)` | always threw | records the other user's public key under this path. Still unfinished: nothing reads it |
| `sea.js` `user.leave(opt, callback)` | never called back | calls back `{ok: 0}` |
| `lib/fork.js` | every message threw | instances sync, in both directions |
| `lib/radix2.js` | did not load in Node | loads; same results as a plain sorted map |
| `lib/time.js`, `lib/space.js` | did not load in Node; in `time.js`, objects were not saved, and asking for more items than exist never ended | load, save and read back |
| `lib/level.js` | crashed on reads, writes were never acknowledged, adapters loaded after it were skipped | works, tested with a stand-in store |
| `lib/list.js` | threw when adding an item | links items; no longer needs `lib/path.js` |
| `lib/mix.js` | threw in Node, and needed a function that GUN no longer has | merges with the rules of `gun.js` |
| `lib/forget.js` | crashed on every write in Node, did nothing in browsers | the souls in `opt.forget` are not stored |
| `lib/debug.js`, `test/rad/crash.js`, `test/rad/recover.js`, `test/ptsd/spam.js`, `test/ptsd/memdisk.js` | used helpers that Node does not have | use plain JavaScript |
| React, Angular, JSON and Vue examples, `test/panic/{set,users}.js`, `test/sea/sea.html` | called `.val()`, `.path()` or `.not()` | use `.once()` and `.get()` |
| `examples/relay-sqlite-example`, `useNetworkStatus.ts` | used `gun` before creating it, and `getTalkFlowCore`, which does not exist | creates `gun` first and saves its own default peers |

### Restored

`lib/ras.js` and `lib/mobile.js`, removed in batch 1. The React Native guide tells people to import
both. `lib/ras.js` was tested against a stand-in for AsyncStorage: it stores data and reads it back.

### `gun.min.js` is out of date (rebuilt in Phase 7)

The committed file was built in 2022 and was not rebuilt here. Rebuilding would hand its users four
years of engine changes at once, which is a decision for a release. `npm run unbuild` rebuilds it.

The faults that this phase only listed were handled in Phase 6.

| Batch | Command | Result |
|---|---|---|
| Phase 5 | `npx mocha --exit` / sea / migrate | 183-11-0 / 42-1-0 / 31-0-0 (baseline) |

## Phase 6 — second review, broken functions repaired (2026-12-25)

A second full read of the code and the documentation. This time functions that did not work were
repaired or removed instead of listed. Most fixes were checked with a small script that fails on the
old code and passes on the new code.

### Security

| File | Was | Now |
|---|---|---|
| `lib/verify.js` | Loaded after `require('gun')`, it let every client connect; a second `gun.opt()` threw | Wrong or missing tokens are refused |
| `sea.js` old signatures | Every object was hashed as the text `[object Object]`, so one old signature made any object valid | Objects are refused, except the old `{ek, s}` account record |
| `sea.js` `SEA.encrypt` | A pair without `epriv` gave a key that anyone can guess | Gives an error |
| `sea.js` `SEA.certify` | An expiry that could not be read gave a certificate without an end | Gives an error, and the callback always runs |
| `lib/normalize.js` | Some HTML could run scripts; options leaked into later calls | Parsed in an inert document |
| `lib/ignore.js` | An ignore file that could not be read ignored nothing | It then ignores everything |
| `lib/fence.js` | IP address patterns also blocked host names such as `fda.gov` | Separate rules for addresses and names |
| `lib/exit.js` | `gun stop <number>` could stop any process | Only stops relays |

### Core and storage

- `gun.js`: `set(chain, callback, options)` runs the callback and passes the options (such as a
  certificate) on; a chain that holds a plain value is refused instead of stored as a link to `true`.
  `map(filter)` keeps one chain per filter, before, a second filter was ignored. The connected time of
  peers was always 0. `const Gun = require('gun')` works in the Node prompt. Random text can contain `Y`.
- Book (in `gun.js`) and `rad.js`: words were lost near page borders, after a page split, when two
  writes to one file overlapped, and when they contained `|`, `:` or a backtick. This was the random
  failure in `test/rad/mocha.html`; it now passes with 24 of 24 random seeds.
- `lib/rindexed.js` tries again after a failed open, and reports a write when its transaction completes.
- `lib/radmigtmp.js` keeps the soul of a link.
- `lib/file.js`, `lib/memdisk.js` and `lib/aws.js` work with the current message format.
- `sea.js`: `user.delete()` deletes the account, and `user.grant()` recipients can read what
  `user.secret()` saved.
- Repaired in `lib/`: `les`, `cya`, `shim`, `ws`, `hub`, `email`, `upload`, `dom`, `debug`, `monotype`,
  `promise`, `meta`, `level`, `rs3`, `ras`, `yson`, `utils`, `axe`; and endless recursion in `axe.js`.

- `SEA.keyid` works in browsers. A relay no longer keeps connecting to itself (`lib/axe.js`).
- `gun.js` localStorage: an error thrown by an ack callback is no longer treated as a storage error.

- `lib/store.js`: a relay did not answer `{'=': key}` or `{'*': prefix}` when the node was in its memory.
  `test/bug/store-lex.js` fails on the old code. (A prefix query without `%` returns only the first chunk
  by design, to prevent flooding: the answer has `'%': 1`, and the RAD wiki page explains how to go on.)

- `gun.js`: thousands of overlapping puts below one node (such as signed chat messages) made the next read
  fail with "Maximum call stack size exceeded", so `chat-user` failed in most runs. Each put now removes
  its own marks when it ends, instead of leaving them to that read. Test: `test/bug/put-overlap.js`.
- `once(callback, {wait: 0})` no longer waits 99 ms. Test: `test/bug/once-wait.js`.
- `axe/4get_subs` failed now and then, and a read across two relays could take up to 87 seconds. Causes:
  - `lib/axe.js`: relays that dialed each other each chose which connection to close by the order in which
    they heard of them, so they could close both, again and again. Now both keep the one that was dialed by
    the smaller pid, move the subscriptions to it, and only dial again when it closes.
  - `gun.js`: a relay did not pass on an answer whose data it already had. When two peers asked for the same
    data, the second one got nothing (since f8a6fb3). It now sends its own, checked copy.

  Tests: `test/bug/relay-answers.js`; `axe/2no_dup` and the Ed check in `axe/4get_subs` are enabled again.
- The PANIC pages reported to the test server before `gun.js` and jQuery were loaded, so any test could start
  too early (seen in `load`: "$ is not defined"). They now do that last.
- `bug/1243` went on to force-push to the remote `heroku` when it could not create its app. It now stops, and
  uses a remote of its own.
- `axe/data_balance_webrtc`: two checks failed when browsers happened to get a WebRTC connection.
- `lib/file.js` and `lib/memdisk.js` failed with EISDIR after a plain `require('gun')`, because RAD made a
  folder with the name of their file. They now switch RAD off for that instance, unless `opt.store` is
  set. Test: `test/bug/file-storage.js`.

### Tests

- `npx mocha --exit`: 228 passing, 2 skipped (was 183 and 11). SEA: 43 (was 42). Migration: 31.
  In Chromium `test/mocha.html`: 227 (was 182), `test/rad/mocha.html`: 34.
- Tests for removed APIs are deleted; tests that sat in code that never ran are ported and enabled.
- The PANIC tests were run with a stand-in for the `panic-*` packages, with real relays and Chromium.
  Failures in them used to go unnoticed.
- `test/https` has a new certificate for localhost, valid until 2126. The old one expired in 2019, and its
  unused key and request files are removed.
- Still skipped, because the feature is missing or changing it is a design decision for GUN itself:

  | Test | Reason |
  |---|---|
  | `axe/5mob` | moving a browser to another relay is unfinished, see the TODO in `lib/axe.js` |
  | `axe/data_balance` | GUN has no queue for writes that are made while the relay is down |
  | `axe/data_balance_webrtc` (4) | WebRTC peers are not all connected to each other and get no subscriptions |
  | `common.js` "do not refire" | `on()` runs once per batch of changes; joining them would delay every listener |
  | `bug/121.js` | writing through `map()` was never built (upstream issue 121) |
  | `rad/rad.js` descending order, `rad/book.js` (2) | not built: reverse order through `map()`, and objects and NaN checks in the experimental `rad.js` |

- `level` and `curl-server` pass, but need extra packages: `npm install leveldown levelup encoding-down` and
  `npm install express body-parser`. `level` had lost the `require` of `lib/level.js` for its second server.
- `radisk_split_failure` has no mocha tests: it runs with `node` and passes.
- Not run: `livestream` (needs a camera and a script from a CDN) and `bug/1243` (creates a real Heroku app and
  pushes to it; its steps were checked with stand-ins for `heroku`, `git` and HTTPS).

### Examples

All 33 HTML examples load without page errors in headless Chromium, and their main actions were tried.

- `as.js`: `sort` ran out of stack on text; `JOY.auth(..., true)` never called back; templates are found
  inside scripts no longer.
- `examples/contact`: sign-up works, and the private messages page is finished, with encryption.
- `examples/basic`: `private`, `tables`, `poll`, `schedule`, `screen` and `stream` work again.
- `examples/infinite-scroll` stalled when scrolling fast, and could skip posts. `ScrollWindow` now
  remembers the items it has received; the PANIC test shows all 1,500 posts.
- `examples/party`, `docs`, `game/*`, `vue/*`, `axe` and `wave` pages are repaired. `docs` inserted remote
  HTML without cleaning it.
- `examples/relay-sqlite-example` builds, saves notes, and lists only the packages it uses.
- `kit/web.js`: fake parameters became local variables, and it no longer loads `belt.js`, which is not in
  this repository.
- `axe.js` no longer falls back to a Heroku peer that has gone.

### Removed

- `lib/wsp.js`, `lib/http.js`, `lib/jsonp.js`: written for a transport that GUN no longer has.
- `lib/erase.js`: did nothing, and would be unsafe if it worked. It would delete the time of a deletion,
  after which an older peer could bring the deleted value back.
- `package.json`: the `e2e` script, and the `ios` and `android` entries, whose files do not exist.

### Known limits (closed in Phase 7)

- A `map()` listener can run more than once for the same item, more often since f8a6fb3. The data is right.
- The old `{ek, s}` account record can still be verified with an old, weak signature.
- Relays do not agree on who is a relay: a peer that sends `dam: 'resub'` is asked once per connection for
  everything that the other peers are subscribed to. Requests already went to every peer before.
- After `off()`, a chain in a variable works again when it is used. Data that was written through it between `off()` and
  the next `on()` is stored, but that `on()` does not get it.
- `user.leave()` before a write is acknowledged: that write fails with "Unverified data." (issue 725).

Phase 7 closed these.

### Relays: what strangers can do, and restarts

- **Passwords.** A client that tried 10 wrong admin passwords is refused for 15 minutes (`lib/attempts.js`),
  for files (answer 429) and for the `update` command. `env.pass()` has a third parameter for the request.
- **Certificates.** The `https` command of `lib/service.js` needs a setup code that the relay prints in its own
  log. `examples/stats.html` has a field for it. Before, any peer could start this on a relay without one.
- **Mail (changed default).** The `tag` command of `lib/axe.js` is off until the operator lists who may get mail
  in the environment variable `EMAIL_TAG`, such as `me@example.com, @example.org`. `*` allows everyone, as
  before. The limit of one per 2 minutes now counts per address of the client instead of per connection.
- **Restarts.** When relays connect, both now ask again for what their peers are subscribed to, and pass on what was
  missed (`resub` in `lib/axe.js`). Before, updates stopped until someone asked for the data again.
  Relays with a web server connect to their peers when they start, not at the first message.
- `gun.js`: a retry that was still planned opened a second socket to a peer that was connected by then.
- `axe.js`: fallback relays with a long top-level domain, such as `.network`, were ignored. The test
  `axe-offline-retry` had been failing since the dead Heroku fallback was removed.

Tests: `test/bug/relay-security.js`, `test/bug/relay-restart.js`.

| Batch | Command | Result |
|---|---|---|
| Phase 6 | `npx mocha --exit` / sea / migrate | 228-2-0 / 43-0-0 / 31-0-0 |

### Problems from the GitHub issues

All 319 issues and pull requests that were looked at were compared with this code: 127 were already fixed, 55 were
still there and could be fixed, 25 were about the documentation, 50 are new features or decisions for the maintainer,
50 are not about this code, and 12 could not be decided (they need Safari, a ServiceWorker or very large stores).

**Security**
- 1442: any peer could add fields, spaces or signature padding to someone's signed value. It still verified and could
  replace the original. `sea.js` now stores and passes on only the fields that were checked. Honest values keep the
  same text. Test: `test/bug/signed-junk.js`.
- 1148: `SEA.random` is used for salts. 992: SEA does not redirect `http://[::1]`.

**Reading and writing**
- 754, 993, 1051, 1063, 1259, 1267: a LEX works below the root, in `get()` and `map()`.
- 1186, 1204: a LEX, also in a certificate, checks prefix and range together. Before, the prefix alone decided.
- 1406: `map()` missed items when several were written in one turn. The reads that a finished write lets
  go now run from one queue, because hundreds of nested writes in one turn would overflow the stack.
- 517, 1319: `once()` answers when a link leads to nothing. 988: so do keys below a plain value.
- 541, 1314: `off()` stops `map()` listeners, and the chain can be used again. `once(cb).off()` still calls back.
- 421, 683, 987, 1294: empty objects are left out of a write without an error.
- 780, 1320: errors name the right key. 1359: linking something that is not a node gives a clear error.
- 941: a write on a new path works without storage or peers. 1068: old fields are removed from the graph.
- 1048, 1338: `put()` and `set()` do not change the options they are given. 852: ids sort by time.
- 1289: works with monitoring tools that replace `setTimeout`.

**Peers**
- 983, 1089: a Node client with AXE sends its writes to its relay. 359, 381, 499: peers added with `opt()` are used at once.

**Accounts**
- 755: the name of a deleted account can be used again. 1119: the alias is there after `recall()`.
- 909: `SEA.throw` with a wrong password. Writes between `user.create()` and `user.auth()` go to the account.
- 1253: Node signed objects with sorted keys and browsers did not, so they could not verify each other's signature.
  `lib/yson.js` now sorts only when a `replacer` is given, as `gun.js` does for hashes.
- 1352: `sea.js` uses the `TextEncoder` of the platform first, for server bundles. Bundling `gun` itself into them can
  still fail.

**Plugins, types and packages**
- `lib/open.js`: 516, 1090 (`map().open()` mixed items up), 515 (an old `null` stayed in the item).
- `lib/load.js`: 896 (no answer when there is nothing). `lib/unset.js`: 404 (item not loaded yet).
- `lib/ison.js`: 1209 (no `Buffer` in browsers).
- Types: 1221 (`ack.err`), 1298 (the user in `on('auth')`), and the options `lack` and `store`.
- 1285: `minimist` and `ansi-regex` in `package-lock.json` (only used by mocha).

Tests: `test/bug/issues.js`.

## Phase 7 — Azure storage, the known limits, and the skipped tests (2026-12-26)

The limits that Phase 6 left on purpose are closed, the features behind the skipped tests are built, and
the Azure Blob Storage adapter of pull request 1366 is written again on the current storage code.

### Azure Blob Storage

`lib/azure.js` is new on this branch. Against the version of the pull request:

- It uses `lib/rfsmix.js` as `lib/rs3.js` does: writes to one file are joined, a read is answered from a
  write that is under way, file names are checked, and errors of `list` are reported.
- A disk cache is used unless `rfs: false`. The pull request asked for it with `rfs: true`, but threw the
  result away.
- `@azure/storage-blob` is not a dependency of gun: install it next to gun, as `aws-sdk` for S3.
- Options are `opt.azure` (the old name `opt.azureBlob` still works); `azure: false` turns it off.
- `examples/azure.js` is a relay with it, the option is in the types, and the wiki has a page.

Checked with the real package (12.x) against the Azurite emulator, and in `test/bug/azure-storage.js`
with a container in memory. Not checked against an Azure account.

### Listeners (`gun.js`)

- **`on()` and `map().on()` run once for each change.** They ran for every message about their data: a
  read that is answered from memory arrives in parts, each peer answers again, and a late "not found"
  from a relay called them with data that was written meanwhile. A `map()` listener ran up to 6 times
  for an item, and `on()` on a node with 100 fields 107 times. Every node now counts its changes, and a
  listener is called only when that count differs from the last call. Writing the same value again is a
  change, as before. This was the known limit about `map()`, and the skipped test "do not refire".
- A put below a node writes the link to that node again. The listeners of the node above are no longer
  called for that: the link is the same. At first it still counted as a change, so that a late answer to a
  read called them again: "do not refire" failed in about 1 of 5 runs under load.
- **`off()`**: a chain that the program still holds works again when it is used, also when `off()` was
  called on a node above it, and `get()` returns that same chain (through a `WeakRef`, so that `off()`
  still frees memory). Before, a write through such a chain could wait forever, and a new `on()` got
  nothing.
- **`put()` below `map()`** (issue 121) writes to every item that the list has at that moment, also with
  a filter and with more `get()` steps. Before, it wrote the value to a new node with a random name.

Tests: `test/bug/listeners.js` (11 of 12 fail on the code before), `test/bug/121.js`, `test/common.js`.

### Storage: reverse order, and Book

- `lib/radisk.js`: a read in reverse order (`{'-': 1}`) returned the keys of one file only, a range that
  spans several files stopped after the first, and the byte limit was counted wrongly for files in
  memory. A LEX with only options matched no key in `get()` and `map()`.
- Book (`gun.js`) and `rad.js`: objects and lists can be stored and read back, BigInt is no longer
  written as `undefined`, and NaN, symbols and objects that contain themselves give an error.
- The test for descending order compared names with capitals to keys in lower case, so it could not
  pass; it is corrected.

### SEA

- **Old account records.** With `SEA.opt.legacy`, anyone could put the old `[object Object]` signature of
  an account below a record of their own and replace `auth`. Such signatures are now refused everywhere.
  An old record is taken only when none is known, a login checks that the decrypted key belongs to the
  account, and the record is saved with a real signature at login. Old accounts could not log in at all
  with the server build; they can now.
- **`user.leave()` right after a write** (issue 725): the write is signed with the keys of the user who
  made it, also when someone else logs in meanwhile.
- **Bundling** (issue 1352): `sea.js` uses `require` calls that bundlers can follow, and `package.json`
  tells them what to leave out for browsers. Checked with esbuild, webpack 5 and Rollup, for Node and
  for browsers, from an `npm pack` of this branch.

Tests: `test/bug/sea-account.js`.

### Relays (AXE)

- **Who is a relay.** A relay sends a one-time key over each connection that it dials, and the other side
  returns it over the connection that it dialed itself. Only a peer that has shown this way that it is a relay,
  or one that we dialed, gets an answer to `resub`. This was the known limit about relays.
- **Dialing back.** When only one of two relays dials, the other one dials back to check. The peer names the
  port, so on private addresses this is limited: behind a proxy, a client could otherwise make the relay call
  services of its own machine. See "Finished afterwards".
- **Full relays (`opt.mob`).** A relay with too many peers sends the ones that came last to the other relays it is
  connected to. The browser leaves the old relay, and returns when the new one does not answer.
- **Writes while the relay is down.** A browser keeps trying its only relay, and sends what was written meanwhile
  when it is back. The queue holds `opt.queue` messages (9999), and drops the oldest.
- **WebRTC.** The signalling in `lib/webrtc.js` is rewritten, so that browsers that join at the same time all
  connect. A browser sends a write to another browser only when that one asked for the data; relays get everything.
- Relays lost acks when several writes were joined, and the list of peers that a message was sent to was cut at 99
  characters, so some got it twice.

The skipped checks of `axe/5mob`, `axe/data_balance` and `axe/data_balance_webrtc` are enabled. These tests were run with
the real `panic-*` packages; `test/panic/util/README.md` explains how.

Tests: `test/bug/relay-mob.js`, `test/bug/relay-restart.js`, `test/bug/axe-webrtc-routing.js`.

### Finished afterwards

- **Writes that are overtaken.** The answer to a read, or a repair, can reach a peer before the write that it comes
  from. The write then had nothing new, so it was not passed on or acknowledged: in `test/panic/3puts.js`, about 300 of
  1,000. A peer now remembers for a while which fields came that way, and lets the first write of each through. The test
  passes in every run (60 of 60, and 20 of 20 on the final code). Test: `test/bug/relay-answers.js`.
- **"No ACK yet" for writes that were fine.** Upstream has both of these as well. A write of a peer whose clock is a little
  ahead is postponed by the receiver; it was saved, but never acknowledged. And a write that arrived after a newer one of
  the same field was dropped without an answer; a peer with a disk now acknowledges it. `test/panic/map-late-subscribe.js`
  failed in 3 of 20 runs (upstream too), and now in 0 of 80. Test: `test/bug/relay-answers.js`.
- **Old account records on disk.** With `SEA.opt.legacy`, storage is asked as well before a record is accepted; when it
  does not answer, the record is refused. Test: `test/bug/sea-account.js`.
- **Nodes in several parts.** `on()` waits up to 50 ms for the other parts of an answer. A node of 60 fields gives one
  call instead of one per part; one of 5,000 gives about four. Test: `test/bug/listeners.js`.
- **Relays on a private network** find each other without a setting, whatever their ports. Before a relay dials back to
  a private address, it only asks there for the id of the relay (`probe()` in `lib/axe.js`). It connects when that is the
  one that asked, so a client cannot join it to another relay. It asks only at `/gun` or its own path, and 9 times a minute
  for each address. It asks only when no proxy is in between: the relay that dials names the port that its connection comes
  from, and a client behind a proxy does not know the port of the proxy. (With 9 guesses a minute, one right guess takes
  about two days, and gives one such question.) Relays behind a proxy, and other paths, need `dialback: true` or
  `DIALBACK=1`. Test: `test/bug/relay-restart.js`.
- **Large nodes that were not complete.** Peers drop an answer that they had before, and told that by its 32-bit hash. Of
  the 11,000 parts of a node with 100,000 fields, two have the same hash in about 1 of 70 reads, and one was dropped:
  `test/panic/chat.js` then waited for ever. Which fields are in it counts now as well. Upstream has this too. With a hash of
  16 bits the test failed in 5 of 5 runs before, and in 0 of 5 now; with the normal one, in 0 of 164. Older
  peers still know an answer by its hash alone, so a peer with the fix gives a part another hash when it sent the same one
  for other data already. An upstream client that read 3,000 fields from a relay with a hash of 10 bits got 2,514 to 2,640
  of them before, and all of them in 12 of 12 runs now. Data can still be lost only between two older peers. Test:
  `test/bug/relay-answers.js`.
- **A hash of 0** counted as no hash: the answer was hashed again until the stack overflowed, and never sent. Upstream has
  this too. It happens to 1 answer in 4 billion. Test: `test/bug/relay-answers.js`.
- **`test/panic/chat-user.js`** counted "No ACK yet" as a failure, but its browser has no network and no storage while it
  writes, so there can be no acknowledgement. It failed when that took more than 9 seconds. A fault of the test.
- **`gun.min.js`** is built from this code with `npm run minify` (59 kB). With it in place of `gun.js`, `npx mocha --exit`
  (238), sea (43) and both Chromium pages (237 and 42) pass.
- **`import 'gun/sea'`** works in strict ES modules through an `exports` map. `gun/lib/x`, `gun/lib/x.js` and the
  other script paths resolve as before. Not reachable any more by package name: files without an extension, and JSON
  files without `.json` (except `gun/package`).
- **ES module bundles for Node.** esbuild leaves `require` and `__dirname` out of these, so gun stopped at its first
  `require('fs')`. `import` from `gun` and `gun/sea` now goes through `index.mjs` and `sea.mjs`, which add both when they are
  missing (`lib/esm.mjs`). They return the same objects as `require`. A `require('gun')` in such a bundle still fails.
- **The npm package** no longer contains local test data and tool settings that lie in the folder (`.npmignore`).
- **webpack.** `test/common.js` (154) and `test/sea/sea.js` (43) pass on a bundle minified by webpack 5.114.
- Not a problem after all: older relays and `resub`. No released version sends it; it was added on this branch.

### Compared with upstream (amark/gun, e66754c)

- **Together.** Old and new writers, relays and readers were combined, with the relay restarted as the other version on
  the same disk: all 16 combinations give the same data, accounts, encryption and certificates. In the browser, what one
  version saved in localStorage or IndexedDB the other can read (8 combinations).
- **API.** The functions of `Gun`, the chain, `SEA` and `user()` are the same, without `SEA.opt.stringy`, which was
  empty. The fork adds `Gun.on.gone` and `Gun.on.reattach`. In 29 scenarios with values, links, `map`, `set`, `off`,
  LEX, plugins and users, the results are the same, but `on()` is not called again with the same data.
- **Upstream's own tests** give the same results on this code, except:
  `legacy` (expects the forgeable `[object Object]` signature to verify) and two of `axe-offline-retry` (expect the dead
  `gunjs.herokuapp.com` fallback). Both are deliberate. `121` fails upstream and passes here.
- **Restored**, because they work upstream: `lib/rmem.js`, `lib/nomem.js`, `lib/rls.js`, `lib/afore.js`, and the unused
  setting `SEA.opt.recall`. `lib/monotype.js` can be required in Node again. The other removed modules do not load
  upstream, do nothing there, or need functions or a transport that it no longer has.

### Issues that are left on GitHub

The new features and decisions for the maintainer of `amark/gun` are not faults of this code, and are dropped here. Of the
12 that could not be decided, 681 (`once()` in a ServiceWorker) works: 300 of 300 reads in Chromium. The others need
Safari or very large stores, and are dropped as well.

### Left open

- Not run: `test/panic/scale.js` and `speak.js` (the `panic-client` package did not connect over HTTPS here, so they stop
  before GUN starts), `livestream` (camera), `level` and `curl-server` (extra packages), `radisk_split_failure`, and
  `bug/1243` (Heroku).

| Batch | Command | Result |
|---|---|---|
| Phase 7, final code | `npx mocha --exit` / sea / migrate | 238-0-0 / 43-0-0 / 31-0-0 |
| Phase 7 | `test/rad/rad.js` / `test/rad/book.js` | 40-0-0 / 42-0-0 |
| Phase 7 | Chromium: `test/mocha.html` / `test/rad/mocha.html` | 237-0-0 / 42-0-0 |
| Phase 7 | the eight tests in `test/panic/axe` | all pass, 92 checks |
| Phase 7 | 26 other PANIC tests | all pass |

## Phase 8 — level with upstream, and every file checked (2026-12-26)

### Upstream

- `master` of the fork is level with amark/gun `e66754c` (22 December 2026). It was 23 commits behind. It keeps the first draft
  of the Azure adapter. That `master` is merged into this branch, where `lib/azure.js` replaces the draft and accepts its options.
- The files that the 23 commits touch are all here, changed or as they are, apart from `lib/bye.js` and `lib/crashed.js`,
  which upstream removed as well, and `lib/uws.js`, `lib/wsp.js` and `lib/wsproto.js` (Phase 1). Upstream's tests give
  the same results on this code as on its own, except for the two deliberate differences in Phase 7: `legacy` and
  `axe-offline-retry`. `686` and the 20 tests of `book.js` that fail do so on both.

### Found and fixed

- **`app.use(Gun.serve)`** did nothing: Express takes a function with four parameters for an error handler. So
  `examples/express.js`, the Angular example and the React tutorial of the wiki did not serve `gun.js`. Upstream has this too.
  Test: `test/bug/serve.js`.
- **Types in ES modules.** With `moduleResolution: node16`, `import GUN from 'gun'` had the type of the whole module.
  `index.d.mts` and `sea.d.mts` describe the ES module entry points.
- **`engines`** said Node.js 7.6. `ws` 8 needs 10. All suites pass on 14 and 22, and the main, SEA and
  migration suites on 10; reading, writing, syncing and SEA were tried
  on all even versions from 10 to 24.
- **CI** ran the main suite on Node.js 14 only. It runs all suites on 14 and 22.
- **`README.md`** says that this is a fork and how to install it, links to its wiki, lists all tests, and no longer describes
  the `screen` session that `install.sh` does not use. Nine images that gun.eco does not serve now come from the
  repository of that site; one that is nowhere any more is a text link.
- **`test/trace.html`** loaded Underscore from an address that is gone. `npm run debug` pointed to a page that is gone.
- **Wiki.** The header of every page sent readers to the docs of the original. Links lead to the pages of this wiki.

### How the files were checked

| Files | Number | Check |
|---|---|---|
| root, CI, `kit`, `hooks` | 41 | read; scripts parsed; package built, installed and bundled |
| `lib` | 104 | parsed; each script loaded on its own in Node, except those that change the system, and those for browsers in pages |
| `src`, `sea` | 47 | generated again from `gun.js` and `sea.js`: no difference |
| `types` | 70 | `tsc` and `tsd`; resolution as `node10`, `node16` and `bundler` |
| `examples` | 199 | 33 pages opened in Chromium; webpack, Vue and React examples built; Express and Angular servers run; React Native and Angular sources parsed only |
| `test/bug`, `test/panic`, other tests | 122 | all suites, 34 PANIC tests, all test pages in Chromium, other scripts run for up to 15 seconds |
| `test/rad/old` | 202 | stored data of old versions, read by `test/rad/migrate.js` |

Vendored files (jQuery, Smoothie, mocha, `text-encoding`, the native projects of the React Native example) were left as they are.

| Batch | Command | Result |
|---|---|---|
| Phase 8 | all steps of `ci.yml` on Node.js 14 and 22: main / sea / migrate / rad / book | 238-0-0 / 43-0-0 / 31-0-0 / 40-0-0 / 42-0-0 |
| Phase 8 | `test/bug/*.js`, without `1243.js` | all pass |
| Phase 8 | 33 PANIC tests, before the last changes (`Gun.serve`, types, CI) | all pass |
| Phase 8 | `test/panic/infinite-scroll`, after them | passes |
