# Release 1.3.1

Follows RELEASING.md, in the shape of the 1.3.0 release (#283).

## Why now

Five fixes are on `main` since v1.3.0, all reviewed and merged. The fixes still in review (#284, #275, #291) are
several rounds from done, so they wait for the next release.

## Changes

- `package.json`: version 1.3.1. A patch: fixes only, no new function and no export changed.
- `docs/ChangeLog.md`: the Unreleased section becomes `## 1.3.1`. #267, #289, #276 and #262 wrote their entries;
  #195 did not, so its entry is added here, with two examples checked against v1.3.0 (`#NUM!` there): a
  `BETA.DIST` against 1 − (1 − x)^b rounded, and a `BINOM.DIST` against its Poisson limit.

## Not in this release

- `agentcalc-mcp` has no change since `agentcalc-mcp-v0.3.0`; bumping its pin is a separate step.
- #193 (the beta's side chosen wrongly when x rounds to 1, reached by `BINOM.DIST`) is still open, so the entry
  names one such formula as still `#NUM!` rather than claiming every answer elsewhere is unchanged.

## After merge

1. `git fetch origin`, then check that `origin/main` is this PR's merge commit and that its `package.json` says
   1.3.1 (`git show <merge sha>:package.json`). Only then `git tag v1.3.1 <merge sha> && git push origin v1.3.1`:
   the release workflow checks the tag and creates the GitHub release from this ChangeLog section. A tag on a stale
   `origin/main` would name the 1.3.0 tree and fail the workflow's version check after it is public.
2. From a clean checkout of the tag: `yarn install --frozen-lockfile`, then
   `npm publish --access public --registry https://registry.npmjs.org/` (`prepublishOnly` builds `dist/`).

## Check

`yarn tsx scripts/writeReleaseNotes.ts v1.3.1` accepts the section (the release workflow's own check).
