# feat: CONTROL.CHART and CAPABILITY (#390)

## Goal

Statistical process control as R's qcc computes it: the Shewhart charts (i-mr, xbar-r, xbar-s, p, np, c, u), qcc's EWMA and CUSUM, and the capability indices.

## Design

- `control-chart-math.ts`: pure rules. σ within subgroups as qcc's defaults for X̄ (MR for single values, UWAVE-R up to 25, RMSDF above; UWAVE-SD for xbar-s). The grand mean is the mean of subgroup means and EWMA steps as z + λ(x̄ − z), so alike subgroups sit exactly on the centre. Deviations are scaled before squaring. d2 and d3 are integrated to double precision (sizes 2 to 50) rather than qcc's three-decimal table; c4 from log-gamma.
- `control-chart.ts`: argument reading. Measurements are a table with a subgroup per row, or a series cut into subgroups of the size given; counts are a series with the sample sizes as subgroup.
- Out of control is qcc's `beyond.limits` only (no run rules). EWMA λ 0.2 and CUSUM slack ½, interval 5 are qcc's defaults and not arguments.
- Equal subgroup sizes only for the measurement charts. A one-sided Cpk is the side given (Minitab), where qcc answers NA.
- Arguments are read in order; the first that fails answers. Counts are whole; p and np sizes whole.

## Verification

- `tests/tools/generate_control_chart_reference.py` reproduces qcc's formulas in numpy (R is not in the toolchain) and integrates d2 and d3 with scipy; `test_controlChartReference.ts` compares the engine and its constant table.
- `test_controlChart.ts`: worked examples and refusals.
