# Refactor: the production duplicates the jscpd scan reports

The duplication scan (`.github/workflows/duplication-scan.yml`, code-scanning category `jscpd`) reports clones whose
most recent instance is in production code. Each is either shared or left with a reason.

## Shared

| clone | now |
|---|---|
| `known.length === terms.length && known.length > 0 ? balancedSum(...)` (three INTEG.TEXT writers) | `sumOfAll` in `symbolic-exact-writer.ts` |
| the per-node memo walk (`mentionsOf`, `steadyNear`, `settledNear`) | `memoizedPerNode` in `symbolic-expression.ts` |
| `smallest` / `largest` (shaped-fits, truncnorm held fit) | exported from `truncnorm-held-fit-math.ts` |
| `pointsArg` (MLP, SVM, TREE, the classifiers) | `predictPointsArg` in `predict-points.ts` |
| ROW/COLUMN and AREAS reading their first argument as a reference | `readFirstNamedReference` in `reference-calls.ts` |
| `widestOf` and the Z/X blocks (IV identification, IV exact scores) | `widestOf`, `instrumentsAndRegressors` in `iv-identification-math.ts` |
| Gray's test's Helmert contrasts | `helmertContrasts` from `multivariate-tests-math.ts` |
| the design-row grouping (GLM rows, saturation, summary tails) | `rowsGroupedBy`, `designRowGroups` in `design-row-groups-math.ts`; summary tails keeps its own key, which reads a missing entry as missing rather than 0 |
| one row of a fraction-free elimination step | `combineWithPivot` in `exact-scores-math.ts` |
| `tokenStarts` (index range ends, range operand values, range chain read-ahead) | exported from `formulaTokens.ts`; `liftDrawHold.ts` keeps its own, which also returns the end |
| literal blanking (`blankedLiterals`, drawingArgument's `blankedWith`) | `blankedLiteralsBy` in `stringLiterals.ts` |
| the bounding rectangle (reference intersections, range chain bounds) | `boundingRectangle` in `excelGrid.ts` |
| the call-back function list (`CALLS_BACK`, functionValues' `KEEPS_EVERY_ARGUMENT`) | `CALLS_BACK` in `callingBack.ts`, which `KEEPS_EVERY_ARGUMENT` spreads |
| a double's exact decimal digits read from its bits | `fifteenDigits.ts` reads them through `dyadicOf` |

## Left, with the reason

- `eslint.config.js` and `mcp/eslint.config.js`: `mcp/` is its own package with its own lockfile and config; sharing the
  imports or the ever-better rule tier would make its config read a file outside the package.
- `callingBack.ts` against `tests/engine/test_chosenRangeChainReaders.ts`: the test pins the list by writing it out, so
  dropping a name fails it. Left for the test-file pass.
- `excelGrid.ts`'s `boundingRectangle` against `tests/engine/test_groupedRangeEndsRead.ts`'s `spanned`: the test's own
  area model. Left for the test-file pass.

## Proof

Every extraction was run beside the code it replaced (copied verbatim, or the pre-change modules) over generated inputs:
a unit harness for the pure helpers and an engine harness comparing whole calculated sheets of generated formulas. Each
edited helper was mutated once to show the harness sees it.
