# feat: LTTB (#402, first bullet)

## Goal

Downsample a long series for charting while keeping its visual shape, as DuckDB's `lttb` aggregate does.

## Design

- `lttb-math.ts`: pure LTTB over points ordered by x: first and last kept; n − 2 buckets with floor edges from a width rounded to a double first, as DuckDB; per bucket the largest triangle with the previous kept point and the next bucket's average, its area halved after the determinant as DuckDB, first on a tie, a NaN area never winning (near ties can differ from a DuckDB build that fuses multiplications); the kept points appended once, so the work is linear.
- `lttb.ts`: wrapper; x and y through `seriesArg`, one length; x ascending, n a whole number ≥ 2 (DuckDB refuses n below 2 and a non-integer n), else `#NUM!`; spills x, y rows.

## Verification

- `tests/tools/generate_lttb_reference.py`: DuckDB 2.0.1 `lttb(x, y, n ORDER BY x, i)` over seeded series with repeated x, and fixed series for n = 2, n past the length and overflowing areas and averages → `test_lttbReference.ts`.
- `test_lttb.ts`: worked examples, refusals, a row beside a column and the argument order.

This PR covers only the LTTB bullet of #402; the other bullets are separate PRs.
