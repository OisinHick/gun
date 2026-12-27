# Handover

What was done to this fork, how it stands, and how to go on. Last updated: 27 December 2026.

## State

- **Phase 9 is under way**: a review of every file, of all 273 open issues of amark/gun, and of all branches. Reviewers work on
  separate local branches (`wip/*`), which are merged here when they are done.
- The last complete state before it is commit `7032a6c` (phase 8), where all tests passed.

## If this work was interrupted: how to go on

1. `git fetch fork`. The reviewers' work is on `wip/core`, `wip/sea`, `wip/storage`, `wip/network`, `wip/plugins`, `wip/examples` and
   `wip/tests`, on the fork and locally. A branch that is missing or level with this one had nothing to merge yet.
   `git log --oneline cleanup/modernize-2026..wip/<area>` shows what is new.
2. Merge them one at a time (each owns other files), then run `npm run unbuild`, `npm run unbuildSea` and all tests of
   [docs/development.md](./docs/development.md).
3. The verdicts on the issues are saved in `docs/review/` as they come in. The reviewers' reports on the code are on the owner's machine.
4. Fix the issues with the verdict BUG, and write the result of every issue to `docs/issues.md`.
5. Remove all `wip/*` branches and worktrees (`git worktree list`).
6. The wiki (`gun.wiki`, remote `fork`) is sorted by subject.
7. Run `repowise update`, and finish this file.

| Step | State |
|---|---|
| `repowise update` before the work | done |
| README, `docs/`, `lib/README.md` | done; correct them for what the reviewers change |
| Wiki | published |
| Review of code (7 areas) | network and server: merged, all tests pass. Examples and storage: merged. SEA: finished, on the local branch `local/sea-ready`, waits for the owner. Core, plugins and tests: under way |
| Issues (5 batches) | all 273 have a verdict, see `docs/review/`. The bugs are being fixed on `wip/core`, `wip/sea` and `wip/plugins`. To do: `docs/issues.md`, the result per issue. Not assigned to anybody yet: 371 (a relay that restarts empty right after a write), 592 (100,000 writes in one loop need more than 2 GB), 804 (SEA turns the text '4e2' into a number; a fix changes stored data, so it is for you to decide), 1346 and 997 (stay as they are) |
| Branches | done: 16 removed from the fork, see `docs/branches.md` |
| Merge, all tests, final documentation | to do |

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

## What was done before

| Phase | Date (2026) | Work |
|---|---|---|
| 1, 2 | 24 Dec | Removed dead and broken files in `lib/` and `test/` |
| 3, 4 | 24 Dec | First pass over comments, examples and documentation |
| 5 | 25 Dec | Readable names, comments and current syntax in every file |
| 6 | 25 Dec | Repaired functions that did not work, closed security gaps, went through 319 issues and pull requests |
| 7 | 26 Dec | Azure storage; the known limits and skipped tests; finished the relay features (AXE) |
| 8 | 26 Dec | Level with amark/gun `e66754c`; checked every file; types, CI |

Details are in [docs/history/cleanup-log-2026-12.md](./docs/history/cleanup-log-2026-12.md).
