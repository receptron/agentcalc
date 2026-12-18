# Release 1.4.0 (#295)

Follows RELEASING.md, in the shape of the 1.3.0 release (#283).

## Why now

#143 (linear constraints in MINIMIZE and MAXIMIZE) is merged, and the plugin waits for a release that has it
(receptron/GUIChatPluginSpreadsheet#1727).

## Changes

- `package.json`: version 1.4.0. A minor: new arguments and a new method on MINIMIZE and MAXIMIZE; no export removed or
  changed incompatibly.
- `docs/ChangeLog.md`: the Unreleased section becomes `## 1.4.0`. #143 wrote no entry, so its two are added here. The
  fixes' entries are the reviewed section of #294 (1.3.1), which is on hold for this release; its last review note,
  the guard on the scaled incomplete beta, is applied.

## Not in this release

- The fixes still in review: #156, #177, #217, #275, #284, #291.
- `agentcalc-mcp` has no change since `agentcalc-mcp-v0.3.0`; bumping its pin is a separate step.

## After merge

1. `git fetch origin`, then check that the commit to tag is on `origin/main` and that its `package.json` says 1.4.0.
   Then tag that commit `v1.4.0` and push the tag: the release workflow creates the GitHub release.
2. From a clean checkout of the tag: `yarn install --frozen-lockfile`, then
   `npm publish --access public --registry https://registry.npmjs.org/` (`prepublishOnly` builds `dist/`).
3. In the plugin: `yarn add agentcalc@1.4.0 --exact`.

## Check

`yarn tsx scripts/writeReleaseNotes.ts v1.4.0` accepts the section (the release workflow's own check).
