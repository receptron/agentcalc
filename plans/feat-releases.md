# Releases: a tag-triggered GitHub release, RELEASING.md, library metadata (#4)

agentcalc is published by hand. This makes each release traceable and checked, and keeps the publish manual.

## v1.0.0

- 1.0.0's `gitHead` on npm is 2200b1e9. The `v1.0.0` tag and its GitHub release were created there by hand,
  with the 1.0.0 ChangeLog section and the npm link.

## Release workflow (`.github/workflows/release.yaml`)

- Triggered by a `v*` tag push. Three jobs:
  - **verify**: the tagged commit is on `main`; `scripts/writeReleaseNotes.ts` fails unless the tag is `v` +
    `package.json`'s version and `docs/ChangeLog.md` has that version's section; typecheck, lint, format.
  - **test**: the engine suite in shards and the script suites, on Linux. The cross-OS matrix already ran on `main`.
  - **release**: build, `test:dist`, `npm pack`, then `gh release create --verify-tag` with the notes and the tarball.
- `permissions: contents: read` at the top, `contents: write` on the release job only; `persist-credentials: false`
  on every checkout.
- **No npm publish**: no token, no trusted publishing. Trusted publishing is proposed in #4 for the maintainer.
- The API docs step (`yarn docs`, #2) is added to the verify job by whichever of the two PRs merges second.

## Release notes

- `scripts/releaseNotes.ts` is pure: a version's ChangeLog section (exact heading match, so `1.0.1` never reads
  `1.0.10`), copied word for word, with the npm link appended.
- Links are not rewritten. Markdown has too many link forms to rewrite safely (titles, angle brackets, nested
  parentheses, reference definitions). Instead, `relativeLinkTargets` lists every target that is not an absolute
  URL or an anchor, erring on the strict side, and the release fails on any of them.
- `scripts/writeReleaseNotes.ts` reads `package.json` and the ChangeLog, and prints the notes or fails.
- Tested in `tests/build/test_releaseNotes.ts`, normal and abnormal inputs.

## RELEASING.md

Bump, ChangeLog, PR, merge, tag, the publish command (`npm publish --registry https://registry.npmjs.org/` from a
clean checkout of the tag), and the plugin's exact pin bump.

## Metadata

- `description`, `keywords`, `repository`, `bugs` and `engines` are already set.
- `homepage` moves from the README to the API reference site (#2).
- **`sideEffects` is not set.** The function registry fills itself by side-effect imports
  (`functions/index.ts`). Measured with esbuild on the packed package: with `"sideEffects": false` a bundled
  consumer registers no function and `=SUM(A1:B1)` answers `#NAME?`; with the field absent it matches the
  unbundled run. A list of the side-effect modules could work, but nothing here can show such a list is
  complete, so the field stays absent, which bundlers read as "may have side effects".

## README

- Quick start: install, a workbook, one sheet (`calculateSheet`), custom functions. Each snippet is run against
  the packed package.
- The semver policy is the existing Stability section. A Releases section links the GitHub releases and RELEASING.md.

## Verification

- Unit tests for the notes; the script end to end on a fixture ChangeLog; a mismatched tag, a missing section and
  a relative link must fail.
- actionlint on the workflow.
- `npm pack --dry-run`, the consumer smoke test (`test:dist`), and the README snippets run against the tarball.
- The usual checks: format, lint, typecheck, build, tests.
