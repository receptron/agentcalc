# Release 1.6.0

Follows RELEASING.md, in the shape of the 1.5.0 release (#929).

## Why now

The owner asked for a release once the issue backlog was brought down. Fixes, speed-ups and refactors have
landed since v1.5.0.

## Changes

- `package.json`: version 1.6.0. The owner chose a minor: many answers change (fixes brought closer to the LET
  form, the written reference or the reference values), and several calls answer at once where they ran without
  answering. `docs/engine.api.md` is unchanged since v1.5.0.
- `docs/ChangeLog.md`: the Unreleased entries become `## 1.6.0`, and an empty `## Unreleased` stays above it.

## Not in this release

- `agentcalc-mcp` is not released here.
- #979 (the one-cell array lift) is still being redesigned.

## After merge

1. `git fetch origin`, then take this PR's merge commit (`gh pr view --json mergeCommit`). Check that it is on
   `origin/main` and that its `package.json` says 1.6.0, then tag that sha `v1.6.0` and push the tag.
2. Wait for the release workflow on the tag to succeed. Do not publish before it does.
3. From a clean checkout of the tag: `yarn install --frozen-lockfile`, then
   `npm publish --registry https://registry.npmjs.org/`.
4. `npm view agentcalc version gitHead`: the version is 1.6.0 and `gitHead` is the tagged commit.

## Check

`yarn tsx scripts/writeReleaseNotes.ts v1.6.0` accepts the section (the release workflow's own check).
