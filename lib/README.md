# lib: plugins, storage, networking and the relay

Load a file as `require('gun/lib/<name>')`, or with a `<script>` tag after `gun.js`. Files do not move or change name, because
apps load them by path. Each one starts with a comment that explains it in full.

**Loaded by default** in Node.js (`require('gun')`) is marked with ●. In browsers, nothing here is loaded by default.

## Plugins for the chain API

| File | Adds |
|---|---|
| `open.js` | `gun.open(cb)`: a whole document with everything it links to, and every change |
| `load.js` | `gun.load(cb)`: the same, once |
| `then.js` | `gun.then()` and `gun.promise()` |
| `promise.js` | promises for several steps of a chain |
| `path.js` | `gun.path('a.b.c')` |
| `unset.js` | `gun.unset(item)`: take an item out of a set |
| `later.js` | `gun.later(cb, seconds)`: subscribe after a delay |
| `list.js` | `gun.list()`: a linked list, with `first()` and `last()` |
| `time.js` | `gun.time()`: data in order of time, and the latest items |
| `space.js` | `gun.space()`: find data by the start of its key (unfinished) |
| `lex.js` | a builder for LEX queries (key ranges and prefixes) |
| `afore.js` | an event listener that runs before all others |
| `mix.js`, `forget.js` | merge two nodes by hand; souls that are not stored |
| `shim.js` | method names in the style of other databases |
| `utils.js` | the helper functions from before 2020 (deprecated) |

## Storage

RAD keeps data as a sorted key/value store in files of limited size. Below it is a small adapter:
`{put(file, data, cb), get(file, cb), list(cb), del(file, cb)}`, passed as `opt.store`.

| File | Role |
|---|---|
| `store.js` ● | connects the graph to RAD |
| `radisk.js` ●, `radix.js` ● | RAD itself, and the tree it keeps in memory |
| `radmigtmp.js` ● | reads and repairs files of older versions |
| `rfs.js` ● | adapter: files on disk |
| `rfsmix.js` ● | shared by the adapters: joins writes to one file, and adds a disk cache |
| `rs3.js` ● | adapter: Amazon S3 and compatible services (active when configured) |
| `azure.js` | adapter: Azure Blob Storage |
| `rindexed.js` | adapter: IndexedDB, for browsers |
| `ropfs.js` | adapter: the private file system of a browser (OPFS) |
| `ras.js` | adapter: AsyncStorage, for React Native |
| `rmem.js`, `nomem.js` | adapters for tests: keep everything in memory; keep nothing |
| `rls.js` | adapter: localStorage (deprecated) |
| `les.js` | removes data from memory that was not used lately |
| `level.js`, `file.js`, `memdisk.js`, `aws.js` | older storage without RAD: LevelDB, one JSON file, an S3 client |
| `radix2.js` | an older version of `radix.js` |

In a browser, load `radix.js`, `radisk.js`, `store.js` and `rindexed.js`, in this order, to store more than the 5 MB of `localStorage`.

## Networking

| File | Role |
|---|---|
| `wire.js` ● | accepts WebSocket connections |
| `axe.js` ● | sends data only to peers that asked for it, and connects relays |
| `multicast.js` ● | finds peers on the local network |
| `resync.js` ● | sends writes again that a peer missed |
| `fence.js` ● | which addresses a relay may connect to |
| `verify.js` | refuse clients by origin, token or your own check |
| `webauthn.js` | passkeys: sign, verify, and write to a user graph with a passkey in place of a key pair (load it on relays too) |
| `webrtc.js` | direct connections between browsers |
| `fork.js` | links instances in one process |
| `ws.js` | the older WebSocket transport |

## Server

| File | Role |
|---|---|
| `server.js` ● | entry point: loads everything marked ● |
| `serve.js` ●, `cdn/` ● | the file server `GUN.serve`; `cdn/` has its parts (types, ranges, paths, password) |
| `ignore.js` ● | rules in the style of `.gitignore` for files that are not served |
| `env.js` ● | paths, environment variables, admin password |
| `attempts.js` ● | limits wrong passwords |
| `stats.js` ● | statistics, shown by `examples/stats.html` |
| `email.js` | mail, when `EMAIL` is set |
| `hub.js` | puts the text files of a folder into the graph |
| `cya.js` | data to write when a peer disconnects (deprecated) |
| `debug.js` | prints memory use and message counts |

**These change the system they run on**, and are only for a server: `service.js` ● (it only adds a guard and commands
when loaded; run as a script, it installs a systemd unit or a cron entry), `restart.js`, `reboot.js`, `shunt.js`, `exit.js` (the command
`gun`), and `tune.sh`.

## For web pages

| File | Role |
|---|---|
| `dom.js` | a tiny replacement for jQuery |
| `normalize.js` | cleans HTML that a user or a peer wrote |
| `monotype.js` | keeps the cursor in place while text changes |
| `meta.js` | a menu of keyboard commands |
| `upload.js` | reads files that are dropped on the page |
| `fun.js`, `wave.js` | effects for the demos: a flash at each click, music from text |

## Encoding, bundling and tools

| File | Role |
|---|---|
| `yson.js` ● | JSON for large messages, without blocking |
| `ison.js` | another version of this, from the package `yieldable-json` |
| `pq.js` | gives `SEA.pq` back: encryption that also resists quantum computers is part of `sea.js` since January 2027 |
| `text-encoding/` | `TextEncoder` for old platforms |
| `mobile.js` | sets up React Native: import it first |
| `esm.mjs`, `bundled.cjs` | make `import` work in bundles for Node.js |
| `unbuild.js`, `fsrm.js` | write `src/` and `sea/`; delete a folder |
| `book.js`, `cryptomodules.js` | empty: they only tell old pages that they are no longer needed |
