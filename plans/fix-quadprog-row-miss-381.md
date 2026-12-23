# fix: QUADPROG answers no point that misses a stated row (#381)

## Problem

With nearly dependent equalities and free variables, the search drops one row at its rank decision and the drift it
carries grows to x's own size, so the final x passes "met within its own terms plus the drift" while missing both
rows (`=QUADPROG({1,0;0,1},{0,0},,,{1,1;1,1.00000000000004},{1;2},{"-inf","inf"})`).

## Fix

- `quadratic-row-miss-math.ts` (pure): `meetsEveryRowAtScale`, each stated row met within ROUNDING_SHARE of its terms
  at x's scale (Σ|aᵢ|·max|xⱼ| + |b|), the drift left out.
- `solveQuadraticProgram` (QUADPROG's entry): `#NUM!` where its optimum fails that check. Not applied to SLSQP's
  subproblem (`solveQuadraticProgramWithMultipliers`), whose steps SLSQP checks itself.
- A check of each row's own products (without x's scale) was tried first and rejected: it turned right answers with a
  variable at the rounding of 0 under a row with right side 0 into `#NUM!` (three pinned generator cases).

## Verification

- Old (origin/main verbatim, `git archive`) against new over QUADPROG's generator and a nearly-dependent-equalities
  family (free and boxed variables, an optional inequality): every answer identical except new `#NUM!` where old's x
  missed a stated row beyond that allowance; no other difference. Kept as the permanent test: the property (an answer
  meets every stated row at x's scale) in `tests/engine/test_quadraticRowMiss.ts`, with the issue's formulas.

## Review round 1

The check shifts each row and x by powers of two to entries near 1 before comparing, so a row whose coefficients'
sizes overflow when summed, or whose products underflow, is decided as at any other scale (an exact optimum at 0 of a
row of 1E308s is answered again). The docs say that x's largest entry is taken over every variable, even one with no
coefficient in the row.

## Review rounds 2 to 4

The miss is summed exactly (`sumOfProducts`) and the coefficient sizes too (`exactSum`), so a wide row's cutoff moves
by a few units of the allowance's last place at most, and the docs say a miss that close may go either way. The row is
shifted by its coefficients alone, so its right side cannot push the comparison below the normal doubles; a row with
no coefficient is decided by its right side's sign. `solveQuadraticProgramWithMultipliers` says it skips the check.
