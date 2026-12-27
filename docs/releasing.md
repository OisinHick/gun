# Releasing

`.github/workflows/ci.yml` runs the tests on every push and pull request. A tag that starts with `v` also:

- creates a GitHub release, and
- publishes the package to npm. This needs the secret `NPM_AUTH_TOKEN`, and the right to publish under the name in
  `package.json`. The name `gun` belongs to the original project, so a fork has to choose its own name first.

Steps:

1. Run all tests, and the browser and PANIC tests of [test/README.md](../test/README.md).
2. Run `npm run unbuild` and `npm run unbuildSea`, and commit the result.
3. Set the version in `package.json`, and move "Unreleased" in `CHANGELOG.md` under it. The tag must match the version.
4. Tag it:

   ```bash
   git tag v0.2020.1250
   git push fork v0.2020.1250
   ```
