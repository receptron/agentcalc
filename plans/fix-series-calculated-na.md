# A calculated #N/A in a series reads as a written NA() (#218)

## Problem

`ARIMA`, `ARIMA.FILTER`, `STATESPACE.LEVEL`, `ETS`, `HOLTWINTERS`, `THETA`, `EWM`, `RANKS` and `SHIFT` read `#N/A` in
their series as a missing point, but a series argument whose calculation fails with `#N/A` (`NA()+1`) ended the
function before its other arguments were read: `ETS(NA(),"ANN")` is `#VALUE!` and `ETS(NA()+1,"ANN")` was `#N/A`.

## Fix

`cellLineArg` (`series-fill.ts`), which every one of them reads the series through (with `CUT`, `QCUT` and `GARCH`),
reads such a failure as one `#N/A` cell through `naFailureAsMissing`, as a written `NA()` is read. #66's
`lineWithMissingArg` did exactly this for `FILLNA` and `INTERPOLATE`; it is now `cellLineArg` itself. A calculation
failing with any other error is still rethrown and is still the answer.

`CUT`, `QCUT` and `GARCH` answer `#N/A` for a written `NA()` already, so for them nothing changes but the route.

## Tests

- `tests/engine/test_seriesCalculatedNa.ts`: the issue's table, written and calculated alike; another failing error
  still answers itself; and a generated property over every `cellLineArg` function and their later arguments,
  valid and not: a series failing with `#N/A` answers what `NA()` in its place answers. Rerun with
  `SERIES_NA_SEED=<seed>`. On main the issue's cases and the property fail.
- A differential against main over generated calls (series failing with `#N/A`, and other series: written `NA()`, other
  errors, arrays, ranges, text): answers differ only where the series fails with `#N/A`.
- `tests/engine/test_naFailureAsMissing.ts` (#66) pinned that `SHIFT(NA()+1,1,9)` still answered `#N/A`, #66's scope
  guard; it now pins `9`, the written `NA()` answer. `DUPLICATED`, with its own reader, keeps its pin.
