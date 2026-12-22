# feat: ARIMA.AUTO (#398, part 2)

## Goal

Automatic ARIMA order selection, as R forecast's `auto.arima` (stepwise, Hyndman and Khandakar's search), with every
candidate fitted by the engine's existing ARIMA (statsmodels' ARIMA likelihood), so ARIMA.AUTO's chosen model equals
`ARIMA` at the chosen orders.

## Design

- `ARIMA.AUTO(values, [period], [horizon], [criterion], [part])`: period (1 or left out: no season), horizon as
  ARIMA's, criterion `"aicc"` (default, as statsforecast's AutoARIMA) / `"aic"` / `"bic"`, part `"forecast"`
  (default) / `"summary"` (the chosen model's forecast-style label, then ARIMA's summary) / `"models"` (every
  candidate in the order fitted: label, log-likelihood, AIC, AICc, BIC).
- d: the fewest differences (at most 2) after which a KPSS test (level, trunc(3√n/13) lags) keeps stationarity at
  0.05, as forecast's `ndiffs`.
- D (with a period, more than two periods of points and a varying series): 1 when the strength of an STL with
  mstl's window passes 0.64, else 0, as forecast's `nsdiffs` "seas" test (at most 1).
- Search: auto.arima's stepwise over p, q ≤ 5 and P, Q ≤ 2 (with a period), bounded and started as auto.arima bounds
  and starts them (a third of the points, short-series start): the four start models with the constant,
  then the null model without it; from the best, the neighbours in auto.arima's order (P/Q singly then together,
  then p/q the same way, then the constant toggled), moving to the first that improves, until none does or the
  model budget (auto.arima's nmodels) is spent; a constant only while d + D ≤ 1. A fit that fails is recorded and
  skipped. Ties keep the earlier model.

## Ground truth

`tests/tools/generate_arima_auto_reference.py` (statsmodels pinned) runs the same stepwise search with statsmodels'
ARIMA fits, kpss and STL → `tests/engine/fixtures/arima-auto-reference.json`, compared by
`tests/engine/test_arimaAutoReference.ts`: the same d and D and the same models visited in order (so the same
winner), each criterion at or below statsmodels' tight optimum (a model not chosen may settle on a worse local
optimum, still above the chosen one's), and the forecast equal to ARIMA's at the chosen orders and to statsmodels'
where both reach one optimum.

## Files

- `src/engine/functions/arima-auto-math.ts` (search, differencing rules), `arima-auto.ts` (handler, registration),
  `arima-table-math.ts` (criteria, AICc added); tests above plus `tests/engine/test_arimaAuto.ts`;
  `docs/functions.md`, `docs/ChangeLog.md`.
