# MCD robust covariance (#402)

## Goal

Add `MCD(data, [part], [seed], [support_fraction])`, matching scikit-learn 1.10's `MinCovDet(support_fraction, random_state=seed).fit`.
This is the MCD half of #402's last bullet. The MM method for RLM moved to #462, because its only reference (statsmodels 0.15 RLMDetSMM) has confirmed defects.

## Decisions (Codex consult)

- Reference: sklearn's MinCovDet, not statsmodels' CovDetMCD.
  - sklearn's random FastMCD can be reproduced exactly with the engine's MT19937 and numpy's legacy permutation (the same machinery KFOLD and SAMPLE use).
  - statsmodels 0.15's DetMCD has known small-sample, one-column and determinant-overflow problems that upstream fixed only after 0.15.
- One stream per fit, seed 0 when left out (as KMEANS). The fit follows all of FastMCD's paths: one column, up to 500 rows, over 500 rows below 1500, and from 1500 rows. It also follows the consistency correction and the reweighting.
- Parts: covariance (default), location, distance (√dist_), outliers (squared distance not below chi-square's upper 2.5% point), support.
- Declared deviations:
  - A support whose covariance is singular is #NUM!, where sklearn goes on with a pseudo-inverse.
  - Ties at a support's edge keep the earlier row; numpy's sort order is its own and is platform-dependent.

## Files

- `src/engine/functions/mcd-cstep-math.ts`: concentration steps and candidate selection (pure).
- `src/engine/functions/mcd-math.ts`: fast_mcd paths, correction and reweighting (pure).
- `src/engine/functions/mcd-table-math.ts`: the parts laid out.
- `src/engine/functions/mcd.ts`: the handler.
- `tests/tools/generate_mcd_reference.py`: the sklearn reference generator.
- `tests/engine/fixtures/mcd-reference.json`: the generated fixture.
- `tests/engine/test_mcd.ts`: the tests.
- `docs/functions.md` and `docs/ChangeLog.md`.

## Tests

- The fixture covers each path. Its cases check the raw support (rows tied at the edge excepted), the final support exactly, and the location, covariance and distances to a tolerance.
- One table reaches different supports with seeds 0 and 1, so an implementation that ignored the seed would fail.
- Formula-level tests cover the parts, blank rows, the default seed and the refusals.
