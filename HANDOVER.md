# Handover

What was done to this fork, how it stands, and how to go on. Last updated: 2 January 2027.

## State

- **Phases 1 to 12 are finished.** Every file was reviewed, all 273 open issues of amark/gun were checked, the branches were
  cleaned up, and the fork has what amark/gun added up to `57212bd7` (31 December 2026), see "Upstream" below.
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

Run on 2 January 2027 on the code of phase 12. How to run them: [docs/development.md](./docs/development.md).

| Suite | Result |
|---|---|
| `test/common.js`, the engine | 237 pass |
| `test/sea/sea.js`, `test/sea/webauthn.js` | 43 and 6 pass |
| `test/rad/`: `rad.js`, `book.js`, `migrate.js` | 42, 42 and 31 pass |
| 32 regression files in `test/bug/` | all pass (`1243.js` was not run) |
| `test/mocha.html` and `test/rad/mocha.html` in Chromium | 237 and 42 pass |
| `test/panic/`: `holy-grail`, `on-recovery`, `1putackget`, `b2s2s2b` | all pass |
| `lib/rs3.js` with `@aws-sdk/client-s3` 3 and a local stand-in for S3 | put, get, list over pages, delete, missing file |

- The other multi-process tests in `test/panic/` last ran on 27 December 2026 (`f68ffd4`): 26 passed. Firefox was last used then too.
- Never run, with the reason: `livestream` (needs a camera and a script from a CDN), `scale` and `speak` (`panic-client` did not
  connect over HTTPS), `level` and `curl-server` (more packages), `axe/data_balance` and `axe/data_balance_webrtc` (a real
  network), `bug/1243` (deploys an app to Heroku).
- `put map simple after` in `test/common.js` failed twice in about 45 runs in December. The likely cause is fixed: a clock that is
  corrected backwards made the second write look older. That this was the cause is not proven.
- The packages for `test/panic/` are not kept on this machine: install them as `test/panic/util/README.md` says.

## For you to decide

- **Reporting vulnerabilities (issue 1162).** `SECURITY.md` asks for reports but names no address. The simplest way is to turn on "Private
  vulnerability reporting" in the settings of the fork (Security); it is off. The file can then point to it.
- **Passkeys in the write path.** `lib/webauthn.js` signs and verifies, but a user with only a passkey cannot yet write to their
  own graph: the check of writes in `sea.js` (`check.pub`) signs with a stored pair and refuses extra fields in signed values,
  and a passkey signature has one (`w`). This needs a decision on the stored format before code, because old peers will refuse
  such values.
- **`.github/workflows/ci.yml`** describes the test run, but GitHub Actions is off on the fork and has never run.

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
| 11 | 31 Dec | Added WebAuthn passkey module (lib/webauthn.js) with tests + example; verified interop with old builds |
| 12 | 2 Jan 2027 | Reviewed amark/gun again (master `57212bd7`, all branches); AWS SDK 3 for S3, two fixes of `gun.js`, a check in the Azure adapter |

Details are in [docs/history/cleanup-log-2026-12.md](./docs/history/cleanup-log-2026-12.md).

## Upstream — 2 Jan 2027 (amark/gun master `57212bd7`)

All 18 branches of amark/gun and the six commits on its master since `e66754c` were compared with this branch. No branch
has moved since 24 December 2026; only master has. SEA is left out of this table, it has its own review. Per commit:

| Commit | What it does | Here |
|---|---|---|
| `6f6a9cdf` Safari zombie websocket | a browser asks the peer for an answer when the page comes back, and drops a socket that gives none | **added** to `gun.js`; it also connects again without waiting for the browser to report the close |
| `6f6a9cdf`, part in `lib/axe.js` | one timer for each key, so that two keys of a node do not share one | was already so here |
| `c26b8a51`, `29c85fa1` yson | makes the parser faster by dropping checks | not taken: the parser here keeps its checks. The new test cases of upstream were run against it: all 105 give the right result |
| `5015f329` removes `lib/cya.js` | | not taken: `onDisconnect` uses it here |
| `db3f0a39` Azure adapter (pull request 1366, merged) | upstream's own version of the adapter | `lib/azure.js` here stays. **Added** from it: the check of the account name, and `AZURE_STORAGE_PREFIX` |
| `db3f0a39` `lib/rs3.js` | works with version 3 of the AWS SDK | **added**, written for the adapter here, and tried with the real package |
| `db3f0a39` `test/rad/cloud.js` | test of upstream's adapters | not taken: it tests internals that differ here. `test/bug/storage.js` and `azure-storage.js` cover the same |
| `db3f0a39` removes `aws-sdk` from `devDependencies` | | not taken: `lib/aws.js` still uses version 2 |
| `57212bd7` `gun.js` | the error for a value that is not valid no longer quotes the value | **added**: quoting it threw for some values, and the valid fields next to it were lost |
| `57212bd7` `lib/serve.js` | `Gun.serve` has three parameters, for Express | was already so here |

The decisions of 31 December below still hold.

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

**WebAuthn (#1400) — re-implemented from scratch, not merged:**
- Upstream `sea-webauthn` (#1400, Mar 2025) predates the post-quantum SEA rewrite in this branch, so
  it was unmergeable as a delta (test-merge: 22 conflicted files, every `sea/*` a whole-file rewrite,
  merge-base `ff4bf929` is pre-postquantum). Re-implemented cleanly instead — see below.

## WebAuthn passkey support + old-build interop — 31 Dec 2026

**WebAuthn (`lib/webauthn.js`, Phase 11):** opt-in module (`require('gun/lib/webauthn')` after gun + sea)
letting a user sign SEA data with a hardware/platform passkey instead of a stored keypair. WebAuthn is
ECDSA P-256 = SEA's default curve, so a passkey pubkey maps straight to a SEA pub (`x.y`).
- `SEA.webauthn.register()` / `SEA.webauthn.sign()` (browser) + a `SEA.verify` wrapper that handles
  passkey signatures `{m,s,w}`; all non-passkey sigs delegate to the original verify unchanged.
- Verify is strict: binds the signature to the message via `clientData.challenge` (anti-replay),
  requires `clientData.type === "webauthn.get"`, DER→raw converts the authenticator signature, and
  **requires canonical low-S** signatures.
- `test/sea/webauthn.js` — 6 headless cases (synthetic P-256 assertion), all green. Browser demo in
  `examples/webauthn.html` + `examples/webauthn.js`.
- Core `sea.js` is untouched; purely additive. Not yet wired into the `check.pub` put-path (a passkey
  user writing to their own graph without a local pair needs a `check.pub` hook) — that is the one
  remaining integration step, deferred because it touches core SEA.

**Interop with older GUN (verified):** modern (this branch) ↔ old published `gun@0.2020.1241`.
- Wire/graph sync is bidirectional (modern relay ↔ old client, and modern client ↔ old, both ways).
  Old clients must be given `WebSocket: require('ws')` explicitly (they ignore the Node 22 global).
- SEA signatures cross-verify both directions: old→modern and modern→old both PASS. Modern `SEA.pair()`
  still defaults to **P-256** (pub length 87, no `c` curve marker); post-quantum is opt-in. So the
  modernised build is signature-compatible with old builds, and WebAuthn's P-256 aligns with that path.
