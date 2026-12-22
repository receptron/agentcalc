# SOLVE.SYSTEM: systems of nonlinear equations (#68)

`SOLVE.SYSTEM(lambda, start, [method], [tolerance])` finds x with F(x) = 0, where the LAMBDA takes a table shaped as
start and answers one value per equation (any shape, read in reading order), as scipy's `optimize.root` does.

## Spill

x, then the residuals F(x), then the number of LAMBDA calls: down a column when start is a column, else along a row
(MINIMIZE's layout).

## Methods

- `"hybr"` (default): Powell's hybrid method as MINPACK's hybrd runs it: a dogleg step inside a trust region,
  scaled by the Jacobian's column norms; the Jacobian by forward differences, kept up to date between steps by
  Broyden's rank-one update and taken afresh after repeated poor steps. Needs as many equations as unknowns.
- `"lm"`: Levenberg–Marquardt, the solver CURVEFIT already uses (`levenberg-marquardt.ts`), reused unchanged. It
  accepts more equations than unknowns and answers the least-squares point.

## Errors

- The LAMBDA's own error at the start is the answer; an answer that is not numbers is `#VALUE!`; a non-finite value
  at the start is `#NUM!`.
- hybr with another count of equations than unknowns, or lm with fewer, is `#VALUE!` (scipy refuses both). A start
  that is not numbers is `#VALUE!`; a method other than the two is `#VALUE!`; a tolerance at or below 0 is `#NUM!`.
- The search running out of its evaluation budget is `#NUM!`. With as many equations as unknowns, a stop whose
  residual norm is above tolerance is `#NUM!`, never the last point. With more equations (lm), the least-squares
  point is the answer and its residuals show the misfit.
- Later errors from the LAMBDA count as a refused step (hybr) or a failed point (lm), as scipy treats NaN.

## Pure parts

- `powell-hybrid-math.ts`: the hybr search over a `ResidualsAt`.
- `solve-system-math.ts`: method dispatch, the convergence test on the residual norm, and the count checks.
- `solve-system.ts`: argument reading and registration only.

## Tests

- `tests/tools/generate_solve_system_reference.py` (scipy `optimize.root`, `hybr` and `lm`): seeded systems with a
  known root (polynomial, trigonometric, exponential); the fixture holds formulas, scipy's root and residual norm.
  The engine's root is pinned to a stated tolerance and its residual norm to the residual tolerance; the path is
  not compared.
- Unit tests of the pure parts, normal and abnormal: a singular Jacobian, a system without a root, a LAMBDA that
  fails at and after the start, the budget, count mismatches, tolerance rules.
