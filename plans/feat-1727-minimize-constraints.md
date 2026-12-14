# Constraints in MINIMIZE (receptron/GUIChatPluginSpreadsheet#1727, last part)

#1727's order: NNLS and LSQ.LINEAR (merged), QUADPROG (merged, #108), then SLSQP constraints in MINIMIZE. This
PR is the last part.

## What

`MINIMIZE(f, start, [lower], [upper], [method], [A_ub], [b_ub], [A_eq], [b_eq], [g_ub], [g_eq])`, and MAXIMIZE
with the same arguments:

- `A_ub·x ≤ b_ub` and `A_eq·x = b_eq` are linear rows over x in reading order, read by LINPROG's row reader
  (`rowsArg`): blank cells are 0, and either pair may be left out.
- `g_ub` and `g_eq` are LAMBDAs of one argument, the table x shaped as start, as f is. They answer any number of
  values, and the constraint is `g_ub(x) ≤ 0` for every value and `g_eq(x) = 0` for every value.
- Method `"slsqp"` joins `"nelder-mead"`, `"bfgs"` and `"l-bfgs-b"`. It is the default whenever a constraint is
  given. Asking for another method with a constraint is `#VALUE!`, as `"bfgs"` with bounds already is.
- The spill is unchanged: x, then f(x) and the evaluations used.
- Errors:
  - `#VALUE!` when the rows' sizes disagree with x, or a constraint LAMBDA answers a non-number;
  - a constraint LAMBDA's own error at the start is the answer, as f's is;
  - `#N/A` when the constraints cannot be met (the linearised constraints stay incompatible), as QUADPROG answers
    an infeasible program;
  - `#NUM!` when the search does not converge.

Also in this PR: MINIMIZE's bounds reader keeps a blank from a call such as TAKE as no bound. It read it as 0 (the
same defect #108 fixed in LINPROG's reader); `boundCell` now treats a blank element as blank.

## Decisions taken (recorded on #1727 for confirmation)

- A LAMBDA inequality is `g(x) ≤ 0`, the same direction as `A_ub·x ≤ b_ub` in this call and in LINPROG and
  QUADPROG. scipy's `"ineq"` is `fun(x) ≥ 0`; the docs say so, and porting one is a sign change.
- Constraints take their own argument positions after method, so existing calls keep their meaning.

## How

- `slsqp-math.ts` (pure): sequential quadratic programming in the manner of Kraft's SLSQP, which scipy wraps.
  - Each iteration solves a quadratic subproblem for the step d: minimise ½·dᵀ·B·d + ∇f·d subject to the
    constraints linearised at x and the box shifted by x. It uses QUADPROG's solver (`solveQuadraticProgram`).
  - When the linearised constraints are incompatible, the subproblem is relaxed as Kraft relaxes it: one more
    variable δ in [0, 1] scales every constraint value by (1 − δ), and the objective adds a large multiple of δ². δ
    = 1 is always feasible because x is in its box. If δ stays at 1 at a point that misses a constraint, the
    constraints are incompatible there, and the answer is `#N/A`.
  - Multipliers come from the subproblem's KKT conditions at d, by bounded least squares (`boundedLeastSquares`) over
    the active rows, non-negative for inequalities.
  - The step is accepted by a backtracking line search on the L1 exact penalty f + Σ μᵢ·violationᵢ. Each μᵢ follows
    Powell's rule (the larger of |λᵢ| and the mean of the old μᵢ and |λᵢ|).
  - B is the BFGS approximation of the Lagrangian's Hessian, with Powell's damping so it stays positive definite.
  - Gradients of f and of the LAMBDA constraints are forward differences with scipy's step; linear rows are exact. A
    difference step never leaves the box.
  - The stopping test is scipy's: |∇f·d| plus the constraint violation below the tolerance, with the iteration cap.
- `minimize-constraint-args.ts`: reading the four row arguments and the two LAMBDAs, and checking their sizes.
- `minimize-math.ts` routes `"slsqp"` to the new search and counts its evaluations against the same budget.

## Tests

- `tests/tools/generate_minimize_slsqp_reference.py`, run with `uv run` against scipy 1.18.1, writes
  `tests/fixtures/minimize_slsqp_reference.json`. The cases are problems with a unique constrained optimum: linear
  rows alone, a nonlinear inequality, an equality, bounds with constraints, an active set that changes along the way,
  and infeasible ones. Tests compare x and f(x) with scipy's to a stated tolerance, and the infeasible ones expect
  `#N/A`.
- Hand-worked cases with exact answers, the argument rules both ways (shapes, blanks, errors, method choice), and a
  generated property: for random convex quadratic objectives with random linear constraints, MINIMIZE's answer
  matches QUADPROG's. It prints its seed and reruns with `MINIMIZE_SLSQP_SEED`.
- The TAKE-blank bounds regression in `test_minimize.ts`.
