# feat: FORECAST.SCORE and DM.TEST (#389)

## Goal

Score a forecast on a holdout beyond REGRESSION.SCORE's r2 / mae / rmse / mape, and test whether one forecast
is more accurate than another.

## Design

- `FORECAST.SCORE(actual, forecast, metric, [train], [season], [q])`, utilsforecast `losses` over one series:
  mase, rmsse, smape, wape, pinball (`quantile_loss`), coverage and `winkler_score`. Interval metrics read the
  forecast as two columns (lower, upper), or two rows. q is pinball's quantile or winkler's level as a fraction.
- `DM.TEST(actual, forecast1, forecast2, [h], [loss], [harvey])`, statsmodels 0.15 `diebold_mariano_test` with
  its default lags; harvey is `harvey_adj`. Spills statistic, pvalue and lags beside their names.
- Pairing as REGRESSION.SCORE: by position, a pair with a blank cell left out. A blank training point is a missing
  point (pandas NaN). NaN / infinite references map to #DIV/0!.
- Floating point as the libraries take it: no rescaling, so the engine leaves the number range where they do (an
  infinite score is #NUM!, a NaN #DIV/0!). Earlier rescaling attempts each moved the edge rather than removing it.
- DM's Bartlett sum is taken over windows of L + 1 centred points (Σ Sₖ² / (L + 1)), linear in n for any h, and
  Harvey's factor as √((n − h)(n − h + 1)) / n.

## Files

- `src/engine/functions/forecast-score-math.ts`, `dm-test-math.ts`: the pure rules.
- `src/engine/functions/forecast-evaluation.ts`: arguments and registration.
- `tests/tools/generate_forecast_score_reference.py` → `tests/engine/fixtures/forecast-score-reference.json`,
  checked by `tests/engine/test_forecastScoreReference.ts`; `tests/engine/test_forecastScore.ts` for examples,
  refusals and generated properties.
- `docs/functions.md` (a new section at the end), `docs/ChangeLog.md`.
