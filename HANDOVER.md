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
3. Their reports, and the verdicts on the issues, are saved in `docs/review/` as they come in.
4. Fix the issues with the verdict BUG, and write the result of every issue to `docs/issues.md`.
5. Remove the 16 branches of [docs/branches.md](./docs/branches.md) from the fork, and all `wip/*` branches and worktrees (`git worktree list`).
6. The wiki (`gun.wiki`, remote `fork`) is sorted by subject.
7. Run `repowise update`, and finish this file.

| Step | State |
|---|---|
| `repowise update` before the work | done |
| README, `docs/`, `lib/README.md` | done; correct them for what the reviewers change |
| Wiki | done, being published |
| Review of the code (7 areas) | under way |
| Issues (5 batches) | under way |
| Branches | compared; not removed yet |
| Merge, all tests, final documentation | to do |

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
