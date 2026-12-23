# feat: CONTROL.CHART and CAPABILITY (#390)

## Goal

Statistical process control as R's qcc computes it: the Shewhart charts (i-mr, xbar-r, xbar-s, p, np, c, u), qcc's EWMA and CUSUM, and the capability indices.

## Design

- `control-chart-math.ts`: pure rules. σ within subgroups as qcc's defaults for X̄ (MR for single values, UWAVE-R up to 25, RMSDF above; UWAVE-SD for xbar-s). Values are framed as differences from the first (only when every value is within a factor of two of it, so each difference is exact) times a power of two, so sums neither drift far from 0 nor overflow; capability indices are taken in the same frame. The grand mean is the mean of subgroup means and EWMA steps as z + λ(x̄ − z). Attribute limits are rate-first with the roots taken apart (no underflow at extreme sizes); np and c centre on the mean count. A statistic within MEDIAN.WEIGHTED's boundary tolerance (relative to the limits' half-width) of a limit lands on it, so decimal ties are not decided by rounding. d2 and d3 are integrated to double precision (sizes 2 to 50) rather than qcc's tables (d2 to three decimals up to 25, d3 to seven up to 50); the R chart past 25 is an engine extension; c4 from log-beta.
- `control-chart.ts`: argument reading. Measurements are a table with a subgroup per row, or a series cut into subgroups of the size given; counts are a series with the sample sizes as subgroup.
- Out of control is qcc's `beyond.limits` only (no run rules). EWMA λ 0.2 and CUSUM slack ½, interval 5 are qcc's defaults and not arguments.
- Equal subgroup sizes only for the measurement charts, and equal sample sizes for np (engine choices; qcc takes unequal ones). A one-sided Cpk is the side given (Minitab), where qcc answers NA.
- Arguments are read in order; the first that fails answers. Counts are whole; p and np sizes whole.

## Verification

- `tests/tools/generate_control_chart_reference.py` reproduces qcc's formulas in numpy (R is not in the toolchain) and integrates d2 and d3 with scipy; `test_controlChartReference.ts` compares the engine and its constant table.
- `test_controlChart.ts`: worked examples and refusals.

## Precision contract

- Values are resolved relative to the largest magnitude, as any double sum resolves them; single values are shown as given. Sums are compensated; constant samples are their value.
- Measurement points are judged in the exact frame; attribute points against their limits as computed (qcc's arithmetic). c4 goes through log-beta for long subgroups.
- A chart that would not fit on a sheet is #NUM! before its spill is built: a header and every group are checked early for every chart but i-mr, whose moving-range part has one row fewer and is checked on the part asked for.
