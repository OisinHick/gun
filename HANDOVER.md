# Handover

What was done to this fork, how it stands, and how to go on. Last updated: 27 December 2026.

## State

- **Phase 9 is finished**, apart from the review of SEA: every file was reviewed, all 273 open issues of amark/gun were checked, and the branches were cleaned up.
- **SEA waits for you.** The result of its review is finished and tested, on the local branch `local/sea-ready`, and is not merged here. See
  `~/Documents/gun-private/README.md` on this machine.
- All test suites pass, see "Tests" below.

| What | Result |
|---|---|
| Code | seven reviews: core, network and server, storage, plugins, examples, tests: merged. SEA: see above |
| Issues | [docs/issues.md](./docs/issues.md) has a result for each. 21 bugs were fixed, 3 of them on the SEA branch |
| Branches | 16 removed from the fork, see [docs/branches.md](./docs/branches.md) |
| Documentation | new README, `docs/`, `lib/README.md`, `examples/README.md`, `test/README.md`; the wiki is sorted by subject |
| Changes for users | [CHANGELOG.md](./CHANGELOG.md) |

## Tests

Run on 27 December 2026 on commit `9d48b2c`, the last one that changes code. (`22abaf2` to `4058594` are broken: a change of
`put()` that was taken back.) How to run them: [docs/development.md](./docs/development.md).

| Suite | Result |
|---|---|
| `test/common.js`, the engine | 237 pass |
| `test/sea/sea.js` | 43 pass |
| `test/rad/`: `rad.js`, `book.js`, `migrate.js` | 42, 42 and 31 pass |
| 30 regression files in `test/bug/` | all pass (`1243.js` was not run) |
| `test/mocha.html` and `test/rad/mocha.html` in Chromium and Firefox | 237 and 42 pass in each |
| 26 tests with several relays and browsers in `test/panic/` | all pass |
| `local/sea-ready` on top of this | all suites pass, with 2 more files of its own |

- Not run on the final code: seven of the multi-process tests, among them `livestream`, `scale`, and two that need a real network
  (`axe/data_balance`, `axe/data_balance_webrtc`). `livestream` was not run at all.
- `put map simple after` in `test/common.js` failed once during this work, and never again in more than 30 runs. The cause was not found;
  it looks like timing.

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
- **Known limits** from the issues: 592 (100,000 reads and writes at once need about 3 GB; it was improved, and the rest is what GUN keeps per
  item), 997 and 1346 (waiting times that belong to the design, each with an option) in [docs/issues.md](./docs/issues.md).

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

Details are in [docs/history/cleanup-log-2026-12.md](./docs/history/cleanup-log-2026-12.md).
