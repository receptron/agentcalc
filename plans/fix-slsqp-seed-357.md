# Fix: MINIMIZE's generated QP property fails at MINIMIZE_SLSQP_SEED=32296 (#357)

## Problem

`tests/engine/test_minimizeConstraints.ts`, "lands on QUADPROG's optimum of a convex quadratic program", asserts that
MINIMIZE's f is within Kraft's accuracy (1E-6) of QUADPROG's optimum. At seeds 32296 and 929750 one program stops
further above it than that, with `converged: true`.

## Cause

Not a solver defect. Kraft's tests stop once an accepted step changes f by less than 1E-6; that bounds the last step,
not the distance to the minimum. scipy 1.18.1's `minimize(method="SLSQP")` at its default ftol, on seed 32296's
program from the same start, stops at the same point (same f to the printed digits, the same evaluation count), and
reaches the optimum only with a tighter ftol. The property was stricter than SLSQP's stopping rule promises.

## Change

- The property allows `KRAFT_STOP_SHARES` times Kraft's accuracy, the allowance the projection property in the same
  file already uses for the same stop; the constant moves up beside `KRAFT_ACCURACY` so both read it.
- The property's body becomes `assertLandsOnOptimum(seed)`, and a second test runs it at the two seeds found failing,
  so they stay covered whatever seed CI draws.

## Verification

- The three seeds (32296, 929750, and 546412 found by the scan) fail on main and pass here.
- A scan of the property over many seeds (scratch harness, not committed) recorded the gap to the optimum in units
  of Kraft's accuracy; the allowance covers the largest seen.
- scipy run: the script beside the PR comment (uv, scipy 1.18.1), on seed 32296's program.
