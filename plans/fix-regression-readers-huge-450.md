# fix: the regression and econometric readers on a reference too large to lay out (part of #450)

## Problem

The fits read known_y, known_x, new x, weights, trials, groups and treatment through `gridRead` / `cellGrid`, which lay
a reference out whole. On a reference of billions of places, such as `S!A1:XFD262144` on a nearly empty sheet, laying
it out throws (`Invalid array length` in `rangeReading.ts`) and the cell answers `#ERROR!`: `OLS`, `LINEST`, `TREND`,
`LOGIT`, `GLM`, `CURVEFIT`, `LASSO`, `TREATMENT.EFFECT`, `DID`, `PANELOLS`, `IV2SLS` and the rest, in either position.

## Rule (settled with Codex before coding)

A sole reference past `isTooLargeToLayOut` is kept as its actual size (or, for the econometric columns, its stored
cells). Each reader keeps its argument order, flag checks, orientation, header exclusion, shape checks and error-cell
semantics, and performs the checks that come before it would need the numbers. Where the reader requires a line, such
a reference fails that shape requirement. Where it would next require a dense numeric table, it answers `#NUM!`, the
layout cap, instead of inspecting blanks or building the table. Ordinary-sized inputs keep their answers.

## Change

- `table-args.ts`: `referenceSize` gives a grid reference's written size; `cellGridUnlessOversized` uses it.
- `linest.ts`: `gridReadUnlessOversized` resolves an argument once and keeps it as its size when it is too large, else
  its `GridRead`; `tableRead` is its table; `fitTablesOf` and `laidOutFit` lay out known_y and known_x: an oversized known_y is `#NUM!`; an oversized known_x answers known_y's
  number errors, then the shape check (`xLayout`, `#REF!` where neither orientation fits), then `#NUM!`
  (`oversizedXError` in `linest-math.ts`, with `withoutHeaderSize` in `ols-math.ts` for a header row or column).
  `fitGrids` returns an error, so every caller checks it. New x past the cap is `#NUM!`; TREND reads new x once.
- `ols.ts`, `regression.ts`, `regression-diagnostics.ts`, `penalized-regression.ts`, `curvefit.ts`,
  `treatment-effect.ts`: route through those. VIF's table is `#NUM!`; treatment is `#N/A` (never known_y's height).
- `poisson-wls.ts` (weights), `glm.ts` (trials), `robust-covariance-args.ts` (groups): an oversized table is never
  one column as tall as y, so each answers its existing shape error (`#REF!`, `#REF!`, `#N/A`).
- `econometrics.ts`: y past the cap is `#VALUE!` (not a line); a column block compares its height in y's orientation
  (`#N/A` on mismatch), then answers its first stored error below the header (`firstErrorPast` in
  `oversizedBlock.ts`, read column by column where y is a row), then `#NUM!` (`#VALUE!` for DID's treated, post and
  event_time, which must be one column); a label column is `#N/A` or `#VALUE!`.

## Left out

- A computed argument that answers such a reference (`IF(RAND()>-1,S!A1:XFD262144,1)`).
- A sheet storing more cells than the cap, whose range read is then dense: the calculation runs out of memory before
  any reader, whatever the formula.
- `pointsArg`'s logical-length check and the other dense readers (`cellGrid`'s remaining callers, CURVEFIT's start
  values, the series groups, grid interpolation, `tableReadServed`): listed on #450, which stays open.

## Verification

- `tests/engine/test_regressionReadersOversized.ts`: the formulas the design settled, the fits sharing each reader in both positions,
  the other argument positions, tall sheets just past the cap (header, error cells, y as a row), and generated
  properties for `oversizedXError`, `withoutHeaderSize` and `firstErrorPast` against their dense counterparts, each
  reader's earlier flag and shape errors beside the cap, and TREND's chosen new x answering as main with no extra draw. The
  formula tests answer `#ERROR!` on main.
- A throwaway differential of main and this branch over generated small sheets and every changed function, run with
  `yarn -s tsx <harness> <main tree> <branch tree> <seed> <count>`, found no differing answer.
