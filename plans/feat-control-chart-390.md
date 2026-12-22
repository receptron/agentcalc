# feat: CONTROL.CHART and CAPABILITY (#390)

## Goal

Statistical process control as R's qcc computes it: the Shewhart charts (i-mr, xbar-r, xbar-s, p, np, c, u), qcc's EWMA and CUSUM, and the capability indices.

## Design

- `control-chart-math.ts`: pure rules. σ within subgroups as qcc's defaults (UWAVE-R, UWAVE-SD for xbar-s, MR for single values). d2 and d3 are integrated to double precision (sizes 2 to 50) rather than qcc's three-decimal table; c4 from log-gamma.
- `control-chart.ts`: argument reading. Measurements are a table with a subgroup per row, or a series cut into subgroups of the size given; counts are a series with the sample sizes as subgroup.
- Out of control is qcc's `beyond.limits` only (no run rules). EWMA λ 0.2 and CUSUM slack ½, interval 5 are qcc's defaults and not arguments.
- Equal subgroup sizes only for the measurement charts.

## Verification

- `tests/tools/generate_control_chart_reference.py` reproduces qcc's formulas in numpy (R is not in the toolchain) and integrates d2 and d3 with scipy; `test_controlChartReference.ts` compares the engine and its constant table.
- `test_controlChart.ts`: worked examples and refusals.
