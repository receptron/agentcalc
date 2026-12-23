# feat: MANNKENDALL.TEST and JONCKHEERE.TEST (#392, part A)

## Goal

The two trend tests of #392: the Mann-Kendall test (with its autocorrelation corrections and seasonal form) and
the Jonckheere-Terpstra test. ECDF, LMOMENTS, BARNARD.TEST and BOSCHLOO.TEST follow in a second PR.

## Design

- `MANNKENDALL.TEST(values, [variant], [alpha], [period])`, pymannkendall 1.4.3: `original_test`,
  `hamed_rao_modification_test`, `yue_wang_modification_test` (lag left at its default, every lag) and
  `seasonal_test(period)`. Spills pymannkendall's result fields beside their names.
- `JONCKHEERE.TEST(values, groups, [alternative])`, statsmodels 0.15 `jonckheere_terpstra`: groups from labels in
  SORT's order; spills statistic, pvalue, zstat, mean_null, var_null, tau.
- Missing points are skipped as pymannkendall skips NaN; Sen's slope keeps positions.
- Every pair is compared, so both cap the points; a statistic that is not finite is #DIV/0!.

## Ground truth

`tests/tools/generate_trend_tests_reference.py` (pymannkendall, statsmodels pinned) →
`tests/engine/fixtures/trend-tests-reference.json`, checked by `tests/engine/test_trendTestsReference.ts`.

## Files

- `src/engine/functions/mann-kendall-math.ts`, `jonckheere-math.ts`, `trend-tests.ts`;
  `tests/engine/test_trendTests.ts`; `docs/functions.md` (new section at the end), `docs/ChangeLog.md`.
