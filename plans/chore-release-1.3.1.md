# Release 1.3.1

Follows RELEASING.md, in the shape of the 1.3.0 release (#283).

## Why now

Five fixes are on `main` since v1.3.0, all reviewed and merged. The fixes still in review (#284, #275, #291) are
several rounds from done, so they wait for the next release.

## Changes

- `package.json`: version 1.3.1. A patch: fixes only, no new function and no export changed.
- `docs/ChangeLog.md`: the Unreleased section becomes `## 1.3.1`. #267, #289, #276 and #262 wrote their entries;
  #195 did not, so its entry is added here, with an example checked against v1.3.0 (`#NUM!` there) and the exact
  value 1 − e^(−10).

## Not in this release

- `agentcalc-mcp` has no change since `agentcalc-mcp-v0.3.0`; bumping its pin is a separate step.
- #193 (the beta's side chosen wrongly when x rounds to 1, reached by `BINOM.DIST`) is still open, so the entry
  names `BETA.DIST` only.

## After merge

1. `git tag v1.3.1 origin/main && git push origin v1.3.1`: the release workflow checks the tag and creates the
   GitHub release from this ChangeLog section.
2. From a clean checkout of the tag: `yarn install --frozen-lockfile`, then
   `npm publish --access public --registry https://registry.npmjs.org/` (`prepublishOnly` builds `dist/`).

## Check

`yarn tsx scripts/writeReleaseNotes.ts v1.3.1` accepts the section (the release workflow's own check).
