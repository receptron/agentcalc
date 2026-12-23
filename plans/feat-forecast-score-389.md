# feat: FORECAST.SCORE and DM.TEST (#389)

## Goal

Score a forecast on a holdout beyond REGRESSION.SCORE's r2 / mae / rmse / mape, and test whether one forecast
is more accurate than another.

## Design

- `FORECAST.SCORE(actual, forecast, metric, [train], [season], [q])`, utilsforecast `losses` over one series:
  mase, rmsse, smape, wape, pinball (`quantile_loss`), coverage and `winkler_score`. Interval metrics read the
  forecast as two columns (lower, upper), or two rows. q is pinball's quantile or winkler's level as a fraction.
- `DM.TEST(actual, forecast1, forecast2, [h], [loss], [harvey])`, statsmodels 0.15 `diebold_mariano_test` with
  its default lags; harvey is `harvey_adj`. Spills statistic, pvalue and lags beside their names. h is capped at
  the number of pairs (#NUM! past it): beyond the sample statsmodels' answer is the mean's rounding, amplified.
- Pairing as REGRESSION.SCORE: by position, a pair with a blank cell left out. A blank training point is a missing
  point (pandas NaN).
- Scores and DM losses are formed in floating point as the libraries form them, with no rescaling: the engine
  leaves the number range where they do. A NaN score is #DIV/0!, an infinite one #NUM!; a DM loss that is not
  finite is #DIV/0!. NaN rows are skipped in means and sums, as pandas' skipna. Sums are plain running sums: where
  pandas' own reduction order turns an overflowing sum into NaN rather than infinity, the error code can differ
  (accepted; it only arises once a sum has already left the number range).
- DM's variance is the engine's own: the Bartlett sum over windows of L + 1 centred points (Σ Sₖ² / (L + 1)),
  linear in n (windows holding every value counted, not listed), the mean summed with compensation,
  and the differential divided by one power of two first, so the statistic is scale-free even where statsmodels'
  own sums overflow or underflow. Harvey's
  factor is √((n − h)(n − h + 1)) / n.

## Files

- `src/engine/functions/forecast-score-math.ts`, `dm-test-math.ts`: the pure rules.
- `src/engine/functions/forecast-evaluation.ts`: arguments and registration.
- `tests/tools/generate_forecast_score_reference.py` → `tests/engine/fixtures/forecast-score-reference.json`,
  checked by `tests/engine/test_forecastScoreReference.ts`; `tests/engine/test_forecastScore.ts` for examples,
  refusals and generated properties.
- `docs/functions.md` (a new section at the end), `docs/ChangeLog.md`.
