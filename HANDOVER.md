# Handover

What was done to this fork, how it stands, and how to go on. Last updated: 27 December 2026.

## State

- **Phase 9 is finished**, apart from the review of SEA: every file was reviewed, all 273 open issues of amark/gun were checked, and the branches were cleaned up.
- **SEA:** the fixes of issues are merged. The rest of the review is not finished.
- All test suites pass, see "Tests" below.

| What | Result |
|---|---|
| Code | seven reviews: core, network and server, storage, plugins, examples, tests: merged. SEA: partly, see above |
| Issues | [docs/issues.md](./docs/issues.md) has a result for each. 23 bugs were fixed |
| Branches | 16 removed from the fork, see [docs/branches.md](./docs/branches.md) |
| Documentation | new README, `docs/`, `lib/README.md`, `examples/README.md`, `test/README.md`; the wiki is sorted by subject |
| Changes for users | [CHANGELOG.md](./CHANGELOG.md) |

## Tests

Run on 27 December 2026 on commit `f68ffd4`, the last one that changes code. (`631a187` to `6f66c87` are broken: a change of
`put()` that was taken back.) How to run them: [docs/development.md](./docs/development.md).

| Suite | Result |
|---|---|
| `test/common.js`, the engine | 237 pass |
| `test/sea/sea.js` | 43 pass |
| `test/rad/`: `rad.js`, `book.js`, `migrate.js` | 42, 42 and 31 pass |
| 32 regression files in `test/bug/` | all pass (`1243.js` was not run) |
| `test/mocha.html` and `test/rad/mocha.html` in Chromium and Firefox | 237 and 42 pass in each |
| 26 tests with several relays and browsers in `test/panic/` | all pass |

- Not run on the final code: seven of the multi-process tests, among them `livestream`, `scale`, and two that need a real network
  (`axe/data_balance`, `axe/data_balance_webrtc`). `livestream` was not run at all.
- `put map simple after` in `test/common.js` failed twice in about 45 runs. The likely cause is fixed: a clock that is corrected backwards
  made the second write look older. That this was the cause is not proven.

## For you to decide

- **Reporting vulnerabilities (issue 1162).** `SECURITY.md` asks for reports but names no address. The simplest way is to turn on "Private
  vulnerability reporting" in the settings of the fork (Security); it is off. The file can then point to it.
- **GitHub Actions** has never run on the fork. Turn it on once in the "Actions" tab.
- **`sea-webauthn`** of amark/gun has new features that are merged nowhere: see [docs/branches.md](./docs/branches.md).

## Good to know

- **`examples/react-native` is now JavaScript only.** Its Android and iOS projects of 2018 (React Native 0.57) were deleted: their random numbers
  came too late, so SEA worked with zeros. The new example was bundled and tested in Node, but **not on a phone**. The old one is in
  the history: `git show 7032a6c:examples/react-native/`.
- The Angular and React examples were written again for Angular 22 and React 19. `examples/README.md` lists all examples.
- `examples/jquery.js` is version 1.12.4, with known old security problems. Many pages use it.
- **`off()` can take a moment.** It stops `on()` at once, but keeps its place until a write or `once()` that is under way has its data.
- **Tabs and localStorage:** tabs merge each other's data when they save. Two that write at the same moment can still collide, and a tab
  does not hear of changes in another one unless they are peers.
- **Relays:** two connections between the same relays can stay open when one of them runs an older version. There is no limit on the
  number of subscriptions of a client. Any client can make a relay try an address once; `fence: 'public'` blocks private ones.
- **Crash reports:** the address is now in `.email`. A relay that has a file `email` should rename it, because that one is public.
- **Known limit** from the issues: 592 (100,000 reads and writes at once need about 3 GB; it was improved, and the rest is what GUN keeps
  per item) in [docs/issues.md](./docs/issues.md).

## Phases

| Phase | Date (2026) | Work |
|---|---|---|
| 1, 2 | 24 Dec | Removed dead and broken files in `lib/` and `test/` |
| 3, 4 | 24 Dec | First pass over comments, examples and documentation |
| 5 | 25 Dec | Readable names, comments and current syntax in every file |
| 6 | 25 Dec | Repaired functions that did not work, closed security gaps, went through 319 issues and pull requests |
| 7 | 26 Dec | Azure storage; the known limits and skipped tests; finished the relay features (AXE) |
| 8 | 26 Dec | Level with amark/gun `e66754c`; checked every file; types, CI |
| 9 | 27 Dec | Second review of every file, all open issues, branches, documentation and wiki |
| 10 | 31 Dec | Re-reviewed amark/gun master + every branch vs this branch; added React Native entry; recorded what not to pull in |

Details are in [docs/history/cleanup-log-2026-12.md](./docs/history/cleanup-log-2026-12.md).

## Upstream re-review — 31 Dec 2026 (amark/gun master `db3f0a39`)

Compared current upstream (master + all branches) against this branch. Sync point remains `e66754c`.

**Applied:**
- `browser.native.js` — React Native / Expo entry point (exports Gun + SEA). This branch's `browser.js`
  had been reduced to `require('./gun.js')`, removing all RN handling; this restores a RN path.

**Deliberately NOT pulled in (would regress this branch's modernisation, or unsafe):**
- `lib/cya.js` removal (upstream `5015f329`) — upstream can drop it because it keeps `lib/bye.js`
  (`onDisconnect = bye`). This branch has no `bye.js`; `cya` is the canonical implementation
  `onDisconnect` depends on. Removing it here breaks `onDisconnect`.
- `lib/yson.js` sync (upstream `c26b8a51`, `29c85fa1`) — upstream removed validation ("not a validator",
  for speed). This branch's `yson.js` is a stricter 514-line rewrite; taking upstream's would drop validation.
- `lib/rs3.js` sync + `test/rad/cloud.js` — the test is hard-coupled to upstream adapter internals
  (manual paged-iterator `.next()`, list-coalescing, `RS3.wrapV3`); it fails against this branch's
  adapters, which are correct but different. Azure is already covered by `test/bug/azure-storage.js`.
- radisk file hashing (branch `radisk-file-hash`, 2020, unmerged) — registers `process.exit()` on
  SIGINT/SIGTERM/uncaughtException and changes the on-disk storage format (needs migration). Unsafe.
- Deterministic-salt change (branch `1052_fix_random_salt`) — weakens PBKDF2; this branch intentionally
  uses a random salt and documents why. Rejected.
- Experimental/infra-only branches: `manhattan`, `deploys`, `debug`, `rs3-bug-fix`, `wire-ws-fix`,
  `sea-once-tothen-amark`, `browser-fix`, `iris-chat-example` — no clean, non-regressing fixes.

**Deferred to the SEA track (not this public branch):**
- `sea-webauthn` (#1400, Mar 2025) — WebAuthn/passkey support + seed-based pairs + ECC point validation.
  Real new functionality, but it predates the post-quantum SEA rewrite now in this branch, so it is a
  from-scratch re-implementation against a different SEA, not a mergeable delta. Belongs with the SEA work.
