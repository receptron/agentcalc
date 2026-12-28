# Releasing agentcalc

A release is a version bump merged to `main`, a `vX.Y.Z` tag, and a manual `npm publish`. The tag starts
`.github/workflows/release.yaml`, which checks the release and creates its GitHub release. The workflow does not
publish to npm.

## 1. Bump and write the ChangeLog, in a PR

1. Choose the version by [semantic versioning](README.md#stability). Only `agentcalc` and
   `agentcalc/custom-functions` count; `agentcalc/internal/*` does not.
   - A removed or incompatibly changed export, or a change to `docs/engine.api.md` that is not an addition, is a major.
   - A new export or function is a minor.
   - A fix, including an answer brought closer to Excel's, is a patch.
2. Set `version` in `package.json`.
3. Add a `## X.Y.Z` section at the top of `docs/ChangeLog.md`. The release notes are this section, so write it
   for the people who use the package. Write every link inline, as an absolute URL: the release page cannot
   resolve a relative one or a reference defined elsewhere, so the release workflow fails on either.
4. Open a PR, and merge it when CI is green.

## 2. Tag the merge commit

```sh
git fetch origin
git tag vX.Y.Z origin/main
git push origin vX.Y.Z
```

The release workflow then:

- fails unless the tag is `v` + `package.json`'s version, the commit is on `main`, and the ChangeLog has the section;
- runs typecheck, lint, format, the API docs (`yarn docs`) and the test suites;
- builds, runs `test:dist`, and `npm pack`s;
- creates the GitHub release, with the ChangeLog section, the npm link, and the tarball attached.

GitHub refuses a release body over 125,000 characters. When the section would pass the budget kept below that
(`RELEASE_NOTES_BUDGET` in `scripts/releaseNotes.ts`), the release gets the entries from the top that fit, a link to
the full section in `docs/ChangeLog.md` at the tag, and the npm link.

To check the notes before tagging: `yarn -s tsx scripts/writeReleaseNotes.ts vX.Y.Z`. It says on stderr when the
section is over the budget and the notes are shortened; it still exits 0.

## 3. Publish to npm (by hand)

From a clean checkout of the tag:

```sh
git checkout vX.Y.Z
yarn install --frozen-lockfile
npm publish --registry https://registry.npmjs.org/
```

`prepublishOnly` builds `dist/` first. npm asks for the one-time password. Pass `--registry` explicitly: a shell
that has run `yarn` scripts may have `npm_config_registry` pointed at Yarn's registry, and the publish then fails
with `ENEEDAUTH`.

Check it with `npm view agentcalc version gitHead`: the version is the new one, and `gitHead` is the tagged commit.

## 4. Bump the plugin's pin

`@gui-chat-plugin/spreadsheet` ([receptron/GUIChatPluginSpreadsheet](https://github.com/receptron/GUIChatPluginSpreadsheet))
pins an exact version, because it imports `agentcalc/internal/*`, which can change in any release. In a PR there:

```sh
yarn add agentcalc@X.Y.Z --exact
```

Then run its checks. A change in `agentcalc/internal/*` shows up there as a type error or a failing test.
