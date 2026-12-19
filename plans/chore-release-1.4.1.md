# Release 1.4.1 (#341)

Follows RELEASING.md, in the shape of the 1.4.0 release (#295).

## Why now

The fixes merged since v1.4.0 are complete, each reviewed, and none is waiting on another.

## Changes

- `package.json`: version 1.4.1. A patch: `docs/engine.api.md` is unchanged since v1.4.0 and no feature landed.
- `docs/ChangeLog.md`: the Unreleased entries become `## 1.4.1`, and an empty `## Unreleased` stays above it.

## Not in this release

- Fixes still in review: #156, #177, #217, #308.
- `agentcalc-mcp` is not released here.

## After merge

1. `git fetch origin`, then take this PR's merge commit (`gh pr view --json mergeCommit`). Check that it is on
   `origin/main` and that its `package.json` says 1.4.1, then tag that sha `v1.4.1` and push the tag.
2. Wait for the release workflow on the tag to succeed. Do not publish before it does.
3. From a clean checkout of the tag: `yarn install --frozen-lockfile`, then
   `npm publish --access public --registry https://registry.npmjs.org/`.
4. `npm view agentcalc version gitHead`: the version is 1.4.1 and `gitHead` is the tagged commit.
5. In the plugin, in a PR: `yarn add agentcalc@1.4.1 --exact`, then its checks.

## Check

`yarn tsx scripts/writeReleaseNotes.ts v1.4.1` accepts the section (the release workflow's own check).
