# Release 1.3.0 (#283)

Follows RELEASING.md, in the shape of the 1.2.0 release (#110).

## Why now

STRUVE (#140) is on `main` but not on npm. The plugin's receptron/GUIChatPluginSpreadsheet#1745 closes once it pins a
release that has it. The release does not wait for #143 (MINIMIZE linear constraints), which is still in review.

## Changes

- `package.json`: version 1.3.0. A minor: new functions (SURVREG, NGRAMS, TFIDF, SCALE, POLYFEATURES,
  SPLINEFEATURES, KFOLD, QUADPROG, PARTIAL.CORREL, CORREL.CI, META.ANALYSIS, STRUVE and others), no export removed or
  changed incompatibly.
- `docs/ChangeLog.md`: the Unreleased section becomes `## 1.3.0`. Entries are added for the user-visible PRs merged
  since v1.2.0 that did not write one: #274, #210, #204, #199, #184, #108, #130, #117 (new), #252, #244, #238, #188,
  #155, #153, #137, #142 (fixed), #192, #186 (docs). #157's entry came in #162.
- No line for the PRs that change only tests or internals, as in 1.2.0: #271, #270, #269, #251, #203, #146,
  #132, #147.

## Not in this release

- `agentcalc-mcp` has no change since `agentcalc-mcp-v0.3.0` and still pins agentcalc 1.1.0. Bumping that pin is a
  separate step, as it was for 1.2.0.

## After merge

1. `git tag v1.3.0 origin/main && git push origin v1.3.0`: the release workflow checks the tag and creates the
   GitHub release from this ChangeLog section.
2. From a clean checkout of the tag: `yarn install --frozen-lockfile`, then
   `npm publish --access public --registry https://registry.npmjs.org/` (`prepublishOnly` builds `dist/`).
3. In the plugin: `yarn add agentcalc@1.3.0 --exact`.

## Check

`yarn tsx scripts/writeReleaseNotes.ts v1.3.0` accepts the section (the release workflow's own check).
