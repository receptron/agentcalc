# feat: CONFORMAL.INTERVAL and CONFORMAL.SET (#394)

## Goal

Split conformal prediction in the sheet: calibrate any model's predictions on held-out data and spill intervals (regression) or class sets (classification) with a 1 − α coverage guarantee (in exact arithmetic) when the calibration rows were held out from fitting and are exchangeable with the new ones, as MAPIE 1.6 computes them for a prefit model.

## Design

- `conformal-math.ts`: pure rules. The threshold is the ⌈(1 − α)(n + 1)⌉-th smallest score, undefined past n (MAPIE's `ceil(alpha_ref·(n + 1))/n` quantile with method "lower" picks the same score). Split: scores |y − ŷ|. CQR: lower − y and y − upper thresholded separately at α/2 by default, max of the two at α when symmetric (MAPIE halves α only for the non-symmetric correction). LAC sets: 1 − p(true class), a class admitted when 1 − p − threshold ≤ 1E-8 as MAPIE allows.
- `conformal.ts`: wrapper; tables through matrixArg, each argument checked as soon as what it depends on is known (row counts at once, widths once the method is read). MAPIE's refusals are `#NUM!`: n below 1/α or 1/(1 − α) (`_check_alpha_and_n_samples`, at α/2 too for the default CQR), and a row of probabilities not summing to 1 within 1e-5 (`check_proba_normalized`). Split predictions are one column.
- No model fitting in the sheet: the user's model makes the predictions; prefit is the only mode.

## Verification

- `tests/tools/generate_conformal_reference.py` drives MAPIE 1.6.0 itself through lookup estimators that answer the drawn predictions, so MAPIE sees exactly what the engine is given, plus small calibration sets and unnormalised rows recorded as refused where MAPIE raises; fixture → `test_conformalReference.ts`.
- `test_conformal.ts`: hand-worked thresholds, α/2 versus symmetric CQR, sets, refusals and argument order.
