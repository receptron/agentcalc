# Competing risks: CUMINC and GRAY.TEST (#397)

## Goal

Add `CUMINC(durations, event_type, [cause], [groups], [has_header])`, the Aalen-Johansen cumulative incidence of one cause with
its variance and 95% interval, and `GRAY.TEST(durations, event_type, groups, [cause], [has_header])`, Gray's test that the
cause's cumulative incidence is the same in every group.

## Decisions (Codex consult)

- event_type: 0 censored, a whole number from 1 a cause; TRUE and FALSE read as 1 and 0. cause defaults to 1. Anything else is
  `#VALUE!`. Durations, blanks, has_header and groups are read as RMST reads them.
- CUMINC spills `time`, `at_risk`, `events`, `competing`, `cumulative_incidence`, `variance`, `lower_95`, `upper_95`, a row per
  time with an event of any cause; with groups a leading `group` column, groups in order of first appearance.
- Estimate: exact Aalen-Johansen, tied events of different causes taken together. lifelines jitters such ties at random;
  scikit-survival and R cmprsk take them together, as here.
- Variance: lifelines' (Dinse and Larson's approximation, scikit-survival's `var_type="Dinse_Approx"`), interval lifelines'
  log(-log) one. Not cmprsk's variance and not scikit-survival's default Aalen variance.
- Interval cells where F is 0 or 1 are `#DIV/0!`. Where everyone at risk has an event, the Greenwood term that diverges is
  multiplied by zero; it is left out, so the variance stays finite where lifelines and scikit-survival have NaN.
- GRAY.TEST spills `chisq`, `pvalue`, `df` for the given cause, as cmprsk's `cuminc(...)$Tests` (rho = 0, no strata), ties
  corrected as cmprsk corrects them. Fewer than two groups, or a singular covariance, is `#DIV/0!`.

## References

- `tests/tools/generate_cuminc_reference.py`: scikit-survival (Dinse_Approx, log-log) for every case, lifelines on the
  tie-free ones, and R cmprsk (est, Gray's test) through `Rscript` when it is installed; cmprsk's values are stored in the
  fixture so the tests need neither R nor Python.

## Files

- `src/engine/functions/competing-risks-math.ts`: risk steps with cause and competing counts (pure).
- `src/engine/functions/cuminc-math.ts`: the estimate, variance and interval (pure).
- `src/engine/functions/gray-test-math.ts`: Gray's score and covariance (pure).
- `src/engine/functions/competing-risks.ts`: the handlers and the tables.
- tests, fixture, `docs/functions.md`, `docs/ChangeLog.md`, `docs/engine.api.md` if it moves.
