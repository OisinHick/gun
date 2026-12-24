# changes.md — cleanup/modernize-2026 branch log

Detailed record of every change made during the 2026-12 codebase cleanup pass.
Branch: `cleanup/modernize-2026` (master untouched at e66754c until reviewed & merged).
Method: Repowise index + reference-graph analysis for dead-code verification; Claude Code for
bulk edits; full test suite re-run after every batch. Nothing is pushed anywhere.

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
| `lib/mobile.js` | 27 | ESM `import` in CJS file → throws on require; only ref is a commented-out line in `browser.js`; RN example uses `text-encoding` directly, not this |
| `lib/uws.js` | 30 | `require('uws')` — package not in dependencies; only other ref is a commented-out require in `test/sea/sea_old.js`; self-labelled "Experimental" |
| `lib/match.js` | 90 | `require('../src/type')` — target does not exist; the live `Gun.text.match` is defined inside `gun.js` itself (deprecated-shim section, ~line 2218) and used by `sea/certify.js`; standalone copy redundant + broken |

**Self-declared dead / unmaintained / deprecated / experimental:**
| File | Lines | Evidence |
|---|---|---|
| `lib/ipfs.js` | 45 | Header: "IPFS PLUGIN NOT OFFICIALLY MAINTAINED! PROBABLY WON'T WORK!"; 0 refs |
| `lib/radisk2.js` | 525 | Prints "RADISK 2!!!!" on load; abandoned v2 experiment; 0 refs (live adapter is `lib/radisk.js`) |
| `lib/rls.js` | 46 | Header: "DEPRECATED: use lib/rindexed.js or lib/ropfs.js instead"; only ref is a commented-out script tag |
| `lib/ras.js` | 129 | Prints "DEPRECATED: lib/ras.js is deprecated..." on load (RN AsyncStorage adapter); 0 real refs |
| `lib/wsproto.js` | 104 | Standalone WebSocket wrapper superseded by `lib/ws.js` (138 refs); 0 real refs (only its own doc comment) |
| `lib/untitled.js` | 49 | Orphaned put-dispatch fragment; 0 refs |
| `lib/role.js` | 60 | Experimental (`Gun.debug=1`, `console.log('********')`, unresolved design notes); 0 real refs |
| `lib/afore.js` | 13 | 13-line listener-chain helper; 0 real refs |

**Trivial zero-ref internals:**
| File | Lines | Evidence |
|---|---|---|
| `lib/nomem.js` | 10 | /dev/null store stub; 0 refs |
| `lib/rmem.js` | 21 | In-memory store stub; 0 refs |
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

**Docs: README.md modernized (commits c2e187d content + a205607 line-endings).**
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

## Phase 4 — documentation cleanup

README.md was modernized under Phase 3 / Batch 3. Remaining doc surfaces (types/*.d.ts,
examples/) audited or deferred as noted inline. TBD

## Test results after each batch

| Batch | Command | Result |
|---|---|---|
| 1 | `npx mocha --exit` / sea / migrate | 183-11-0 / 42-1-0 / 31-0-0 (baseline) |
| 2 | `npx mocha --exit` / migrate / sea | 183-11-0 / 31-0 / 42-1-0 (baseline) |
| 3 | `npx mocha --exit` / migrate / sea | 183-11-0 / 31-0 / 42-1-0 (baseline) |