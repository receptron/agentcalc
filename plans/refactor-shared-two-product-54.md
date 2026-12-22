# Refactor: one Dekker error-free product across the engine (#54)

## Problem

Four modules carried a private copy of Dekker's error-free product beside the one in `double-double-math.ts`:
`changepoint-cost-math.ts` (`lowHalf` / `productError`), `exact-residual-math.ts` (`halves` / `dekkerProduct`),
`lambert-w-math.ts` (`exactProduct`) and `normal-cdf-series-math.ts` (`productError`). `exactLambda.ts`, named in the
issue, already imports `twoProduct`.

## Change

- `double-double-math.ts` exports `productError(p, q, product)`, the error alone for a product already formed (the
  pair-free form the cost and series loops use), and `twoProduct` is built on it.
- The four modules import `twoProduct` or `productError` and lose their splitter and copy.
- No guard, limit or scaled path changes: `exact-residual-math.ts` keeps its own scaling for entries outside the plain
  range and calls the shared product on the scaled mantissas, as it called its copy.

## Decisions

- The issue warns the copies may differ at the edges (overflowing split, subnormals). They do not: every copy computes
  the same Veltkamp split and the same expression order, so each is bit for bit the shared one wherever it is called.
  Shown by running the old copies, verbatim, beside the shared function over generated pairs across the whole range
  (near 2^±1000, overflow, subnormals, zeros, NaN, infinities): no pair differed, non-finite results included.

## Verification

- Differential harness (old copies vs shared, `Object.is` on both parts): no difference.
- `tests/engine/test_twoProduct.ts` (permanent, harvested from it): the product and its error add back to p·q exactly
  inside the domain, against the dyadic oracle; `productError` equals `twoProduct`'s error anywhere in the range.
- The suites over the four callers: changepoints, exact residual, normal CDF, special functions, compensated dot.
