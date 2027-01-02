# Handover

What was done to this fork, how it stands, and how to go on. Last updated: 2 January 2027.

## State

- **Phases 1 to 15 are finished.** Every file was reviewed, all 273 open issues of amark/gun were checked, the branches were
  cleaned up, and the fork has what amark/gun added up to `c8044c44` (1 January 2027), see "Upstream" below.
- **Nothing is left outside this branch**, checked on 2 January 2027: no branch of the fork or of amark/gun has a commit
  whose change is missing here, except what the tables under "Upstream" list as not taken, each with the reason.
- **New accounts use P-384 keys, and P-256 accounts move to a new key when their owner logs in with the password**
  (from amark/gun, phase 15). Peers with an older SEA refuse data of the new keys: see the first lines of
  [CHANGELOG.md](./CHANGELOG.md), and `SEA.opt.auto = null` there to switch the move off.
- **SEA:** the whole review is merged since 2 January 2027 (phase 14), with a fix of a serious hole in the check of
  signed values: see the first line of [CHANGELOG.md](./CHANGELOG.md). The tag `sea-fix-2027-01` marks it. Tests: `test/bug/sea-firewall.js`.
- All test suites pass except one test with browsers, `test/panic/axe/data_balance_webrtc.js`, see "Tests" and "Open" below.

| What | Result |
|---|---|
| Code | seven reviews: core, network and server, storage, plugins, examples, tests, SEA: merged |
| Issues | [docs/issues.md](./docs/issues.md) has a result for each. 23 bugs were fixed |
| Branches | 16 removed from the fork, see [docs/branches.md](./docs/branches.md) |
| Documentation | new README, `docs/`, `lib/README.md`, `examples/README.md`, `test/README.md`; the wiki is sorted by subject |
| Changes for users | [CHANGELOG.md](./CHANGELOG.md) |

## Tests

Run on 2 January 2027 on the code of phase 15. How to run them: [docs/development.md](./docs/development.md).

| Suite | Result |
|---|---|
| `test/common.js`, the engine | 237 pass |
| `test/sea/sea.js`, `test/sea/webauthn.js` | 43 and 21 pass |
| `test/sea/pq.js`, `test/sea/upstream.js` (the SEA tests of amark/gun) | 68 pass and 7 skipped (they need Node.js 24); 84 pass and 2 skipped (with the reason in the file) |
| `test/rad/`: `rad.js`, `book.js`, `migrate.js` | 42, 42 and 31 pass |
| 33 regression files in `test/bug/` | all pass (`1243.js` was not run) |
| `test/mocha.html` and `test/rad/mocha.html` in Chromium | 237 and 42 pass |
| 38 tests with several relays and browsers in `test/panic/` | 37 pass, among them the two new ones from amark/gun. `axe/data_balance_webrtc` fails one step of 26, see below |

- **`test/panic/axe/data_balance_webrtc.js` fails on this machine since the afternoon of 2 January**, in the step
  "Bob receive what Alice change via WebRTC": 12 of 13 runs. It fails the same way on the commit of phase 14 (`97fb0d24`,
  5 of 5 runs), where it passed twice that morning, so phase 15 is not the cause. The other direction (Alice receives
  from Bob) passes, and two pages of this Chromium do connect over WebRTC. The machine was busy with other work
  (load about 7) and the step waits 4 seconds; that this is the cause is not proven. **Run it again on a quiet machine.**
- Not tried in phase 15: `lib/ropfs.js` and the new `kit/` in a real browser (Safari above all, which the fix of
  `lib/ropfs.js` is for), ML-KEM and ML-DSA keys (Node.js 24), and the move of an account between two machines.
- `test/panic/axe/load_balance.js` failed at first in phase 13, for two reasons. The relay asked up to 5 peers in a turn (fixed in
  `lib/axe.js`), and the test also counted requests that browsers pass to each other over WebRTC, which only connects on a
  machine with a network. It now counts those of the relay, and fails on the old `lib/axe.js`.
- Never run, with the reason: `test/panic/livestream.js` (needs a camera and a script from a CDN) and `bug/1243` (deploys an app to Heroku).
- Firefox was last used on 27 December 2026.
- `put map simple after` in `test/common.js` failed twice in about 45 runs in December. The likely cause is fixed: a clock that is
  corrected backwards made the second write look older. That this was the cause is not proven.
- The packages for `test/panic/` are not kept on this machine: install them as `test/panic/util/README.md` says.

## Open

Nothing is missing from the branch. What is left:

- **Run `test/panic/axe/data_balance_webrtc.js` again on a quiet machine** (see "Tests").
- **Try in a real browser:** `lib/ropfs.js` and the new `kit/`, Safari above all; passkeys on a real device, in Safari and in Firefox.
- **Try on Node.js 24:** the post-quantum keys (7 tests of `test/sea/pq.js` are skipped on Node.js 22).
- **Try between two machines:** the move of a P-256 account to a new key.
- **For the owner, about the hole that phase 14 closed:** the advisory on GitHub is a draft, and upstream and CERT/CC
  have not been told that the fix is public here. The private folder has the state.
- **For the owner:** look for a new release of `gun` on npm on 8 or 10 January 2027.

## Decided on 2 January 2027

The owner asked for the most secure choice in each of these:

- **Reporting vulnerabilities (issue 1162):** "Private vulnerability reporting" is on for the fork, and `SECURITY.md`
  points to it.
- **`.github/workflows/ci.yml` is removed.** It never ran (GitHub Actions is off), and on a tag it could publish to npm.
  [docs/releasing.md](./docs/releasing.md) describes a release by hand.
- **The move of P-256 accounts to a P-384 key stays on**, as upstream has it: the stronger key is the safer one.
  Update relays before apps, because peers with an older SEA refuse the new keys. `SEA.opt.auto = null` switches it off.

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
| 13 | 2 Jan 2027 | A passkey can write to its own graph (`lib/webauthn.js`, three hooks in `sea.js`); `aws-sdk` 2 no longer a dev dependency; all tests run again |
| 14 | 2 Jan 2027 | Merged the rest of the SEA review: the fix of the hole in the check of signed values, certificates, options and callbacks |
| 15 | 2 Jan 2027 | The 13 commits of amark/gun of 1 January 2027 (master `c8044c44`): kinds of keys with P-384 as the default, the move of P-256 accounts to a new key, post-quantum encryption inside `sea.js`, the new `kit/`, the fix of `lib/ropfs.js`, its SEA tests |

Details are in [docs/history/cleanup-log-2026-12.md](./docs/history/cleanup-log-2026-12.md).

## Upstream — 2 Jan 2027, second look (amark/gun master `c8044c44`)

Mark Nadal pushed 13 commits on 1 January 2027 (`db0e7919` to `c8044c44`, 89 files). No other branch of amark/gun moved.
This branch's files differ too much from upstream's for a merge (other names, other layout), so each change was written
into the code here by hand, and upstream's own tests were then run against the result.

| Part of upstream | What it does | Here |
|---|---|---|
| `sea.js`: kinds of keys (`16a572b5`) | a public key names its kind: `x.y` is P-256, `P-384.x.y`, `Ed25519.<key>`, `ML-DSA-65.<key>`; P-384 is the default; signatures name their algorithm | **added**: `settings.ecc`, `.vkey`, `.sub`, `.raw`, `.enc` in `./settings`, and `SEA.pair`, `sign`, `verify`, `secret`, `keyid` use them |
| `sea.js`: `./rot` (`16a572b5`, `a81bdf43`) | a P-256 account moves to a new key at a login with the password: `rot`, `seal`, `SEA.opt.auto`, `SEA.opt.move`; `once`, `on` and `put` follow `rot` | **added**. The module is upstream's text, so that both stay alike; `create`, `auth`, `leave` and the firewall (`./index`) have the matching changes |
| `sea.js`: `./pq` (`a81bdf43`) | `lib/pq.js` moved into `sea.js` | **added**: the version of this fork (with its own-property checks) is the module; `lib/pq.js` gives `SEA.pq` back |
| `sea.js`: souls with `~` without a key are refused | | **added**, in the firewall and in the check of hashes |
| `sea.js`: `SEA.opt.pub` reads the new kinds and refuses keys that are too long | | **added** |
| `sea.js`: `SEA.opt.canon` removes fields that are not signed | | not taken: `onlyChecked` does that here since December, and also keeps the `w` of a passkey. It now also cleans signatures that begin with the name of an algorithm |
| `sea.js`: the WebCrypto of Node.js first | | **added** |
| `gun.js`: `on()` is not called twice for one change (`c9ebe193`) | | was already so here (phase 6, in another way); upstream's tests for it pass |
| `gun.js`: sockets (`c9ebe193`) | the timer of the check is cleared when a socket closes or opens | **added**; the rest was already so here (phase 12) |
| `lib/ropfs.js` (`8a6391af`) | at most 8 file operations at a time, rename in Safari, a complete fallback in memory | **added** |
| `lib/rindexed.js`, `lib/radmigtmp.js` (`a39ce534`, `0ce853d0`) | line endings, a comment | nothing to take |
| `kit/` (`74bb1baa`, `8a6391af`) | new tools, `web.js` and `web.css` written again; "alpha prototypes" | **added** as upstream has them, formatted. `kit/web.js` keeps this fork's check that a page named in the address bar is of the same site (upstream's new router does not check). The two earlier fixes of this fork in `kit/web.css` and `kit/web.js` went with the old text |
| `package.json`, `.npmignore`, `.gitignore` (`0ce853d0`, `a39ce534`) | `bundleRad`, tests before publishing, more files left out of the package | **added**: `bundleRad` for the marker in this fork's `lib/rindexed.js`, `prepublishOnly` regenerates, the ignore lists. `npm test` stays as it is here |
| `test/sea/pq.js`, `test/sea/sea.js`, `test/sea/sea.old.js`, `test/lag.js` | | **added** as they are: `test/sea/pq.js` and `test/sea/upstream.js` |
| `test/panic/holy-basic.js`, `test/panic/security/proto-faith.js` | | **added** as they are; both pass here |
| `test/common.js`, `test/rad/*`, `test/axe/axe.js`, `test/https/*`, `test/cdn/mig.js` | upstream put all its tests into one run | not taken: they test internals that differ here. They were run once against this branch, see below |
| changes to the other tests in `test/panic/` | for upstream's way of starting them (puppeteer, `panic-manager`) | not taken: the tests here start in their own way and pass |
| removes `test/bug/322.js`, `686.js`, `783.js`, `axe-offline-retry.js` | moved into its one run | not taken: they stay here |

**Upstream's own tests against this branch** (run once, from a copy of its `test/` folder):

- `test/sea/pq.js`: 68 pass, 7 skipped (they need ML-KEM, so Node.js 24; this machine has 22).
- `test/sea/sea.js`: 84 pass, 2 fail, and both also fail on this branch as it was before: `legacy` (the signature
  of a gun 0.9 account proves nothing, so it is refused here; the login works another way) and `P11b` (a certificate
  with a block list that is neither a text nor a link is refused here).
- The whole run (`test/common.js`, which loads the rest): 398 pass, 13 fail. None of the 13 is a fix that is missing:
  the 2 above; 6 that use upstream's stand-ins for S3, Azure and IndexedDB, which do not fit the adapters here (the one
  for IndexedDB never reports that a transaction is complete, which `lib/rindexed.js` waits for here); 3 that reach into
  internals of `lib/axe.js` and `lib/service.js` (here an update without a version is refused); and 2 that expect no
  answer at all to a request for a key that a node does not have, where this branch answers that there is nothing.
  Nothing from `Object.prototype` leaks in either.

**Not in this branch on purpose:** the second SEA finding and its fix stay in the private folder until it is reported.

## Upstream — 2 Jan 2027 (amark/gun master `57212bd7`)

All 18 branches of amark/gun and the six commits on its master since `e66754c` were compared with this branch. No branch
has moved since 24 December 2026; only master has. Per commit:

| Commit | What it does | Here |
|---|---|---|
| `6f6a9cdf` Safari zombie websocket | a browser asks the peer for an answer when the page comes back, and drops a socket that gives none | **added** to `gun.js`; it also connects again without waiting for the browser to report the close |
| `6f6a9cdf`, `db3f0a39`: one line in `sea.js` | refuses signed values without their prefix in the check for old data | fixed here in its own way in phase 14 (values from the graph need the old prefix to count as old) |
| `6f6a9cdf`, part in `lib/axe.js` | one timer for each key, so that two keys of a node do not share one | was already so here |
| `c26b8a51`, `29c85fa1` yson | makes the parser faster by dropping checks | not taken: the parser here keeps its checks. The new test cases of upstream were run against it: all 105 give the right result |
| `5015f329` removes `lib/cya.js` | | not taken: `onDisconnect` uses it here |
| `db3f0a39` Azure adapter (pull request 1366, merged) | upstream's own version of the adapter | `lib/azure.js` here stays. **Added** from it: the check of the account name, and `AZURE_STORAGE_PREFIX` |
| `db3f0a39` `lib/rs3.js` | works with version 3 of the AWS SDK | **added**, written for the adapter here, and tried with the real package |
| `db3f0a39` `test/rad/cloud.js` | test of upstream's adapters | not taken: it tests internals that differ here. `test/bug/storage.js` and `azure-storage.js` cover the same |
| `db3f0a39` removes `aws-sdk` from `devDependencies` | | **done** in phase 13; `lib/aws.js` says how to install it |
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

**WebAuthn (`lib/webauthn.js`, phases 11 and 13):** opt-in module (`require('gun/lib/webauthn')` after gun + sea)
that lets a passkey (hardware or platform authenticator) be a SEA identity. WebAuthn is ECDSA P-256 = SEA's default
curve, so a passkey public key is a SEA pub (`x.y`).
- `SEA.webauthn.register()`, `.sign()`, and a wrapper of `SEA.verify` for passkey signatures `{m, s, w}`.
- **Writing as a passkey (phase 13):** `SEA.webauthn.login(gun, {pub, credentialId})` makes the passkey the user of the
  instance. Every field that is written is signed by the authenticator itself: the browser asks once for each field, and
  no private key or stand-in key exists in the page. This was chosen over a session key that the passkey certifies once,
  which asks less often but puts a key in memory that can write until it expires.
- **Stored format:** `{":": value, "~": signature, "w": {"a": authenticator data, "c": client data}}`. Peers without
  the module, older ones included, refuse it as unsigned, so relays of such an app have to load the module.
- **Checks:** the signature counts for one soul, key, value and state only; the user was present and verified
  (`SEA.webauthn.opt.uv = false` also takes a touch); it was not asked for inside another site; low-S, and one
  spelling of each part; `opt.origins` and `opt.rpId` limit the sites. A signature with `w` never counts as an ordinary one.
- **In `sea.js`:** three places ask `SEA.opt.envelope`, which only this module sets: where a write is signed, where a
  stored value is turned back into `{m, s}`, and where the text to store is cleaned. Without the module nothing changes.
- `test/sea/webauthn.js`: 21 cases with an authenticator written in JavaScript, among them a peer in a process of its
  own without the module. Tried in Chromium with its virtual authenticator through `examples/webauthn.html`:
  register, sign, verify, write, read. **Not tried on a real device or in Safari and Firefox.**
- Not done: certificates that a passkey issues (`SEA.certify`), and encryption for a passkey account (it has no `epub`).

**Interop with older GUN (verified):** modern (this branch) ↔ old published `gun@0.2020.1241`.
- Wire/graph sync is bidirectional (modern relay ↔ old client, and modern client ↔ old, both ways).
  Old clients must be given `WebSocket: require('ws')` explicitly (they ignore the Node 22 global).
- SEA signatures cross-verify both directions: old→modern and modern→old both PASS, **for P-256 keys**. Since phase
  15 `SEA.pair()` gives **P-384** keys, which `gun@0.2020.1241` refuses; `SEA.pair({curve: 'P-256'})` gives the old kind.
  Passkeys are P-256 and are not moved to a new key.
