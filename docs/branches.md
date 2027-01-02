# Branches

State of 27 December 2026. Every branch was compared with `cleanup/modernize-2026` by its commits and its changes. The
16 branches that were removed from the fork had been copied from [amark/gun](https://github.com/amark/gun/branches) when it was forked. At the time of
removal each commit of them was still in a branch of that repository, so nothing is lost: `git fetch origin <branch>` gets one back.

Checked again on 2 January 2027, after amark/gun moved to `c8044c44`: none of its other 17 branches has a new commit, and
`cleanup/modernize-2026` has the change of every commit of the fork's three branches and of amark/gun's master, or a
reason for leaving it out (the "Upstream" tables in [HANDOVER.md](../HANDOVER.md)).

## Kept

| Branch | Why |
|---|---|
| `cleanup/modernize-2026` | This work |
| `master` | Default branch, level with amark/gun `e66754c`, plus the first draft of the Azure adapter |
| `azure-blob-adapter` | Source of [pull request 1366](https://github.com/amark/gun/pull/1366). Deleting it would close that. The finished adapter is `lib/azure.js` here |

## Removed from the fork

| Branch | Last commit | At | What it had | Where that is now |
|---|---|---|---|---|
| `dev` | 2020-05 | `eb8985b` | nothing that is not in `master` | in `master` |
| `node-client-auth` | 2020-07 | `f723c69` | the same | in `master` |
| `rad` | 2019-03 | `c071c6f` | the same | in `master` |
| `sea` | 2019-09 | `bb0bd90` | one merge commit | in `master` |
| `browser-fix` | 2024-01 | `8d63e87` | `browser.js` no longer loads `lib/mobile.js` | in `master` |
| `manhattan` | 2021-08 | `363428a` | development of version 0.2020.1235 | in `master`: it has no file that is missing here |
| `deploys` | 2024-11 | `4c01db9` | mail notifications moved to `lib/tag.js` (only on the newer upstream copy) | in `lib/axe.js`, with the option to unsubscribe added here |
| `1052_fix_random_salt` | 2021-02 | `9363ffd` | safe random salts | in `sea.js` (`SEA.random`) |
| `rs3-bug-fix` | 2021-11 | `7e068ef` | listing files in S3 without `Gun.obj` | in `lib/rs3.js`, which was rewritten and tested |
| `wire-ws-fix` | 2023-11 | `8b65ee7` | the WebSocket path is checked by GUN | in `lib/wire.js` |
| `radisk-file-hash` | 2020-08 | `82d83c1` | file names as SHA-256, against names that are too long | not needed: long keys get short file names already (tested with keys of 530 characters). It would change the stored format, and it stops the process at an error |
| `sea-once-tothen-amark` | 2020-06 | `e160b6f` | `.then()` instead of `.once()` in the user functions | not needed: `create` and `auth` were rewritten since |
| `react-native-export-expo` | 2020-06 | `b3931d6` | an entry file for Expo | not needed: `package.json` has an entry for React Native |
| `axe` | 2019-01 | `7fb53aa` | a playground page | not useful: a page for an experiment that is gone |
| `debug` | 2022-03 | `012d2ed` | a test that connected users to somebody else's server | must not be used |
| `iris-chat-example` | 2020-01 | `c74ac11` | a chat with a copy of the library iris-lib (15,000 lines) | not useful: that library is abandoned, and `examples/` has chats |

On 2 January 2027 the branches of amark/gun were compared again: none has changed since this list was made.

## Upstream only

`sea-webauthn` of amark/gun (`f0cce07`, March 2025) was never in this fork, and is not merged upstream either. It is the only old branch with **new features**: key
pairs from a seed or from existing private keys, `SEA.sign` and `SEA.verify` with WebAuthn passkeys, hashes of `ArrayBuffer`s,
and shorter content addresses. It changes how signatures are checked, so it needs a security review and a decision before it is merged.
