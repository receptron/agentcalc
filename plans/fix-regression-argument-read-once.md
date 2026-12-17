# Fix: the regression functions calculate a computed argument more than once (#226, in part)

## Problem

The fits read known_y and known_x as tables, and the readers after the fit read them again: TREND, GROWTH,
OLS.PREDICT, LOGIT.PREDICT and QUANTREG.PREDICT lay out the default new x from known_y and known_x (`defaultNewXs`),
OLS and WLS read known_y again for the covariance's groups (`choiceAt`) and has_header again for it, WLS and GLM read
known_y again to shape the weights or trials (`weightsArg`) and has_header again, GLM read its trials twice to tell a
table from one number, and TREND read new_x to tell one value from a table, then again. A pure argument gives the same
value each time; a volatile one (`RAND()`) could be fitted from one draw and laid out from another within one call, and
the handler did the work more than once.

## Change

- `linest.ts`: `fitGrids` reads known_y and known_x once; `readData`, `defaultNewXs` and the new `newXGrid` take them.
  `trendOverTable` (and `curveAt` under it) takes a new_x table the caller has read already.
- `ols.ts`: `olsData` keeps the grids it read and has_header on what it answers (`OlsData.grids`, `OlsData.hasHeader`);
  `choiceAt` reads them from there.
- `poisson-wls.ts`: `weightsArg` takes known_y and has_header from the fit's data, and a weights table already read.
- `glm.ts`: the trials table read to tell a table from one number is the one the weights are read from.
- `regression.ts`: TREND passes the new_x table it read on to `trendOverTable`.
- `ols-prediction.ts`, `logit.ts`, `robust-regression.ts`: new x through `newXGrid`.

## Scope

- The regression family of #226's table (the `gridArg`, `olsData`, `choiceAt` and `weightsArg` sites), with GLM's
  trials and QUANTREG.PREDICT's new x, which read the same way and the census did not reach.
- The rest of #226 (WILCOXON.TEST, the t-tests, ROLLING, MAD, ROMAN, TRIMRANGE, FIRWIN, LFILTER, FILTFILT) has
  separate readers and stays open there.

## Tests

- `tests/engine/test_regressionArgumentReadOnce.ts`: with a context that records each calculation and each table
  read, every argument of LINEST, LOGEST, TREND, GROWTH, OLS, OLS.RESID, OLS.PREDICT, LOGIT, LOGIT.PREDICT,
  POISSON.REG, WLS, QUANTREG.PREDICT and GLM, written as a calculation, is read once, and the call answers what it
  answers with the argument written plainly. A companion check pins that each call answers a fit, so a single read is
  not an early failure's. The cases that read twice are red before this change.
- Differential run: the old files beside the new ones over generated sheets and formulas for every function above and
  FORECAST.LINEAR (computed and plain arguments, left-out arguments, header rows, short and two-column ranges, text,
  blank and error cells, invalid flags and covariance names): identical answers on every seed run.
