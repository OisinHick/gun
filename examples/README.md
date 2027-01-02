# Examples

Start the relay in the root folder of GUN, and open <http://localhost:8765> for a list of the pages:

```bash
npm install
npm start          # or: node examples/http.js 8080
```

This is a real relay: where it has the rights, it also makes itself start again with the machine, raises system limits and updates itself (see `lib/service.js`). Pass `service: false` to `GUN()` in a relay of your own to leave that out.

Every page saves its data on the relay that serves it. Open a page twice, or on two devices, to see it sync. Many pages use the part of the address after `#` as the name of a room or document, so `basic/chat.html#cats` is another room than `basic/chat.html#dogs`.

## Small pages

| Page | What it shows |
| --- | --- |
| [basic/note.html](basic/note.html) | The smallest example: one text that everyone edits |
| [basic/chat.html](basic/chat.html) | Chat room in a few lines |
| [basic/post.html](basic/post.html) | Sign up, sign in, and public posts of a user |
| [basic/private.html](basic/private.html) | Encrypted profile, shared per field and per user |
| [basic/poll.html](basic/poll.html) | Make a list of questions and share it by its address (answering is not included) |
| [basic/tables.html](basic/tables.html) | Tables made of linked nodes |
| [basic/schedule.html](basic/schedule.html) | Shared calendar |
| [basic/upload.html](basic/upload.html) | Drop images, songs and videos to share them |
| [basic/video.html](basic/video.html) | Record the camera or the screen and share the video, with an optional password |
| [basic/screen.html](basic/screen.html) | Record the screen and play it back |
| [basic/stream.html](basic/stream.html) | Stream the camera and the microphone through GUN |
| [basic/meet.html](basic/meet.html) | Video meeting over WebRTC |
| [json/index.html](json/index.html) | Edit the fields of a node in place |
| [todo/index.html](todo/index.html) | Shared list of thoughts |

The camera, microphone, screen and location only work on `localhost` or over HTTPS.

## Larger pages

| Page | What it shows |
| --- | --- |
| [chat/index.html](chat/index.html) | Chat room with names, times and colours |
| [contact/index.html](contact/index.html) | Accounts, public posts and private messages |
| [party.html](party.html) | Small social app: accounts, a photo, posts, and a reminder for a forgotten password |
| [docs.html](docs.html) | Document that several people edit at the same time |
| [where/index.html](where/index.html) | Share your location on a map |
| [move/index.html](move/index.html) | The same map, for someone who wants to be picked up |
| [reliable-network-read.html](reliable-network-read.html) | Write a record in parts, and read it back with a second GUN instance to be sure it arrived |
| [game/space.html](game/space.html) | Multiplayer space ships |
| [game/nts.html](game/nts.html) | The clock that GUN uses for its updates |

## Pages without shared data

| Page | What it shows |
| --- | --- |
| [stats.html](stats.html) | Live statistics of the relay; `stats.html?address` reads another source |
| [axe.html](axe.html) | Peer id with AXE. It looks for more relays by itself, also public ones |
| [wave.html](wave.html) | Plays notes with `lib/wave.js` |
| [webauthn.html](webauthn.html) | Registers a passkey, signs and verifies with it, and writes to its graph (`lib/webauthn.js`); needs https or localhost |
| [infinite-scroll/index.html](infinite-scroll/index.html) | Long list of which only the visible part is in the page |
| [game/furball.html](game/furball.html), [game/win.html](game/win.html) | Games made with `lib/fun.js` |

## Frameworks

| Folder | What it shows | How to start |
| --- | --- | --- |
| [react/todo.html](react/todo.html) | Todo list with React 18, without a build step | open the page |
| [react/](react) | Todo list, chat and JSON view with React 19 and Vite | see its [README](react/README.md) |
| [vue/index.html](vue/index.html) | Two-way binding between Vue 3 and GUN | open the page |
| [vue/todo.html](vue/todo.html) | Todo list with Vue 3 | open the page |
| [angular/](angular) | Todo list with Angular 22 | see its [README](angular/README.md) |
| [webpack/](webpack) | Smallest app bundled with webpack | `npm install && npm run build`, then open `public/index.html` |
| [react-native/](react-native) | Accounts and a list on a phone, stored in AsyncStorage | see its [README](react-native/README.md) |
| [relay-sqlite-example/](relay-sqlite-example) | Relay manager for phones with Capacitor and Vue; GUN's data is stored in SQLite | see its [README](relay-sqlite-example/README.md) |

## Relays and servers

| File | What it is |
| --- | --- |
| [http.js](http.js) | The relay that `npm start` runs; also HTTPS, if it gets a key and a certificate |
| [express.js](express.js) | Relay inside an Express app: `npm install express`, then `node examples/express.js` |
| [azure.js](azure.js) | Relay for Azure App Service |
| [install.sh](install.sh) | Sets up a permanent relay on a Linux server: installs Node, GUN and a system service. Read it before you run it |
| [relay.service](relay.service) | The systemd service that `install.sh` uses |
| [https.sh](https.sh) | Gets a certificate for a relay with a domain name |
| [tune.sh](tune.sh) | Raises limits of a Linux server for many connections |
| [restart.js](restart.js) | Starts a new worker for `http.js` when it exits; not to be run by itself |

`style.css`, `jquery.js`, `smoothie.js` and `pop.png` are used by the pages above.
