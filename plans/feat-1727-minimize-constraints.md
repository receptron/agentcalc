# Linear constraints in MINIMIZE (part of receptron/GUIChatPluginSpreadsheet#1727)

#1727's order: NNLS and LSQ.LINEAR (merged), QUADPROG (merged, #108), then SLSQP constraints in MINIMIZE. This PR
brings the linear constraints. Nonlinear (LAMBDA) constraints follow in #148.

## What

`MINIMIZE(f, start, [lower], [upper], [method], [A_ub], [b_ub], [A_eq], [b_eq])`, and MAXIMIZE with the same
arguments:

- `A_ub·x ≤ b_ub` and `A_eq·x = b_eq` are linear rows over x in reading order, read by LINPROG's row reader
  (`rowsArg`): blank cells are 0, and either pair may be left out.
- Method `"slsqp"` joins `"nelder-mead"`, `"bfgs"` and `"l-bfgs-b"`. It is the default whenever a constraint is
  given. Asking for another method with a constraint is `#VALUE!`, as `"bfgs"` with bounds already is.
- The spill is unchanged: x, then f(x) and the evaluations used.
- Errors:
  - `#VALUE!` when the rows' sizes disagree with x;
  - `#N/A` when no point in the bounds meets the rows. QUADPROG answers an infeasible program the same way;
  - `#NUM!` when the search does not converge within its budget.

Also in this PR: MINIMIZE's bounds reader keeps a blank from a call such as TAKE as no bound. It read it as 0 (the
same defect #108 fixed in LINPROG's reader); `boundCell` now treats a blank element as blank.

## Decisions taken (recorded on #1727 for confirmation)

- Constraints take their own argument positions after method, so existing calls keep their meaning.
- LAMBDA constraints are split out to #148. Their differenced gradients can be nearly dependent or nearly zero, and
  that needs a rank decision in the subproblem. The review rounds' filters around QUADPROG did not converge.
- The stopping rule (decided on #1727 after contract round 1, which found three more shapes of the |x|- and
  |f|-scaled tests failing): Kraft's tests as scipy runs them, then a KKT check on f's curvature measured at the
  point. The check differences f's Hessian rather than trusting the learned B, which overstates curvature in
  directions it has not explored (it stopped a tiny-scale f early). The slope limit those tests carried is gone.

## How

- `slsqp-math.ts` (pure): sequential quadratic programming in the manner of Kraft's SLSQP, which scipy wraps.
  - Each iteration solves a quadratic subproblem for the step d: minimise ½·dᵀ·B·d + ∇f·d subject to the rows at x
    and the box shifted by x. It uses QUADPROG's solver (`solveQuadraticProgram`), which decides dependent rows
    itself because the rows are exact.
  - When the rows and the box leave no step, the subproblem is relaxed as Kraft relaxes it: one more variable δ in
    [0, 1] scales the violated rows' values by (1 − δ), and the objective adds a large multiple of δ². Activity for
    the multipliers is judged on the rows as relaxed.
  - If δ stays at 1 at a point that misses a row, or the search stalls there, `slsqp-restoration-math.ts` takes a
    Gauss–Newton step on the missed rows. It is searched on their squared miss however short it is, and only to a
    point where f is finite. When no such step lowers the miss, the answer is `#N/A`.
  - Multipliers come from the subproblem's KKT conditions at d, by bounded least squares (`boundedLeastSquares`) over
    the active rows and box sides, non-negative for inequalities.
  - The step is accepted by a backtracking line search on the L1 exact penalty f + Σ μᵢ·violationᵢ, and only on a
    strict decrease. Each μᵢ follows Powell's rule applied to twice |λᵢ|, so a point just outside a row is still
    drawn onto it.
  - B is the BFGS approximation of the Lagrangian's Hessian, with Powell's damping so it stays positive definite,
    updated on every accepted step. A subproblem that fails with the learned B (damping can leave a curvature QUADPROG
    reads as flat) is solved once more with B the identity before the search gives up.
  - Stopping. Kraft's tests gate it, as scipy runs them with acc = 1E-6: after a step, |f − f0| or ‖s‖ below acc;
    before one, |∇f·d| + Σ|λᵢ·cᵢ| below acc; feasibility is judged on each row's own miss. Those tests are absolute,
    so they hold far from the minimum of a small f, and a learned B can overstate curvature in directions it has not
    explored. So at a candidate the search differences f's Hessian (from its differenced gradient, about 4n² more
    evaluations, inside the budget), takes each eigenvalue by its size (a convex model, still measuring how far a
    nonconvex f's slope is from vanishing), and solves the subproblem with it. Converged where that step moves no
    coordinate by more than 1E-8 of max(1, |x_k|); otherwise the search goes on with that curvature as B.
  - When no point along the step lowers the penalty at a feasible point, the same check is made with 1E-5 (a tenth of
    the location the answer promises), since f's rounding then hides a smaller step; past it, the answer is
    unconverged (`#NUM!`). At an infeasible point, B starts afresh once, then restoration is tried.
  - Feasibility is judged on each row's own miss, so a repeated row is no stricter; the L1 penalty still sums. Each
    miss a·x − b is summed exactly (`exactDot`). Rounded, large terms could cancel a miss, and exactly dependent rows
    could disagree, which leaves no step. Rows that contradict by less than the tolerance may answer a point within
    it or `#N/A`, because restoration's least squares sees repeated rows (a stated limit). So may a row whose
    coefficients are large enough that one unit in x's last place moves it past the tolerance: restoration's
    correction then rounds away (a stated limit; scaling the tolerance by the row's coefficients would instead accept
    the cancelled miss that exact summation now rejects). Divide such a row by its largest coefficient.
  - f's gradient is central differences, one-sided to second order at a bound (`vector-difference-math.ts`, the
    vector form of the quasi-Newton search's rule). Each sample is clamped into the box, and the formula uses the
    offsets made. Where one side is outside f's domain (or, at a bound, the farther sample), the difference is first
    order from the near sample already taken (no further sample, so the budget and the domain both hold). The one-sided weights act on
    differences from f(x), so a constant f has no slope. f must be finite one difference step around the points
    visited, inside the box; a domain ending closer than that to the feasible points can answer `#NUM!` (a stated
    limit: give the domain as bounds).
  - Restoration answers `#N/A` only when no step lowers the rows' miss; `#NUM!` when it falls only where f is not
    finite, since the rows may be met elsewhere.
  - The budget is checked before every trial point, with room kept for the gradient there, so the search never runs
    past it; out of budget is unconverged (`#NUM!`).
- `minimize-constraint-args.ts`: reading the four row arguments and checking their sizes.
- `minimize-math.ts` routes `"slsqp"` to the new search and counts its evaluations against the same budget.

## Tests

- `tests/tools/generate_minimize_constraints_reference.py`, run with `uv run` against scipy 1.18.1, writes
  `tests/engine/fixtures/minimize-constraints-reference.json`. The cases are problems with a unique constrained
  optimum:
  - quadratic, quartic, exponential and Rosenbrock objectives under inequalities and equalities;
  - bounds with rows, and MAXIMIZE;
  - `"slsqp"` without constraints.

  Tests compare f(x) with scipy's tight run, either way, and x with scipy's. Infeasible cases expect `#N/A`. scipy
  1.18.1 reports them as a line-search stop (status 8), not as incompatible constraints (status 4), so the generator
  shows infeasibility itself, by the least total violation.
- The contract (decided on #1727): where scipy 1.18.1's SLSQP reaches a feasible KKT point, MINIMIZE lands within
  1E-4 of it; where scipy fails, MINIMIZE answers the right point or `#NUM!`, never another point.
  `tests/tools/generate_minimize_contract_reference.py` (`uv run ... [--seed N]`, prints its seed) draws strictly
  convex quadratics scaled and ill-conditioned across decades (objective, curvature, rows, a large term along a row's
  normal, starts at the minimum), takes the exact minimum from the KKT system, and records whether scipy reached it
  in `tests/engine/fixtures/minimize-contract-reference.json`. A case is drawn again when a shift past the tolerance
  changes f by less than its rounding (a stated limit: no method that evaluates f can place x there).
- `tests/engine/test_minimizeConstraints.ts`:
  - the contract fixture, and a seeded property on the same contract against QUADPROG, over random programs with
    their objective, rows and variables scaled across decades;
  - the argument rules both ways: shapes, blanks, method choice, and a tenth argument refused;
  - the pure rules: method choice, differences, the subproblem's step, multipliers and relaxation, the restoration
    step;
  - the review regressions, which include two distinct exact equalities however close, and contradictory rows beside
    a free coordinate;
  - generated properties that print their seed and rerun with `MINIMIZE_SLSQP_SEED`: random strictly convex quadratic
    programs against QUADPROG, an exact half-space projection under a curved f, and contradictory rows that must be
    `#N/A`.
- The TAKE-blank bounds regression in `test_minimize.ts`.
