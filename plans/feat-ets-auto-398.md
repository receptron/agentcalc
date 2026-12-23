# feat: ETS.AUTO (#398, part 1)

## Goal

Automatic ETS model selection by an information criterion, as statsforecast's AutoETS. ARIMA.AUTO follows in a
second PR.

## Design

- `ETS.AUTO(values, [period], [horizon], [criterion], [part], [seed])`: the issue's signature plus ETS's part and
  seed, so the chosen model's summary and every model's criteria can be read, and simulated bounds are repeatable.
- Candidates are AutoETS's default component combinations ("ZZZ" without a multiplicative trend), in its order: errors
  A/M, trends N then Ad/A, seasons N/A/M with a period up to 24 (none past it, as AutoETS); never an additive error with
  a multiplicative season; multiplicative parts only over positive values. ETS's own eligibility applies on top (a
  season needs two periods of values); AutoETS's rules for constant and very short series are not followed.
- Each candidate is fitted by the engine's existing ETS fit (statsmodels' ETSModel likelihood, multistart), not by
  statsforecast's own optimiser: the engine's ETS already matches statsmodels, and one ETS family keeps ETS and
  ETS.AUTO consistent (the chosen model's forecast and summary equal ETS's).
- Criteria are statsmodels' (k = parameters + 1, AICc +∞ without degrees of freedom); a non-finite criterion leaves
  the candidate out; ties keep the earlier candidate, as AutoETS replaces only on a strict improvement.

## Ground truth

`tests/tools/generate_ets_auto_reference.py` (statsmodels pinned) fits every candidate with ETSModel and a tight
L-BFGS-B refinement → `tests/engine/fixtures/ets-auto-reference.json`, checked by
`tests/engine/test_etsAutoReference.ts`: the same candidates, each log-likelihood at least statsmodels', and the
same winner where the refined fits leave a clear one. `tests/engine/test_etsAuto.ts`: candidates, ranking, parts
equal to ETS's, refusals.

## Files

- `src/engine/functions/ets-auto-math.ts`; `exponential-smoothing.ts` (handler, registration);
  `ets-forecast-math.ts` (criteria shared as `etsInformation`); tests above; `docs/functions.md`, `docs/ChangeLog.md`.
