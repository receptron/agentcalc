# Quality

Maintained by [ever-better](https://github.com/isamu/ever-better). Numbers are rendered from
`.ever-better/state.json`; edits outside the notes block are overwritten on the next run.

> **The diagnosis below is stale** — never diagnosed — run `ever-better diagnose --write` first.
> Numbers and file names may describe code that has since moved.

- Phase: **drain**
- Frozen: 2026-12-13T11:28:45.014Z
- Open violations: **137**
- Rules improved since the ceiling: **0**
- Everything is at or below its ceiling.

## Worklist

Top to bottom. An unattended run works this list and nothing else.

- [ ] **P0 diagnose** — not yet run
- [ ] **P1 bootstrap** — nothing missing
- [x] **P2 freeze** — frozen 2026-12-13T11:28:45.014Z
- [ ] **P3 drain** — 137 violations across 1 rules
  - [ ] `max-lines-per-function` — 137 left
- [ ] **P4 tighten** — add the next rule tier, then freeze and drain again
- [ ] **P5 duplication and dead code** — report-only scans; extraction is judgment, not a threshold

## Carried over

Refactors left undone, with the commit each was seen at. Re-check before acting on an old one.

- [ ] noUncheckedIndexedAccess (54 type errors) and exactOptionalPropertyTypes (17) left off; each is a task, enable one at a time  _(2026-12-13, 8ffb0805)_
- [ ] `complexity` — evaluateNamed in src/engine/evaluator.ts is complexity 89; splitting it is its own design task  _(2026-12-13, 7abcaf01)_
- [ ] `max-lines` — calculator.ts openSheet stays over the limit: its closures share one sheet session, so a safe split needs that session made an object first  _(2026-12-14, 0629e3e3)_

## Ratchet

Ceiling is the count at the last freeze. It may fall and must never rise.

| Rule | Ceiling | Now | Change | Status |
| --- | ---: | ---: | ---: | --- |
| `max-lines-per-function` | 137 | 137 | 0 | draining |

## Other counters

| Counter | Ceiling | Now |
| --- | ---: | ---: |
| eslint:warnings | 64 | 63 |

## Outstanding

Nothing outstanding.

## Work log

| Date | Commit | Kind | Rule | What |
| --- | --- | --- | --- | --- |
| 2026-12-14 | 0629e3e3 | deferred | max-lines | calculator.ts openSheet stays over the limit: its closures share one sheet session, so a safe split needs that session made an object first |
| 2026-12-14 | 0629e3e3 | drained | max-lines | split evaluateNamed and the long functions of rangeReading, sheetEvaluation, sheetFinish and sheetSpills into named steps; old and new engines compared side by side over generated workbooks with no mismatch, and each split file broken on purpose was caught |
| 2026-12-13 | c6a0d3be | drained | @typescript-eslint/no-misused-promises | 72 violations in 52 test files, all forEach arrows returning it()/describe(); block bodies by an AST script; 3,016 tests / 185 suites before and after |
| 2026-12-13 | 5e202975 | drained | @typescript-eslint/no-base-to-string | 23 violations, all in tests: String(result) vs an error code became errorCodeOf(result), messages use util.inspect, spectral argText throws on an unwritable fixture argument |
| 2026-12-13 | 7abcaf01 | deferred | complexity | evaluateNamed in src/engine/evaluator.ts is complexity 89; splitting it is its own design task |
| 2026-12-13 | 6410206d | drained | complexity | 3 of 4: getRawValue/readText, partition/skipEqualToPivot, withJavaScriptSyntax/consumedLength; 0 mismatches against the old modules over generated inputs, harness mutation-checked |
| 2026-12-13 | bb13e15b | drained | max-params | 3 violations: geodesic omegaDifference takes the Pair, largeShapeBeta addOrder takes ShapeTerms, runTest's context+tolerance an options object; 0 mismatches over 60k generated inputs per module, test:functions output identical |
| 2026-12-13 | e255f7a4 | drained | max-depth | 2 violations, both in the fixture runner's first-differences scan; moved verbatim into firstDifferences.ts with a test; differential check over generated grids found no mismatch |
| 2026-12-13 | 4e707b68 | drained | @typescript-eslint/consistent-type-definitions | 2 violations, both object shapes in tests; eslint --fix; emitted JS identical |
| 2026-12-13 | 922a9558 | drained | @typescript-eslint/no-floating-promises | 1 violation; describeRecordedCases returned describe()'s promise to a top-level caller that dropped it — now returns void, no behaviour change |
| 2026-12-13 | 8ffb0805 | deferred |  | noUncheckedIndexedAccess (54 type errors) and exactOptionalPropertyTypes (17) left off; each is a task, enable one at a time |
| 2026-12-13 | 8ffb0805 | note |  | Not taken from bootstrap: sonarjs/security/prettier ESLint plugins (installed but never wired into the existing config), codex-review workflow (GitHub-side review bots are not used here), dependabot |
| 2026-12-13 | 8ffb0805 | note | @typescript-eslint/no-floating-promises | node:test describe/it marked safe (allowForKnownSafeCalls): 10201 of 10449 frozen violations were the runner's own promises, not bugs; baseline 249 |

## Notes

<!-- ever-better:notes:start -->
_Anything written between these markers survives a re-render._
<!-- ever-better:notes:end -->
