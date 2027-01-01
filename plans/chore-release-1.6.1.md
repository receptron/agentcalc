# Release 1.6.1

Follows RELEASING.md, in the shape of the 1.6.0 release (#1057).

## Why now

#979's two stages (#1058, #1059) merged after v1.6.0 was tagged. 1.6.0 is not yet on npm, so 1.6.1 carries them.

## Changes

- `package.json`: version 1.6.1. A patch: a fix brings answers closer to the LET form and Excel, and a refactor
  leaves answers unchanged. `docs/engine.api.md` is unchanged since v1.6.0.
- `docs/ChangeLog.md`: the Unreleased entries become `## 1.6.1`, and an empty `## Unreleased` stays above it.

## Not in this release

- `agentcalc-mcp` is not released here.

## After merge

1. `git fetch origin`, then take this PR's merge commit. Check it is on `origin/main` and its `package.json` says
   1.6.1, then tag that sha `v1.6.1` and push the tag.
2. Wait for the release workflow on the tag to succeed. Do not publish before it does.
3. From a clean checkout of the tag: `yarn install --frozen-lockfile`, then
   `npm publish --registry https://registry.npmjs.org/`.
4. `npm view agentcalc version gitHead`: the version is 1.6.1 and `gitHead` is the tagged commit.

## Check

`yarn tsx scripts/writeReleaseNotes.ts v1.6.1` accepts the section (the release workflow's own check).
