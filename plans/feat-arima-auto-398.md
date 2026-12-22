# feat: ARIMA.AUTO (#398, part 2)

## Goal

Automatic ARIMA order selection, as pmdarima's `auto_arima` (stepwise, Hyndman and Khandakar's search), with every
candidate fitted by the engine's existing ARIMA (statsmodels' ARIMA likelihood), so ARIMA.AUTO's chosen model equals
`ARIMA` at the chosen orders.

## Design

- `ARIMA.AUTO(values, [period], [horizon], [criterion], [part])`: period (1 or left out: no season), horizon as
  ARIMA's, criterion `"aicc"` (default, as statsforecast's AutoARIMA) / `"aic"` / `"bic"`, part `"forecast"`
  (default) / `"summary"` (ARIMA's summary of the chosen model, its orders first) / `"models"` (every candidate
  fitted: orders, constant, criterion).
- d: the fewest differences (at most 2) after which a KPSS test (level, pmdarima's lag rule trunc(3√n/13)) keeps
  stationarity at 0.05, as pmdarima's `ndiffs(test="kpss")`.
- D (with a period): 1 when the seasonal strength of the series' STL decomposition is at least 0.64, else 0, as
  forecast's / statsforecast's `nsdiffs` "seas" test (at most 1).
- Search: Hyndman-Khandakar stepwise over p, q ≤ 5 and P, Q ≤ 2 (with a period): the four start models, then each
  neighbour one order up or down (p, q, P, Q, p and q together, P and Q together) and the constant toggled, moving
  to the best neighbour until none improves; a constant only while d + D ≤ 1. A fit that fails is left out.
- Ties keep the earlier model.

## Ground truth

`tests/tools/generate_arima_auto_reference.py` (statsmodels pinned) runs the same stepwise search with statsmodels'
ARIMA fits, kpss and STL → `tests/engine/fixtures/arima-auto-reference.json`, compared by
`tests/engine/test_arimaAutoReference.ts`: the same d and D, the same visited models, each criterion within the fit
tolerance, and the same winner where the criteria leave a clear one.

## Files

- `src/engine/functions/arima-auto-math.ts` (search), `arima-auto.ts` (handler, registration) or in `arima.ts`;
  tests above; `docs/functions.md`, `docs/ChangeLog.md`.
