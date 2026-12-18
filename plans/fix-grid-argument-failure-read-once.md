# Fix: a regression reader calculates a failing argument again (#255)

## Problem

`gridArg` (`src/engine/functions/linest.ts`) reads an argument with `getRangeGrid`. For a calculation, `getRangeGrid`
evaluates it; when that throws a `FormulaError` other than `unknown`, `gridArg` calculated the same text again with
`evaluateFormula` to get its error value. A failing calculation was calculated twice, and a volatile one could fail on
the first draw and answer from the second (`LINEST(1/IF(RAND()>0.5,0,1))` answered `0`). Every reader through
`gridArg` takes this path: known_y and known_x of the fits, an explicit new_x, WLS weights, GLM trials, cluster
groups, CURVEFIT's data and initial guess, the penalized fits and the regression diagnostics.

## Change

- The caught failure is answered as its own error value (`spreadsheetError(failure.display)`), as the handler's
  `evaluateFormula` (`failureAsValue`) would have answered it, without calculating again.
- A text naming a missing sheet still goes through the handler's `evaluateFormula`, where `failsWhole` decides
  that the failure escapes; that read is of a reference, not a calculation.
- `unknown` failures and errors that are no `FormulaError` still escape, as before.
- GLM's binomial trials given as one value read them again as a number after `gridArg`; when that one cell is an
  error, it is answered at once, so a failing trials argument is not calculated again.

## Scope

- TREND at one value of new x reads new_x through `gridArg` to tell one value from a table, then again through
  `newXValue`; GLM's one-value trials that do not fail are read again as a number. Both are reads of any calculated
  value, not only a failing one, and are left on #226.
- A flag the evaluator lifts element by element (`LINEST(…,,{TRUE,FALSE})`) calls the function once per element, each
  reading the data again; that is the evaluator's read, #228.

## Tests

- `tests/engine/test_gridArgumentFailure.ts`: a calculation that fails on its first draw and answers on the next is
  answered as the first draw's error, drawn once, and LINEST over it answers as over a plain failing argument;
  unknown and non-formula failures escape; a missing sheet, bare or in brackets, goes through the handler's read.
- Main and this branch were compared through a probe function answering `gridArg`'s own output on generated
  arguments (division by zero, NA(), missing sheets bare and bracketed, unknown names and functions, error literals,
  out-of-range INDEX/OFFSET, INDIRECT, lookups that miss, IF/IFERROR/LET around them), and through the fit functions
  themselves; no difference. A mutant answering a different error, and one without the missing-sheet branch, made
  the probe comparison differ.
