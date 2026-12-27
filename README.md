<p align="center"><a href="https://gun.eco/"><img width="40%" src="https://cldup.com/TEy9yGh45l.svg" alt="GUN"/></a></p>

**GUN** is a small, realtime, offline-first graph database that runs in browsers and in Node.js. Every
peer keeps its own copy of the data it uses, and peers synchronise with each other directly or through
relays. There is no master server.

- **Realtime.** Subscribe to data and get every change, from any peer.
- **Offline-first.** Reads and writes work locally, and synchronise when a connection is back.
- **Graph data.** Key/value pairs, documents, tables and circular references are all nodes and links.
- **Conflict-free.** Peers that edit the same data at the same time end up with the same result.
- **Encryption and users.** [SEA](https://github.com/OisinHick/gun/wiki/SEA) adds accounts, signatures and end-to-end encryption.

> **This is a fork.** It is a cleaned-up version of [amark/gun](https://github.com/amark/gun) by Mark Nadal and
> contributors, level with its `master` of 22 December 2026. The API, the wire format and the stored data are the
> same, so both versions work together. What is different is in the [changelog](./CHANGELOG.md).

## Contents

[Install](#install) · [Quick start](#quick-start) · [Users and encryption](#users-and-encryption) · [Run a relay](#run-a-relay) ·
[Documentation](#documentation) · [Repository layout](#repository-layout) · [Development](#development) · [Community](#community) · [License](#license)

## Install

With Node.js 10 or newer:

```bash
npm install "github:OisinHick/gun#cleanup/modernize-2026"
```

`npm install gun` installs the original instead. In a page without a build step, serve `gun.js` from this
package yourself, or load the original from a CDN:

```html
<script src="https://cdn.jsdelivr.net/npm/gun/gun.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gun/sea.js"></script> <!-- only for users and encryption -->
```

| Where | How to load it |
|---|---|
| ES modules | `import GUN from 'gun'` |
| CommonJS, Node.js | `const GUN = require('gun')` (includes storage, the relay parts and SEA) |
| Browser bundle | `import GUN from 'gun'`, and `import SEA from 'gun/sea'` for users |
| React Native | see [React Native](https://github.com/OisinHick/gun/wiki/React-Native) |

## Quick start

```javascript
const gun = GUN(); // or GUN(['https://relay.example.com/gun']) to synchronise through a relay

// Write. Later writes to the same node are merged into it.
gun.get('mark').put({ name: 'Mark', email: 'mark@example.com' });

// Read once.
gun.get('mark').get('name').once((name) => console.log('name:', name));

// Subscribe: runs with the current data, and again for every change, also those of other peers.
gun.get('mark').on((person) => console.log('update:', person.name));
```

Nodes can link to each other, also in circles, and to sets:

```javascript
const mark = gun.get('mark');
const cat = gun.get('fluffy').put({ name: 'Fluffy', species: 'cat' });

mark.get('pet').put(cat);
cat.get('owner').put(mark);
mark.get('pet').get('owner').get('name').once(console.log);

// A set of nodes. map() runs for every item, also for those that are added later.
const people = gun.get('people');
people.set(mark);
people.map().once((person) => console.log('item', person));
```

The [API reference](https://github.com/OisinHick/gun/wiki/API) describes every function. The
[examples](./examples/README.md) are complete small apps.

## Users and encryption

`sea.js` adds user accounts, whose data only the owner can change. Everyone can read it, unless it is encrypted.

```javascript
const user = gun.user();

user.create('alice', 'a long passphrase', (ack) => {
  if (ack.err) { return console.error(ack.err); }
  user.auth('alice', 'a long passphrase', async (login) => {
    if (login.err) { return console.error(login.err); }
    user.get('status').put('hello'); // signed, readable by everyone
    const secret = await SEA.encrypt('for my eyes only', user._.sea);
    user.get('diary').put(secret); // signed and encrypted
  });
});
```

On Node.js versions without a built-in WebCrypto, and on React Native, SEA needs
[`@peculiar/webcrypto`](https://www.npmjs.com/package/@peculiar/webcrypto), which is an optional dependency.

## Run a relay

Browsers cannot always reach each other, so most apps use at least one relay. It is a GUN peer with a web server:

```javascript
const GUN = require('gun');
const server = require('http').createServer(GUN.serve(__dirname)).listen(8765);
GUN({ web: server }); // peers connect to http://<host>:8765/gun
```

`GUN.serve(folder)` makes everything in that folder public. Express, Docker, Heroku, HTTPS, storage in S3 or
Azure, and all settings are in **[docs/deployment.md](./docs/deployment.md)**. Read there what `npm start` changes
on your system before you use it.

## Documentation

| | |
|---|---|
| [Wiki](https://github.com/OisinHick/gun/wiki) | Guides and reference for app developers |
| [API](https://github.com/OisinHick/gun/wiki/API) · [SEA](https://github.com/OisinHick/gun/wiki/SEA) · [Storage](https://github.com/OisinHick/gun/wiki/Storage) · [FAQ](https://github.com/OisinHick/gun/wiki/FAQ) | The most used pages |
| [docs/architecture.md](./docs/architecture.md) | How the engine works, and where everything is |
| [docs/deployment.md](./docs/deployment.md) | Running a relay: options, environment variables, storage, security |
| [docs/development.md](./docs/development.md) | Changing the code, tests, conventions |
| [lib/README.md](./lib/README.md) | Every plugin, storage adapter and server module |
| [HANDOVER.md](./HANDOVER.md) | State of this fork, and what was done to it |
| [SECURITY.md](./SECURITY.md) | Reporting a vulnerability |

## Repository layout

```
gun.js         the engine (source)               src/       gun.js split into modules (generated)
sea.js         users and encryption (source)     sea/       sea.js split into modules (generated)
index.js       entry point for Node.js           lib/       plugins, storage, networking, relay
browser.js     entry point for bundlers          types/     TypeScript types
axe.js  nts.js  as.js  rad.js   optional parts   examples/  example apps, and the default relay
docs/          documentation                     test/      all tests
```

Edit `gun.js` and `sea.js`, never `src/` or `sea/`.

## Development

```bash
npm install
npm test                 # engine and storage
npm run testsea          # users and encryption
```

Tests write to disk. Before a second run, remove that data with `rm -rf radata data.json radatatest`.
More is in [docs/development.md](./docs/development.md) and [test/README.md](./test/README.md).

## Community

GUN was created by [Mark Nadal](https://github.com/amark) in 2014 and built by
[many contributors](https://github.com/amark/gun/graphs/contributors). Its supporters are listed under
[Special Thanks](https://github.com/OisinHick/gun/wiki/Special-Thanks), and projects that use it under
[Awesome GUN](https://github.com/OisinHick/gun/wiki/Awesome-GUN). Questions about GUN itself are best asked in the
[community chat](http://chat.gun.eco) or on [Stack Overflow](https://stackoverflow.com/questions/tagged/gun).

## License

[Zlib, MIT or Apache 2.0](./LICENSE.md), as you prefer.
