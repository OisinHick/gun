# Development

## Set up

```bash
git clone -b cleanup/modernize-2026 https://github.com/OisinHick/gun.git
cd gun && npm install
```

## Change the code

1. Edit `gun.js`, `sea.js`, or a file in `lib/`. The folders `src/` and `sea/`, and `gun.min.js`, are generated.
2. Add a test that fails without the change. Regressions go in `test/bug/`.
3. Generate the files again:

   ```bash
   npm run unbuild        # gun.js -> src/ and gun.min.js
   npm run unbuildSea     # sea.js -> sea/
   ```

4. Format what you changed with `npx prettier --write <file>`, and run the tests.

## Tests

| Command | What it covers |
|---|---|
| `npm test` | the engine, in `test/common.js` and the other suites next to it |
| `npm run testsea -- --exit` | encryption, signatures, users |
| `npx mocha --exit test/rad/rad.js` | storage; also `migrate.js` (older formats) and `book.js` |
| `npx mocha --exit test/bug/<file>.js` | one regression file |

Run `rm -rf radata data.json radatatest` between runs: data that is left makes the next run fail. The tests in
browsers and with several relays are described in [test/README.md](../test/README.md).

## Do not run these on your own machine

`lib/service.js`, `lib/restart.js`, `lib/reboot.js` and `lib/tune.sh` belong to a relay on a server. They install a systemd
unit or a cron entry and change system settings. `npm start` uses them. In a test, pass `service: false`, and look at
`crontab -l` afterwards.

## Conventions

- Tabs, single quotes, and the other settings of `.prettierrc.json`.
- Shipped code stays within ES2017 and needs no build step. Files that a page loads with `<script>` keep their top-level
  `var`, because other scripts use them as globals.
- Names say what they hold. The one-letter keys on the wire, on disk and on the chain (`#`, `>`, `_`, `@`, `put`, `get`) are a
  format that other peers and stored data depend on: leave them.
- Every file starts with what it is for and who loads it. Comments explain why, not what.
- An error that is ignored on purpose has a comment that says so.
- Paths in `lib/` and in the root are public. Do not move or rename them.

## Style of the API

`gun.js` has a compatibility section at its end for functions from before 2020. They warn when used. Do not use them in
new code; `lib/utils.js` has the rest of them.
