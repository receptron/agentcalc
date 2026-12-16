# A calculated #N/A in a series reads as a written NA() (#218)

## Problem

`ARIMA`, `ARIMA.FILTER`, `STATESPACE.LEVEL`, `ETS`, `HOLTWINTERS`, `THETA`, `EWM`, `RANKS` and `SHIFT` read `#N/A` in
their series as a missing point, but a series argument whose calculation fails with `#N/A` (`NA()+1`) failed the
function with it instead: `ETS(NA(),"ANN")` is `#VALUE!` and `ETS(NA()+1,"ANN")` was `#N/A`.

## Fix

They read the series through `lineWithMissingArg` (`series-fill.ts`), which #66 added for `FILLNA` and `INTERPOLATE`:
a calculation failing with `#N/A` is one `#N/A` cell, as a written `NA()` is, and each function answers by its own
rules from there, as it does for the written one. A calculation failing with any other error still fails the function.

`CUT`, `QCUT` and `GARCH` also read their series as a line, but they answer an `#N/A` in it rather than reading it as
missing; they keep `cellLineArg`, which lets the failure through, so a formula around them (`DUPLICATED(CUT(NA()+1,2))`)
still sees the failure.

## Tests

- `tests/engine/test_seriesCalculatedNa.ts`: the issue's table, written and calculated alike; `CUT`, `QCUT` and `GARCH`
  still failing inside `DUPLICATED`; another failing error still the answer; and a generated property over the
  functions reading `#N/A` as missing, `FILLNA` and `INTERPOLATE` with them, and their later arguments, valid and not:
  a series failing with `#N/A` answers what `NA()` in its place answers. Rerun with `SERIES_NA_SEED=<seed>`. On main the
  issue's cases and the property fail.
- `tests/engine/test_naFailureAsMissing.ts` (#66) pinned that `SHIFT(NA()+1,1,9)` still answered `#N/A`, #66's scope
  guard; it now pins `9`, the written `NA()` answer. `DUPLICATED`, with its own reader, keeps its pin.
- A differential against main over generated calls (series failing with `#N/A`, and others: written `NA()`, other
  errors, arrays, ranges, text), direct and inside `DUPLICATED`: answers differ only where a function reading `#N/A` as
  missing is given a series failing with `#N/A`.
