# Architecture

How GUN works inside, and where to find each part. For using GUN, see the [wiki](https://github.com/OisinHick/gun/wiki).

## Data model

All data is one graph of **nodes**. A node has a unique id, its **soul**, and fields that hold a plain value (text,
number, boolean, `null`) or a **link** to another node. In memory and on the wire it looks like this:

```js
{
  mark: {
    _: { '#': 'mark', '>': { name: 1703600000000, pet: 1703600000001 } }, // soul, and a state for each field
    name: 'Mark',
    pet: { '#': 'fluffy' } // a link
  }
}
```

**Conflicts** are solved for each field on its own (`ham()` in `gun.js`, "HAM"). The higher state, which is a
timestamp, wins. With equal states the larger serialised value wins, so all peers choose the same one. A state that lies
in the future is held back until that time. Deleting means writing `null`.

## The parts

| Part | Source | Job |
|---|---|---|
| Chain API | `gun.js`: `chain`, `get`, `put`, `on`, `map`, `set`, `back` | `gun.get().put()...`: each step is a chain object that passes events up and down |
| Root | `gun.js`: `root`, `state`, `valid`, `dup`, `ask` | the graph in memory, conflict resolution, checks, and finding duplicate messages |
| Mesh (DAM) | `gun.js`: `mesh`, `websocket` | peers, batching, passing messages on, and the way back for answers |
| Browser storage | `gun.js`: `localStorage` | saves the graph in `localStorage` (about 5 MB) |
| RAD storage | `lib/store.js`, `lib/radisk.js`, `lib/radix.js` | a sorted key/value store in files, on top of a small adapter (disk, S3, Azure, IndexedDB, OPFS) |
| SEA | `sea.js` | key pairs, signatures, encryption, certificates, user accounts, and the check of every signed write |
| AXE | `axe.js`, `lib/axe.js` | relays that send data only to peers that asked for it, and connections between relays |
| Relay | `lib/server.js` and what it loads | HTTP files, WebSockets, limits, statistics, admin commands |

`gun.js` and `sea.js` are bundles that run unbuilt. Each has a small `USE()` loader and sections like
`USE((module) => {...})(USE, './mesh')`. `lib/unbuild.js` writes these sections to `src/` and `sea/`, for reading and for
the few files that load one of them. Never edit those two folders.

## Events

Everything is connected by the `onto` event emitter. A listener is one step of a chain, and has to pass the message on:

```js
GUN.on('opt', function (root) {   // for every instance
  root.on('put', function (msg) { // for this one
    this.to.next(msg);            // without this line, later listeners never see the message
  });
  this.to.next(root);
});
```

| Event | When |
|---|---|
| `create`, `opt` | an instance is made; its options are set or changed |
| `in` / `out` | a message comes in from a peer or from storage; a message is about to go out |
| `get` | someone asks for data: storage and the network answer |
| `put` | a checked change of **one field**, to be stored |
| `hi` / `bye` | a peer connected; a peer left |
| `auth` | a user logged in (SEA) |

## A write, step by step

1. `gun.get('mark').put({name: 'Mark'})` turns the data into nodes with souls and states.
2. The root gives the message an id (`#`), so that duplicates are recognised, and checks each field.
3. With SEA, a write to a user's data is signed. A write that comes in without a valid signature is refused.
4. `ham()` compares states. What wins is put into the graph, and the listeners of that data run.
5. Storage saves each field and answers with an acknowledgement (`@` holds the id it answers).
6. The mesh sends the message to peers. `><` lists who has it, so that it is not sent in circles.

A read (`{get: {'#': soul, '.': field}}`) is answered from memory, then by storage and by peers. Several answers are
normal, and each is merged like a write.

## Message format

One JSON object, or a list of them for a batch. See [Wire](https://github.com/OisinHick/gun/wiki/Wire) for more.

| Key | Meaning |
|---|---|
| `#` | id of the message |
| `@` | id of the message that this one answers |
| `put` | nodes, as shown above |
| `get` | what is asked for: soul (`#`), field (`.`), or a LEX range |
| `##` | hash of an answer, so that peers do not send the same one twice |
| `><` | ids of peers that already have it |
| `dam` | a message for the mesh itself, such as `?` (greeting) or `!` (error) |
| `ok`, `err` | the result of a write |

## Entry points

| File | Loaded by | Contains |
|---|---|---|
| `index.js` → `lib/server.js` | `require('gun')` in Node.js | the engine, RAD, S3, WebSockets, SEA, AXE, multicast, statistics |
| `index.mjs` | `import` in Node.js | the same objects as `index.js` |
| `browser.js` → `gun.js` | bundlers | only the engine |
| `sea.js`, `sea.mjs` | `gun/sea` | users and encryption |
| `gun.min.js` | `<script>` | `gun.js`, minified by `npm run unbuild` |
| `axe.js` | `<script>`, and `lib/server.js` | routing between relays |
| `nts.js` | old pages | does nothing any more; it only prints a notice |
| `as.js` | `<script>` | binds HTML to data, with jQuery |
| `rad.js` | `<script>` | experimental successor of RAD |

Everything in `lib/` can be loaded as `gun/lib/<name>`. These paths are part of the public API, so files there keep their
names. [lib/README.md](../lib/README.md) lists them all by purpose.
