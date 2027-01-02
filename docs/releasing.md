# Releasing

A release is made by hand. There is no workflow that tests or publishes: GitHub Actions is off on this fork, and the
workflow file that could publish to npm on a tag was removed on 2 January 2027, so that turning Actions on by
accident cannot publish anything. The last version of it is in the history: `git show c2800d53:.github/workflows/ci.yml`.

The name `gun` on npm belongs to the original project, so a fork has to choose its own name before it publishes.

Steps:

1. Run all tests, and the browser and PANIC tests of [test/README.md](../test/README.md).
2. Run `npm run unbuild` and `npm run unbuildSea`, and commit the result.
3. Set the version in `package.json`, and move "Unreleased" in `CHANGELOG.md` under it. The tag must match the version.
4. Tag it:

   ```bash
   git tag v0.2020.1250
   git push fork v0.2020.1250
   ```
5. Make the release on GitHub from the tag, and publish to npm by hand (`npm publish`) under the fork's own name.
