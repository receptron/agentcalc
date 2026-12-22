# feat: BLANDALTMAN, DEMING and PASSING.BABLOK (#399)

## Goal

Method comparison as clinical laboratories do it: Bland-Altman agreement, and two regressions that allow error in both methods.

## Design

- `method-comparison-math.ts`: pure rules. Bland-Altman as BlandAltmanLeh's bland.altman.stats (1.96 sd limits, t intervals with sd/√n and sd·√(3/n)), from exact moments at a common power-of-two scale. `deming-math.ts`: Deming in closed form for δ = var(y errors)/var(x errors), the line scipy's odr fits, from exact BigInt sums (a left-out fit subtracts its pair exactly), the slope from correctly rounded parts of the exact quadratic by the root that does not cancel (an exactly collinear fit as Sxy/Sxx and its intercept exactly), the intercept exact for that slope; the jackknife over left-out fits taken about the first one's exact coefficients before rounding (a fit not on one line has its slope rounded first), about its first value and normalised; jackknife standard errors over leave-one-out fits; a pair limit. Passing-Bablok per the 1983 paper (not mcr's defaults), a pair limit, halved steps on overflow, the intercept as the median of exact residuals, the −1 exclusion and side judged from exact steps, a central quantile from the density at 0 for a tiny ci, intercept bounds sided by the sign of x: pairwise slopes without 0/0 and −1, vertical pairs ±∞, the median shifted by the count below −1, rank confidence bounds with half-even rounding as R's round.
- `method-comparison.ts`: wrapper; two series through matrixArg (one row or column, one length), the option strictly in range; spills a header and named rows.

## Verification

- `tests/tools/generate_method_comparison_reference.py`: the published formulas written out (R is not installed), both Deming coefficients and convergence checked against scipy.odr; fixture → `test_methodComparisonReference.ts`.
- `test_methodComparison.ts`: worked examples (exact lines at extreme ratios and scales, a hand-computed jackknife, overflowing and tiny spreads), each default and exclusion pinned, refusals and argument order.
