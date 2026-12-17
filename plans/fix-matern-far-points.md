# Fix: Matérn ν 1.5 / 2.5 between far points is #NUM! (#107)

## Problem

`gp-kernel-math.ts`'s Matérn correlation for ν 1.5 and 2.5 is a polynomial in k times exp(−k). For points far
enough apart, exp(−k) is 0 and the polynomial can overflow: an infinite distance (the squared distance overflows
first), or for ν 2.5 a finite distance whose k² passes the largest double. Infinity · 0 is NaN, the Cholesky
refuses the matrix, and GPR answers `#NUM!` held or fitted. scikit-learn's own formula gives the same NaN; the
limit is 0, which the RBF and ν 0.5 give exactly for those same points (where the polynomial does not overflow,
exp(−k) = 0 already gave 0 before this change).

## Fix

`maternAt` answers 0 where exp(−k) is 0, and otherwise computes exactly as before. The gradients already answer 0
where the correlation is 0 (`constantWhereFixed`), so the fit follows.

## Verification

- `tests/engine/test_maternFarPoints.ts`: GPR at far distances (an overflowing squared distance for ν 1.5 and 2.5,
  an overflowing k² for ν 2.5), held and fitted, answers what the RBF answers for the same points (its correlation
  is exactly 0 there), parameters and log marginal likelihood. `correlations` is 0 where exp(−k) is 0 and the
  plain formula elsewhere. It fails on `main`.
- Differential run of the old and new `correlations` over generated distances and length scales for ν 0.5, 1.5
  and 2.5: every result is bit-identical except where the old one is NaN, and there the new one is 0.
