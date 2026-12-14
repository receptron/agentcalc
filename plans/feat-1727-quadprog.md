# QUADPROG (receptron/GUIChatPluginSpreadsheet#1727, second part)

#1727 names its own order: NNLS and LSQ.LINEAR first (merged), then QUADPROG, then SLSQP constraints in MINIMIZE.
This PR is QUADPROG only; constraints in MINIMIZE follow in their own PR.

## What

`QUADPROG(Q, c, [A_ub], [b_ub], [A_eq], [b_eq], [bounds])`: the x minimising ½·xᵀ·Q·x + c·x subject to
A_ub·x ≤ b_ub, A_eq·x = b_eq and a box per variable, for a symmetric positive semidefinite Q.

- The arguments after Q are LINPROG's, read by the same code: blank cells are 0, either pair of rows may be left
  out, and the bounds take LINPROG's three shapes. Left out, the bounds are LINPROG's default, every x 0 or more.
- It spills x, then the objective, down a column when c is one, else along a row, as LINPROG does.
- Errors:
  - `#VALUE!` when sizes disagree, or Q is not square or not symmetric (within `symmetricPart`'s tolerance);
  - `#NUM!` when Q is not positive semidefinite, the program is unbounded, or the search passes its move budget;
  - `#N/A` when the program is infeasible, as the issue states.

## Decisions taken (recorded on the PR for confirmation)

- Infeasible is `#N/A` and unbounded `#NUM!`, as the issue states, although LINPROG answers `#NUM!` for both.
- No status cell. LINPROG has none, and every outcome other than an optimum is an error value, so it would always
  read "optimal".
- Bounds left out mean x ≥ 0, as in LINPROG. cvxpy and MATLAB's quadprog leave variables free; here the argument
  positions and their readings are shared with LINPROG, so they keep LINPROG's meaning.

## How

- `quadratic-program-math.ts` (pure): a primal active-set method (Nocedal and Wright, Algorithm 16.3) in the full
  space, with the bounds turned into rows.
  - A feasible start comes from the LP with objective 0, solved by the existing simplex. That LP is never unbounded,
    so its failure is either infeasibility (`#N/A`) or its work budget (`#NUM!`). `linear-program-math.ts` gains an
    outcome that keeps the two apart; `solveLinearProgram` answers as before.
  - The working set starts with the independent equalities, then the inequalities active at the start. Each one
    joins only if it is independent of the set so far.
  - Each step minimises the objective over the working set's null space Z. It uses the reduced Hessian ZᵀQZ through
    its eigen decomposition. A direction whose curvature is below rounding and that lowers the objective is followed
    as a ray: the step stops at the first constraint it meets, or the program is unbounded if there is none. Other
    directions give the subspace's minimum-norm minimiser.
  - At a subspace minimum the multipliers come from least squares on the working set's normals. If any inequality
    multiplier is negative beyond rounding, the most negative constraint leaves the set. Otherwise x is optimal.
  - The search has a move budget. Degenerate cycling cannot hang a recalculation; past the budget the answer is
    `#NUM!`.
  - At the optimum, each variable whose bound is in the working set is set exactly to that bound.
- `quadratic-programming.ts` registers the function. LINPROG's table reading (`programArgs`) moves verbatim into
  `linear-program-table-args.ts`, so both functions read the same arguments with the same code.

## Tests

- `tests/tools/generate_quadratic_program_reference.py` runs cvxpy 1.9.4 (Clarabel) with numpy 2.5.5 and writes
  `tests/engine/fixtures/quadratic-program-reference.json`. The fixtures cover:
  - hand-written cases: the issue's minimum-variance example shape, equality only, bounds only, a degenerate vertex,
    and a positive semidefinite Q with a unique optimum;
  - generated positive definite programs (x and the objective are pinned);
  - generated semidefinite programs (the objective is pinned, since x may not be unique);
  - infeasible and unbounded programs, by cvxpy's status.
- The argument rules, both ways: shapes, blanks, errors in cells, asymmetric Q, indefinite Q, infeasible, unbounded.
- Generated properties with a printed seed (`QUADPROG_SEED`):
  - for a box-only program with Q = LᵀL positive definite, the objective matches LSQ.LINEAR on the equivalent
    least-squares problem, an independent solver;
  - for general programs, x is feasible and satisfies the KKT conditions, with multipliers recovered by NNLS on the
    active normals;
  - no sampled feasible point does better.
