# Public API reference: TSDoc, the reached types exported, TypeDoc on GitHub Pages (#2)

The public entries are `agentcalc` (`src/engine/publicApi.ts`) and `agentcalc/custom-functions`
(`src/engine/publicCustomFunctions.ts`). `agentcalc/internal/*` is outside semver and stays out of the site.
1.0.0 is published and the spreadsheet plugin pins it, so every change here is additive. Nothing public is
removed or renamed; the breaking clean-ups are listed in #2 as 2.0.0 proposals.

## Exports

- Every type a published signature reaches is exported from the root as a type-only export. The set is
  closed by TypeDoc's `validation.notExported` and by the API report's "reached and not exported" section:
  TypeDoc inlines an alias written as `(typeof X)[number]` and does not report it, the report does.
- `CellRef`, `SparklineChartType` and `SparklineNumberKey` gain `export` in their own modules, the only
  change outside the entries besides doc comments.
- The constants the union aliases are written from stay unexported: `DATE_GROUPS`, `PIVOT_FUNCTIONS`,
  `SHOW_VALUES_AS`, `SPARKLINE_CHART_TYPES`, `SPARKLINE_COLOR_KEYS` and `SPARKLINE_NUMBER_KEYS`.
  - Exporting them would add runtime values to the 1.x surface just to make a doc link resolve.
  - They are listed in `intentionallyNotExported`, and the aliases' comments name their members.
- `docs/engine.api.md` is regenerated with `yarn api:report`. The diff shows only added names.

## Doc comments

- Every export of both entries, and every property of the published interfaces: what it is or does.
- Functions also get `@param` and `@returns`.
- `@example` on the main entry points: `calculateWorkbook`, `calculateSheet`, `formatNumber`,
  `tokenizeFormula`, `loadCustomFunctions`, `calculateWith`. Each example's stated answer is checked by
  running it.
- Each entry file's header comment carries `@module`, so the site names the modules `agentcalc` and
  `agentcalc/custom-functions` rather than the file names.

## TypeDoc

- `yarn add -D typedoc` (0.28, which supports TypeScript 6.0), `typedoc.json`, and `yarn docs`. The site is
  written to `api-docs/`, which is gitignored.
- Validation: `notExported`, `notDocumented` and `invalidLink` are on, with `treatWarningsAsErrors`. Nothing public may hide from it:
  - `requiredToBeDocumented` adds modules and namespaces;
  - `excludeInternal` and `excludePrivate` are off;
  - `@hidden` and `@ignore` are not modifier tags, so either one is an unknown tag and fails the build.
- The gate is for a forgotten comment or export in an ordinary change. Constructs written to evade it (a comment of tags only, an
  anonymous parameter type, a re-exported third-party type) are left to review, which sees them in the diff and the API report.
- `tests/build/test_docsEntryCoverage.ts` checks `package.json`'s `exports` against `typedoc.json`'s `entryPoints`: each export is
  documented by an entry point or classified as outside the reference with a reason, so a new entry cannot skip `yarn docs`.
  The rule is a pure function, `scripts/docsEntryCoverage.ts`.
- A comment says what a value is and its main behaviour; it does not enumerate every case of how a value is answered.
  - An undocumented export, an unexported reached type, a dangling `{@link}`, or an unknown tag (TypeDoc's
    TSDoc check) fails the build.
  - No separate TSDoc lint is added; TypeDoc's tag check covers the tags used.
- The README is the site's index page.

## CI and Pages

- `ci.yaml` gains a job, "API docs", that runs `yarn docs` on every PR and push.
- `release.yaml` (#4) runs `yarn docs` in its verify job, so a release cannot ship an undocumented export.
- `pages.yaml` builds the site on every push to `main` and deploys it (no manual trigger, so only `main` is ever published):
  - top-level `permissions: contents: read`;
  - `pages: write` and `id-token: write` on the deploy job only;
  - `persist-credentials: false` on the checkout.
- Pages must be enabled in the repository settings (Source: GitHub Actions). That is an admin setting, left
  to a person, not done by the workflow (`configure-pages`' `enablement` is not used).
- The README links the site, at `https://receptron.github.io/agentcalc/`.

## Verification

- Clean install (`rm -rf node_modules && yarn install --frozen-lockfile`), then `yarn docs` with no warning.
- Open the built site and check that the index, both module pages, `calculateWorkbook`, `SheetData` and
  `CalculatedSheet` render and that their type links resolve.
- Break the rule to check the gate catches it: remove a doc comment, unexport a reached type, add a dangling
  link, misspell a tag; `yarn docs` must fail on each.
- The usual checks: format, lint, typecheck, build, tests, `test:dist`.

No npm release: doc comments and type-only exports change nothing at run time.
