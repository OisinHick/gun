# Running the PANIC tests

The tests in `test/panic` start real relays and browsers with [PANIC](https://github.com/gundb/panic-server).
The packages they need are not in `package.json`. Install them in a folder of their own:

```sh
mkdir ~/panic && cd ~/panic && npm init -y
npm install panic-server panic-client playwright-core
```

Then run one test at a time, from the repository:

```sh
NODE_PATH=~/panic/node_modules PANIC_BROWSER=/path/to/chrome npx mocha --exit test/panic/axe/5mob.js
```

- Some tests need more packages: `level.js` needs `level leveldown levelup encoding-down`, `curl-server.js`
  needs `express`, and `holy-basic.js` and `security/proto-faith.js` (the two that come from amark/gun as they
  are) need `panic-manager`.
- The tests use the ports 8765 and up, so two tests cannot run at the same time.
- Everything listens on 127.0.0.1. Relays keep their data in a temporary folder, which is removed at the end.
- `axe/data_balance.js` and `axe/data_balance_webrtc.js` need a machine with a network connection: without one,
  `navigator.onLine` is false and WebRTC finds no address, so the browsers do not reconnect.
- Relays stop with the test, also when it is interrupted.

## Environment

| Variable | Meaning |
| --- | --- |
| `PANIC_BROWSER` | browser program to start; leave it out when puppeteer or playwright has one of its own |
| `PANIC_BROWSER_ARGS` | more arguments for the browser, such as `--no-sandbox` in a container |
| `PANIC_IP` | address of this machine in the network, to let other devices take part; the relays are then open to the network |
| `ROD_PATH` | program of the Rust relay ("rod"), to test it in place of the Node.js relay |

Without `puppeteer` and `playwright-core`, the test asks you to open the pages by hand.

## Files

- `setup.js`: the setup that all tests share. Its header shows how to write a test.
- `relay.js`: the program of each relay process, and what a function that runs there can use.
- `open.js`: opens and closes the browser pages.
- `files.js`: serves the files of the repository to the pages.
