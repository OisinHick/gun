# Running the PANIC tests

The tests in `test/panic` start real relays and browsers with [PANIC](https://github.com/gundb/panic-server).
The packages they need are not in `package.json`. Install them in a folder of their own, next to a link to
this repository under the name `gun`, because the relays of a test do `require('gun')`:

```sh
mkdir ~/panic && cd ~/panic && npm init -y
npm install panic-server panic-manager panic-client ip playwright-core
ln -s /path/to/this/repository node_modules/gun
```

Then run one test at a time, from the repository:

```sh
NODE_PATH=~/panic/node_modules PANIC_BROWSER=/path/to/chrome npx mocha --exit test/panic/axe/5mob.js
```

- `open.js` opens the browser pages: with `puppeteer` when that is installed, else with `playwright-core`.
  `PANIC_BROWSER` is the browser program to start; leave it out when the package has a browser of its own.
  Without either package, the test asks you to open the pages by hand.
- The tests use the ports 8765 and up, so two tests cannot run at the same time.
- A test that stops halfway can leave relays (`node`) and browsers running. Stop them before the next run.
- These packages work with Node.js 22. They print a deprecation warning (`util.isArray`), which is harmless.
