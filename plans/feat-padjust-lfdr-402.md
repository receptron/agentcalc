# feat: PADJUST's local FDR (#402, fourth bullet)

## Goal

`PADJUST(p_values, "lfdr", [null_proportion])`: each p-value's local false discovery rate, as statsmodels 0.15's `local_fdr_correction(pvals, null_proportion).lfdr`.

## Design (settled with a Codex consult)

- Follows `local_fdr_correction`, which the issue names and which takes p-values, PADJUST's input. The z-score `local_fdr` (histogram + Poisson GLM) needs another input domain and is not part of this PR.
- `local-fdr-math.ts` (pure): the Grenander slope of each distinct positive p-value, by pooling adjacent stretches (count, width) until the slopes fall, as scipy's PAVA fits statsmodels' decreasing isotonic regression; lfdr = min(1, π₀ · n · width / count). Slopes are compared crosswise so a tiny width cannot overflow one.
- Names `"lfdr"` and `"local_fdr"`, in any case. The tail FDR statsmodels also returns is not exposed.
- The third argument is π₀ for this method: 1 when left out, `#NUM!` outside (0, 1]. min(1, π₀/f) cannot be recovered from the π₀ = 1 answer.
- A p-value of 0 (statsmodels refuses it): answers 0, the limit from above, and counts in n; only positive p-values enter the fit.
- lfdr is formed as (larger of π₀ and width) · n/count · (smaller), so only the last product can fall below the normal doubles; then raised to the running maximum over the stretches, since rounding two nearly equal slopes can still reverse them by a unit (Codex found such cases at ordinary and subnormal values).
- The post-hoc tests' adjustment names (`ADJUST_METHOD_NAMES`) do not take it: a local FDR is not an adjusted p-value.

## Verification

- `tests/tools/generate_padjust_reference.py`: a third seeded run of `"lfdr"` cases against statsmodels → `padjust-reference.json`, checked by `test_padjust.ts`.
- `test_padjustLocalFdr.ts`: known statsmodels answers, the arguments both ways, and generated p-values against the min-max form of the Grenander slope, π₀ scaling and the zero limit.

This PR covers only the local-FDR bullet of #402.
