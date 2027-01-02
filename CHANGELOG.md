# CHANGELOG

## Unreleased

Code cleanup, and many functions that did not work now do. The API and the format of the default storage are unchanged. Old and new peers work together, with one exception since January 2027: accounts with the new kinds of keys (the first two lines below). Details are in [the cleanup log](./docs/history/cleanup-log-2026-12.md).

 - **Changed, important (from amark/gun, 1 January 2027):** new accounts and `SEA.pair()` use P-384 keys, no longer P-256. A public key now says what kind it is: `x.y` alone is P-256 as before, another curve is `P-384.x.y`, and an algorithm of the platform is `Ed25519.<key>` or `ML-DSA-65.<key>` (`SEA.pair({curve: 'Ed25519'})`; `{curve: 'P-256'}` gives the old kind). Signatures of the new kinds begin with the name of their algorithm (`ES384.`). **Peers with an older SEA refuse data of such accounts, so update relays before apps.** `SEA.secret` refuses two keys of different kinds.
 - **Changed, important (from amark/gun):** when the owner of a P-256 account logs in with alias and password, the account moves to a new P-384 key. A new account with the same alias and password is made, the old account gets a signed `rot` that names the new key, and the data is copied to the new account in the background, signed with the new key. `once()` and `on()` below a P-256 account also look below the account that `rot` names, and `put()` of the owner writes there. Reads below a P-256 account wait up to 150 ms for its `rot`. Logging in with a pair, or with a passkey, moves nothing. To keep P-256 accounts as they are, set `SEA.opt.auto = null` before anyone logs in.
 - Changed (from amark/gun): post-quantum encryption (ML-KEM-768, where the platform has it: Node.js 24, new browsers) is part of `sea.js`. `lib/pq.js` only gives `SEA.pq` back. `SEA.encrypt` with a pair that has `kpub` therefore always gives the post-quantum form, unless `opt.pq` is `false`.
 - Security (from amark/gun): a soul with `~` that holds no complete public key is refused. Before, a write to a soul with a malformed or cut-off key was taken as public data. A public key that is too long is refused, not cut.
 - Changed (from amark/gun): SEA uses the WebCrypto that is built into Node.js (15 and later); `@peculiar/webcrypto` is only used on older versions.
 - Fixed (from amark/gun): `lib/ropfs.js` (storage in the browser's private file system) runs at most 8 file operations at a time, because Safari stalled with more, and renames files in Safari. Its fallback in memory has `list` and `move` and checks file names.
 - New (from amark/gun): `kit/` has upstream's new interface tools (`aim`, `belt`, `feel`, `fix`, `key`, `mend`, `pen`, and a new `web.js`). Upstream calls them alpha prototypes whose API will change. Here `kit/web.js` keeps the check that a page named in the address bar is of the same site.
 - Changed: `.github/workflows/ci.yml` is removed: it could publish to npm on a tag. Releases are made by hand, see `docs/releasing.md`. `SECURITY.md` says how to report a vulnerability in private.
 - Changed: `npm run bundleRad` copies `lib/radmigtmp.js` into `lib/rindexed.js`, and `npm publish` runs it and regenerates `src/` and `sea/` first. `.npmignore` leaves out what a machine leaves behind (data folders, logs, `.email`).

 - **Security, important:** a peer could replace properties in the graph of another user without having a key, which can make an account unusable. A signed value that was sent without its `SEA` prefix was checked as data from before 2019, and that check did not look at where the value was written. Values from the graph are now only checked as old data when they have the old prefix. All `gun` releases 0.2020.x up to 0.2020.1241 are affected; amark/gun has a fix on its master since `6f6a9cdf` (29 December 2026). Update relays and clients.
 - Security: `SEA.certify` refuses an expiry that is not a number (`'2027-01-01'` was read as 2027 ms, `NaN` as no end) and a block list in a shape that cannot be used. A block list of which only a part is in memory no longer lets a blocked person write.
 - Fixed: with `SEA.throw`, a bad signature from a peer is refused as usual, and no longer ends a Node.js process. `SEA.sign` and `SEA.decrypt` leave the caller's options as they are. `user.create(pair)` without `priv` answers `{err}`, and `user.secret()` and `user.recall()` answer when nobody is logged in or the stored login is unreadable. Accounts of early 2019 can log in with the whole server build.
 - New: `lib/rs3.js` works with version 3 of the AWS SDK (`@aws-sdk/client-s3`). Version 2 (`aws-sdk`), which Amazon no longer maintains, is used when version 3 is not installed.
 - Fixed: a message with a value that cannot be turned into text (such as `{"toString": null}`) made the check of incoming data throw, and the valid fields next to it were lost.
 - Fixed: a browser reconnects when its WebSocket looks open but is dead, as Safari leaves it after the page was in the background. On return the peer is asked for an answer; without one within 2 seconds the socket is replaced.
 - Changed: `lib/azure.js` refuses an account name that Azure would not allow, and also reads `AZURE_STORAGE_PREFIX`.
 - New: `lib/webauthn.js` signs and verifies SEA data with a passkey, and `browser.native.js` is the entry for React Native and Expo.
 - New: a passkey can be the user of a graph. After `SEA.webauthn.login(gun, {pub, credentialId})`, `gun.user().get(key).put(value)` is signed by the passkey, once for every field; no key is kept in the page. Such values are stored with a `w` part, and only peers that load `gun/lib/webauthn` accept them, so load it on the relays too. Other peers refuse them as unsigned.
 - Security: passkey signatures count only when the user was verified (PIN, fingerprint or face; `SEA.webauthn.opt.uv = false` also takes a touch), were not asked for inside another site, and are written in the one accepted form. `SEA.webauthn.opt.origins` and `.rpId` limit the sites that may have asked for them. A signature with a `w` part is never taken for an ordinary one.
 - Fixed: a relay passed a request on to up to 5 peers at a time where 3 is the limit, when a peer in between was passed over (such as the one that asked).
 - Changed: `aws-sdk` (version 2) is no longer installed for development. `lib/aws.js` still needs it: `npm install aws-sdk`.
 - Fixed: `lib/reboot.js` could replace an existing crontab; `lib/shunt.js` mixed up folders that start with the same name; `lib/rs3.js` now reports a missing AWS SDK clearly.
 - Fixed, these only threw or did nothing: `user.alive()`, `user.trust()`, the callback of `user.leave()`, and `lib/fork.js`, `lib/level.js`, `lib/list.js`, `lib/mix.js`, `lib/forget.js`, `lib/radix2.js`, `lib/time.js`, `lib/space.js`.
 - Security: `lib/verify.js` checks clients also when it is loaded after `gun`. SEA refuses old-format signatures over objects, encryption with a pair that lacks `epriv`, and certificates with an unusable expiry. `lib/normalize.js` no longer lets scripts through. `gun stop <number>` only stops relays.
 - Fixed: `set()` with a chain runs its callback and uses its options. `map()` with different filters. `user.delete()` deletes the account.
 - Fixed: relays answer `{'=': key}` and `{'*': prefix}` queries for nodes that are in memory (`lib/store.js`).
 - Fixed: "Maximum call stack size exceeded" on a read after thousands of overlapping puts below one node.
 - Fixed: `once(cb, {wait: 0})` does not wait; `lib/file.js` and `lib/memdisk.js` work with `require('gun')`.
 - Fixed: slow or missing answers between relays: AXE could close both of two duplicate connections, and a relay kept answers to itself when it already had the data.
 - Fixed: `lib/rindexed.js` recovers from a failed open. `rad.js` (experimental) no longer loses words; words with `|`, `:` or a backtick are now written differently.
 - Fixed, these did not work: `lib/file.js`, `lib/memdisk.js`, `lib/aws.js`, `lib/les.js`, `lib/cya.js`, `lib/promise.js` and others.
 - Fixed: large nodes could arrive incomplete. Two different parts of an answer with the same 32-bit hash were taken for one (about 1 of 70 reads of 100,000 fields). This also helps older peers that read from an updated one.
 - Fixed: "No ACK yet" for writes that were saved: of a peer whose clock is ahead, after a newer write of the same field, or when the answer to a read came first.
 - Fixed: `on()` and `map().on()` run once for each change, not for every message about the data. A node that arrives in parts is joined for up to 50 ms.
 - Fixed: a chain works again after `off()`. `put()` below `map()` writes to every item. A write right before `user.leave()` is kept. Reverse reads (`'-'`) go over several files.
 - Security: an old (before 2019) `auth` record is never replaced by an unverified one, also with `SEA.opt.legacy`. Extra fields in signed values are refused. A relay only tells other relays what its peers are subscribed to. Wrong admin passwords are limited to 10 in 15 minutes for each client.
 - New: Azure Blob Storage (`lib/azure.js`, `opt.azure`). `opt.mob` / `MOB`: a full relay sends peers to other relays. `opt.dialback` / `DIALBACK`: how a relay checks relays on private addresses. Relays that reach each other through a proxy there need `true`.
 - New: `import 'gun/sea'` works in strict ES modules, and `gun` can be bundled with esbuild, webpack and Rollup, for browsers and servers. In an ES module bundle for a server, use `import`, not `require`.
 - Fixed: `app.use(Gun.serve)` serves `gun.js` and the other scripts with Express. Express took it for an error handler and skipped it.
 - New: types for `import GUN from 'gun'` and `import SEA from 'gun/sea'` in strict ES module projects.
 - Changed: `package.json` asks for Node.js 10 or newer. It said 7.6, but the `ws` package needs 10.
 - Changed: `package.json` has an `exports` map. Scripts are found as before; for JSON files add `.json`.
 - Changed: the `tag` mail command of a relay is off until `EMAIL_TAG` lists who may get mail, and its `https` command needs the setup code from the relay's log.
 - Changed: AXE no longer falls back to `gunjs.herokuapp.com`, which is gone.
 - `gun.min.js` is built from the current code. The last build was from 2022.
 - Removed from `lib/`, because they were broken, empty or abandoned: `erase`, `evict`, `hot`, `http`, `ipfs`, `jsonp`, `match`, `not`, `radisk2`, `role`, `super`, `untitled`, `uws`, `wsp`, `wsproto`. If you import one of these, stay on your current version or copy the file into your project.
- Fixed, data on disk (`lib/radisk.js`): keys could be lost when a file was split, and old values could return after a split that failed halfway. Moving data from the oldest format dropped keys that were in the wrong file. One callback that threw an error stopped all later writes. `lib/file.js` now replaces its file at once, so a crash cannot damage the only copy.
- Fixed: the storage adapters `lib/rfs.js`, `rfsmix.js`, `rs3.js`, `ras.js`, `rls.js`, `ropfs.js` and `level.js` report errors that they used to hide, and list all files.
- Changed: `lib/store.js` refuses a soul that contains the character ESC (`\x1b`), and limits queries without any condition. An answer that was cut off by the byte limit carries `'%': 1`. `Lex.match` in `lib/lex.js` follows the same rules as GUN itself.
- Changed: errors of the storage reach other peers as a short text without local paths. The full error is in the log of the relay (issue 1133).
- Fixed: `Gun()` threw in Node with a global `window`, such as jsdom or Jest (issue 692). It now runs in memory there; `rfs: true` stores files.
- Security, relays: a file that a client stopped loading was never closed; a client could make a relay hold any number of outgoing connections, or cut its link to another relay; a malformed query could stop a relay; `lib/ws.js` could crash on one message.
- Changed: the address for crash reports is saved in `.email`, not in `email`, which was public. Rename an existing file.
- New: the mails of the `tag` command say how to stop them.
- Changed: the examples use React 19, Angular 22 and Vue 3. The React Native example has no native projects any more. `examples/install.sh` no longer throws away changes in another repository.
- Fixed: reads below a chain answer again after `off()`, and `off()` no longer loses a write that is under way. `once(cb).off()` calls back, also when the data is on disk or at a relay (issues 541, 685). `off()` stops `map().once()` (1314).
- Fixed, localStorage: tabs of the same page no longer overwrite each other's data (issue 1330), and `on()` gets the fields that only localStorage has (418).
- Fixed: adding objects to a long list no longer reads all earlier items again (issue 780). `map(callback)` gives the items that are loaded already (1315). `-` in a LEX query also works for data in memory (1011).
- Security: one damaged message from a peer could stop `once()` from answering, or let unchecked data pass through a relay.
- Fixed: `gun.opt()` changes the options of an instance that exists, and `peers` can be an object (issue 70). `put()` with an empty key gives an error instead of losing the other fields.
- Fixed: a relay that comes back without its data gets it again from clients that listen to it (issue 371).
- Fixed: `gun.time()` goes on when the minute or hour changes (issue 953). `gun.open()` and `gun.load()` follow links and values that change (515, 364). `lib/ison.js` wrote damaged JSON. `lib/wave.js` plays all its instruments again.
- Security: `kit/web.js` could run a script from the `#` part of a link.
- Fixed: many writes in a loop used memory that grew with the square of their number (part of issue 592). Reads that waited for a write that failed are answered.
- Fixed: SEA gives back text such as `'4e2'`, `'1.0'` or a long id as text, not as a number (issue 804). What is stored does not change.
- Fixed, SEA: `await user.create()` and `await user.auth()` work (issue 912). Content-addressed data (`#`) in a user graph reaches other peers (1267). The log says why a write to the graph of someone else is refused (976). The types match what the functions accept.
- Security: `lib/verify.js` let every origin in when `allowOrigins` was an async function; it now refuses a promise. An async `check` is awaited, and a pattern with the flag `g` works for every client.
- Fixed: `as.js` starts with any text in the hash of the URL, and fields update again after editing.
- Fixed: `gun.load()` waits for linked nodes that are still on their way, so it gives all of a large list (issue 1346). When a linked node is empty or cannot be found, it calls back after about a second.
- Fixed: a write is answered after 0.1 instead of 9 seconds (`No ACK yet`) when there are no peers and no storage (issue 997).
- Fixed: a write could be lost when the clock of the computer was corrected backwards, even by a millisecond.
- Removed: tests that nothing used or that repeated others. `test/README.md` describes the rest.

## 0.2020.x

`>0.2020.520` may break in-process `gun1` `gun2` message passing. Check `test/common.js` "Check multi instance message passing" for a hint and/or complain on community chat. 

 - No breaking changes to core API.
 - Storage adapter `put` event breaking change (temporary?), RAD is official now and storage adapters should be RAD plugins instead of GUN adapters.
 - GUN soul format changed from being a random UUID to being a more predictable graph path (of where initially created) to support even better offline behavior. This means `null`ing & replacing an object will not create a new but re-merge.
 - Pretty much all internal GUN utility will be deleted, these are mostly undocumented but will affect some people - they will still be available as a separate file but deprecated.
 - As the DHT gets implemented, your relay peers may automatically connect to it, so do not assume your peer is standalone. `Gun({axe: false` should help prevent this but loses you most scaling properties.
 - The 2019 -> 2020 "changes" are happening gradually, based on experimental in-production tests.
 - As always, **most important** is to ask in the [community chat](http://chat.gun.eco) if you have any issues, and to keep up to date with changes.

## 0.2019.x

Some RAD & SEA data format changes, but with as much backward compatibility as possible, tho ideally should be dropped.

## 0.9.x

No breaking changes, but the new Radix Storage Engine (RSE) has been finally integrated and works with S3 as a backup.

// Edit: commentary removed.

## 0.8.x

Adapter interfaces have changed from `Gun.on('event', cb)` to `gun.on('event', cb)`, this will force adapters to be instance specific.

`.path()` and `.not()` have been officially removed from the core bundle, you can bundle them yourself at `lib/path.js` and `lib/not.js` if you still need them. (`lib/not.js` no longer worked and has since been removed, see Unreleased.)

## 0.7.x

Small breaking change to `.val(cb)`:

Previously `.val(cb)` would ONLY be called when data exists, like `.on(cb)`.

However, due to popular demand, people wanted `.val(cb)` to also get called for `.not(cb)` rather than (before) it would "wait" until data arrived.

NOTE: For dynamic paths, `.val(cb)` will still wait, like:

`gun.get('users').map().val(cb)` because the behavior of the `map()` is simply to not fire anything down the chain unless items are found.

## 0.6.x

Introduced experimental features, chaining `.val()` (no callback) and `.map(cb)` behaving as a map/reduce function.

It also upgraded the socket adapters and did end-to-end load testing and correctness testing.

## 0.5.9

GUN 0.3 -> 0.4 -> 0.5 Migration Guide:
`gun.back` -> `gun.back()`;
`gun.get(key, cb)` -> cb(err, data) -> cb(at) at.err, at.put;
`gun.map(cb)` -> `gun.map().on(cb)`;
`gun.init` -> deprecated;
`gun.put(data, cb)` -> cb(err, ok) -> cb(ack) ack.err, ack.ok;
`gun.get(key)` global/absolute -> `gun.back(-1).get(key)`;
`gun.key(key)` -> temporarily broken;

## 0.3.7

 - Catch localStorage errors.

## 0.3.6

 - Fixed S3 typo.

## 0.3.5

 - Fixed server push.

## 0.3.4

 - Breaking Change! `list.set(item)` returns the item's chain now, not the list chain.
 - Client and Server GUN servers are now more up to spec, trimmed excess HTTP/REST header data.
 - Gun.is.lex added.

## 0.3.3

- You can now link nodes natively, `gun.get('mark').path('owner').put(gun.get('cat'))`!
- Sets (or tables, collections, lists) are now easily done with `gun.get('users').set(gun.get('person/mark'))`.

## 0.3.2

Bug fixes.

## 0.3.1

Bug fixes.

## 0.3

Migration Guide! Migrate by changing `.attach(` to `.wsp(` on your server if you have one with gun. Remove `.set()` (delete it), and change `.set($DATA)` (where you call set with something) to `.path('I' + Date.now() + 'R' + Gun.text.random(5)).put($DATA)`. If you have NodeJS style callbacks in your `.get` (which documentation previously recommended that you shouldn't) they previous took `err, graph` and now they take `err, node` (which means now using callback style is fine to use). Inside of `.not()` no longer use `return` or `this`, instead (probably) use `gun` and no `return`. If you are a module developer, use `opt.wire` now instead of `opt.hooks` and message Mark since he needs to talk to you since the wire protocol has changed.

- Server side default `.wsp()` renamed from `.attach()`.
- `.set()` deprecated because it did a bunch of random inconsistent things. Its useful behavior has now become implicit (see below) or can be done explicitly.
- `.not()` it was previously common to `return` the chain inside of .not, beware that if you have code like `gun.get(key).not(function(){ return this.put({}).key(key) }).val()` cause `.val()` to be triggered twice (this is intentional, because it funnels two separate chains together) which previously didn't happen. To fix this, just don't return the chain.
- `.put()` and `.path()` do implicit `.init()` by default, turn on explicit behavior with `Gun({init: true})`.
- `.get(soul, cb)` cb is called back with `err, node` rather than `err, graph`.
- Options `opt.wire` renamed from `opt.hooks`.
- `.val()` when called empty automatically cleanly logs for convenience purposes.
- `.init()` added.
- `Gun.is.val` renamed from `Gun.is.value`.
- `Gun.is.rel` renamed from `Gun.is.soul`.
- `Gun.is.node.soul` renamed from `Gun.is.soul.on`.
- `Gun.union.ify` renamed from `Gun.union.pseudo`.
- `Gun.union.HAM` renamed from `Gun.HAM`.
- `Gun.HAM` is now the actual HAM function for conflict resolution.
- `Gun._.state` renamed from `Gun._.HAM`.
- Maximum Callstack Exceeded is less problematic now, unless you intentionally choke the thread. #95
- Putting a regex or Date or NaN is actually detected and causes an error now while before it was silent. #122 #123
- `.on()` gets called when a key is later newly made while before it did not. #116
- `.val()` should not ever get called with a relation alone (internals should resolve it), this is fixed. #132
