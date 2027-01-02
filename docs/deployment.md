# Running a relay

A relay is a normal GUN peer in Node.js with a web server. Browsers connect to it by WebSocket. It stores what passes
through it, so that peers that are never online together still get each other's data. An app can use several relays.

## In your own server

```js
const GUN = require('gun');
const http = require('http');

const server = http.createServer(GUN.serve(__dirname + '/public')).listen(process.env.PORT || 8765);
const gun = GUN({
  web: server,                                  // peers connect to ws://<host>/gun
  peers: ['https://other-relay.example.com/gun'] // optional: other relays to synchronise with
});
```

- `GUN.serve(folder)` serves that folder and `gun.js`. **Everything in the folder is public**, except hidden files and what a
  `.cdnignore` file lists (in the style of `.gitignore`).
- With Express, use `app.use(GUN.serve)` and pass the result of `app.listen()` as `web`: see
  [examples/express.js](../examples/express.js).
- Behind nginx or another proxy, pass on WebSocket upgrades: see [nginx](https://github.com/OisinHick/gun/wiki/nginx).

## The default relay: `npm start`

`npm start` in this repository runs [examples/http.js](../examples/http.js), which serves the examples.

> **It changes the system it runs on.** It keeps itself alive with a second process, installs a systemd unit or a cron
> entry to start after a reboot, and tunes system limits when it has the rights. That is meant for a server that is only a
> relay. On your own computer, use a script like the one above.

`examples/install.sh` sets up a clean server: it installs Node.js and git, gets **the original** GUN, and starts it. Read
it before you run it.

## Docker

```bash
git clone -b cleanup/modernize-2026 https://github.com/OisinHick/gun.git && cd gun
docker build -t gun-relay .
docker run -p 8765:8765 -e PORT=8765 -v gun-data:/work/radata gun-relay
```

Without the volume, the data is gone when the container is removed. The image `gundb/gun` on Docker Hub is the original, made by the
community, and may be old.

## Heroku and similar hosts

`Procfile` and `app.json` are for Heroku, which runs `npm start`. Its disk is erased at every restart, so use S3 or Azure for storage.
When a build service treats warnings as errors, set `CI=false`.

## Options

Pass these to `GUN({...})`. All are optional.

| Option | Default | Meaning |
|---|---|---|
| `web` | none | HTTP server to accept peers on |
| `peers` | none | URLs of peers to connect to |
| `file` | `radata` | folder for the data |
| `radisk` | `true` | `false`: keep nothing on disk |
| `localStorage` | `true` in browsers | `false`: do not use `localStorage` |
| `store` | disk | a storage adapter, see [lib/README.md](../lib/README.md#storage) |
| `s3`, `azure` | off | storage in the cloud, see below |
| `ws` | `{path: '/gun'}` | options for the `ws` package; `false` turns WebSockets off |
| `axe` | `true` | `false`: send everything to every peer |
| `multicast` | `true` | `false`: do not look for peers on the local network |
| `mob` | no limit | number of peers above which new ones are sent to other relays |
| `dialback` | private addresses only without a proxy | `true`: also check relays on private addresses behind a proxy |
| `fence` | built-in rules | addresses that this relay may connect to |
| `max` | 90 MB | largest message, in characters |
| `lack` | 9000 | milliseconds to wait for an answer or an acknowledgement |
| `stats` | `true` | `false`: do not collect statistics |

## Environment variables

| Variable | Used for |
|---|---|
| `PORT` | port of `examples/http.js` (80, or 8765 when that is not allowed) |
| `PEERS` | URLs to connect to, separated by commas |
| `WWW` or `PUBLIC_DIR` | folder to serve |
| `HTTPS_KEY`, `HTTPS_CERT` | files for HTTPS on port 443; `TLS_MIN` and `TLS_CURVE` tune it |
| `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_S3_PREFIX`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | storage in S3 |
| `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_CONTAINER_NAME`, `AZURE_BLOB_PREFIX` (or `AZURE_STORAGE_PREFIX`) | storage in Azure |
| `AXE=false`, `MULTICAST=false` | the same as the options |
| `MOB`, `DIALBACK=1` | the same as the options |
| `PASS` | the admin password, or the file that holds it (default `~/.pass`) |
| `BAN` | more files that must not be served |
| `GUN_FENCE=0` | turns off the check of addresses that peers name |
| `EMAIL`, `EMAIL_KEY`, `EMAIL_HOST`, `EMAIL_SSL` | mail account for crash reports |
| `EMAIL_TAG` | who may get mail through the relay, such as `me@example.com, @example.org`. Off when not set |

## Storage

Data goes to the folder `radata`. For **S3**, run `npm install @aws-sdk/client-s3` and set the `AWS_*` variables, or pass
`s3: {bucket, region, key, secret}`. The older `aws-sdk` package (version 2) still works when the new one is not installed. For **Azure Blob Storage**, run `npm install @azure/storage-blob`, load
`gun/lib/azure`, and set the `AZURE_*` variables: see [examples/azure.js](../examples/azure.js). Both keep a copy on the
local disk, unless you pass `rfs: false`. The wiki has a page on each:
[S3](https://github.com/OisinHick/gun/wiki/Using-Amazon-S3-for-Storage),
[Azure](https://github.com/OisinHick/gun/wiki/Using-Azure-Blob-Storage).

## Security

- **A relay accepts everyone.** Any peer can write data that does not belong to a user (`~...`). Keep what matters in user
  accounts, which SEA protects by signatures, or refuse unknown peers with `lib/verify.js`.
- **Data is public** unless you encrypt it.
- Use HTTPS: browsers only offer encryption (WebCrypto) on secure pages.
- Set `web` only on servers that should accept peers, and do not serve a folder with secrets.
- On a private network without other peers, use `{axe: false, multicast: false}`.
