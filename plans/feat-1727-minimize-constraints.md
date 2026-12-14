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
  - `#VALUE!` when the rows' sizes disagree with x, or a constraint LAMBDA answers a non-number (at the start or
    later) or later another count of values than at the start;
  - a constraint LAMBDA's own error at the start is the answer, after f's; at a later point it rejects that point (as
    f's error counts as +∞), except at a difference step, where it is the answer;
  - `#N/A` when the constraints cannot be met: no Gauss–Newton step toward them lowers their miss. QUADPROG answers
    an infeasible program the same way;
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
    = 1 is always feasible because x is in its box. Activity for the multipliers is judged on the rows as relaxed.
  - If δ stays at 1 at a point that misses a constraint, the linearisations are incompatible there. That is not proof
    the constraints are (two curves through one point disagree away from it), so `slsqp-restoration-math.ts` takes a
    Gauss–Newton step on the missed rows instead, searched on their squared miss however short it is, and only to a
    point where f is finite. Where it cannot move (a constraint whose gradient vanishes), the subproblem's own step is
    searched on the penalty. Only when neither moves is the answer `#N/A`.
  - An equality whose gradient is, to difference accuracy, a combination of the rows before it and whose value
    agrees is left out of the subproblem (`slsqp-dependent-rows-math.ts`), its multiplier 0. Kept, the two near-twin
    rows would fix two directions and stop the search on a false minimum. A repeat whose value disagrees is kept:
    those rows are incompatible, which the relaxation handles.
  - Multipliers come from the subproblem's KKT conditions at d, by bounded least squares (`boundedLeastSquares`) over
    the active rows and box sides, non-negative for inequalities.
  - The step is accepted by a backtracking line search on the L1 exact penalty f + Σ μᵢ·violationᵢ, and only on a
    strict decrease. Each μᵢ follows Powell's rule applied to twice |λᵢ|. With μ equal to |λ|, the penalty's
    first-order change along d is only −dᵀBd. Near a solution that falls below rounding, so a point just outside a
    constraint could never be moved onto it; the generated ball projections found this.
  - B is the BFGS approximation of the Lagrangian's Hessian, with Powell's damping so it stays positive definite. When
    the search finds no lower penalty, B starts afresh once; a second failure ends the search, converged for a short
    step at a feasible point, and restores toward the constraints at an infeasible one. B learns nothing from a step
    no longer than the stopping test's: y over it is difference noise, which the damping would turn into a huge entry.
  - Feasibility is judged on each constraint's own miss, so a repeated row is no stricter; the L1 penalty still sums.
  - Gradients of f and of the LAMBDA constraints are central differences, one-sided to second order at a bound
    (`vector-difference-math.ts`, the vector form of the quasi-Newton search's rule); linear rows are exact. A
    difference step never leaves the box: each sample is clamped into it, and the formula uses the offsets made.
  - The stopping test: a feasible point and a step short beside x, within the iteration cap and the evaluation
    budget. The step's first-order change in f is no test: it can cancel to 0 along a long step. A slope below the
    test's share of |x| therefore stops at the start, as scipy's tolerance on f does (a stated limit).
  - The budget is checked before every trial point, with room kept for the Jacobian there, so the search never runs
    past it; out of budget is unconverged (`#NUM!`).
- `minimize-constraint-args.ts`: reading the four row arguments and the two LAMBDAs, and checking their sizes.
- `minimize-math.ts` routes `"slsqp"` to the new search and counts its evaluations against the same budget.

## Tests

- `tests/tools/generate_minimize_constraints_reference.py`, run with `uv run` against scipy 1.18.1, writes
  `tests/engine/fixtures/minimize-constraints-reference.json`. The cases are problems with a unique constrained
  optimum: linear rows alone, a nonlinear inequality, an equality, bounds with constraints, an active set that
  changes along the way, and "slsqp" without constraints. Tests compare f(x) with scipy's tight run, either way, and
  x with scipy's. Infeasible cases expect `#N/A`. scipy 1.18.1 reports them as a line-search stop (status 8), not as
  incompatible constraints (status 4), so the generator shows infeasibility itself, by the least total violation.
- `tests/engine/test_minimizeConstraints.ts`: the argument rules both ways (shapes, blanks, errors, method choice,
  count changes), the pure rules (method choice, constraint answers, differences, the subproblem's step,
  multipliers and relaxation), and generated properties that print their seed and rerun with `MINIMIZE_SLSQP_SEED`:
  random strictly convex quadratic programs against QUADPROG, projections onto a ball against the exact answer, and
  contradictory rows that must be `#N/A`.
- The TAKE-blank bounds regression in `test_minimize.ts`.
