# Release 1.5.0 (#928)

Follows RELEASING.md, in the shape of the 1.4.1 release (#342).

## Why now

The owner asked to bring the open PRs to a close and publish. The cell-chain depth that had dropped below v1.4.1
is back at or past it (#922, #924, #926), so nothing merged since v1.4.1 makes a sheet answer less than it did.

## Changes

- `package.json`: version 1.5.0. A minor: new functions landed (the `New:` and `Added:` entries); `docs/engine.api.md`
  is unchanged since v1.4.1.
- `docs/ChangeLog.md`: the Unreleased entries become `## 1.5.0`, and an empty `## Unreleased` stays above it.

## Not in this release

- PRs still open: #813, #912, #917.
- `agentcalc-mcp` is not released here.

## After merge

1. `git fetch origin`, then take this PR's merge commit (`gh pr view --json mergeCommit`). Check that it is on
   `origin/main` and that its `package.json` says 1.5.0, then tag that sha `v1.5.0` and push the tag.
2. Wait for the release workflow on the tag to succeed. Do not publish before it does.
3. From a clean checkout of the tag: `yarn install --frozen-lockfile`, then
   `npm publish --registry https://registry.npmjs.org/`.
4. `npm view agentcalc version gitHead`: the version is 1.5.0 and `gitHead` is the tagged commit.
5. In the plugin, in a PR: `yarn add agentcalc@1.5.0 --exact`, then its checks.

## Check

`yarn tsx scripts/writeReleaseNotes.ts v1.5.0` accepts the section (the release workflow's own check).
