# Fix: MINIMIZE's generated QP property fails at MINIMIZE_SLSQP_SEED=32296 (#357)

## Problem

`tests/engine/test_minimizeConstraints.ts`, "lands on QUADPROG's optimum of a convex quadratic program", asserts that
MINIMIZE's f is within Kraft's accuracy (1E-6) of QUADPROG's optimum. At seeds 32296, 929750 and 546412 one program
stops further above it than that, with `converged: true`.

## Cause

Not a solver defect. Kraft's tests are absolute: here the search stops on the first-order test, where the step's
predicted change in f (with the multipliers' share) falls below 1E-6. That bounds the predicted change, not the
distance to the minimum. scipy 1.18.1's `minimize(method="SLSQP")` at its default ftol, on each of the three programs
from the same start, stops at the same point with the same evaluation count, and reaches the optimum only with a
tighter ftol. The property was stricter than SLSQP's stopping rule promises.

## Change

- The property allows f up to `QP_STOP_SHARES` times Kraft's accuracy above the optimum, and still only one share
  below it. The allowance covers the largest gap measured and rejects the accepted iterate just before seed 32296's
  stop, which a premature stop would answer.
- The property's body becomes `assertLandsOnOptimum(seed)`, and a second test runs it at the three seeds found
  failing, so they stay covered whatever seed CI draws.

## Verification

- The three seeds fail on main and pass here.
- A scan of the property over many seeds (scratch harness, not committed) recorded the gap to the optimum in units
  of Kraft's accuracy; the allowance covers the largest seen.
- scipy: the numbers are in the PR description (a uv script with scipy 1.18.1 on the program the assertion prints).
