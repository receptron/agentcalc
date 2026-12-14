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

- `active-set-math.ts` (pure): a primal active-set method (Nocedal and Wright, Algorithm 16.3) in the full space, with
  the bounds turned into rows; `quadratic-step-math.ts` holds its step and rounding rules.
  - Every rounding test is componentwise: a quantity is compared with the terms it was computed from (for u·v,
    ROUNDING_SHARE·Σ|uᵢvᵢ|), never with one scale for the whole program. A huge coefficient in one row or one
    gradient entry therefore cannot hide a small one elsewhere.
  - Every non-box row is shifted by a power of two to a largest coefficient in [1, 2) before either search, so its
    products neither overflow nor underflow where x does not.
  - The point carries a per-entry drift: the rounding its moves have left in it (its own sum and step, and a few ε of
    the step's largest entry for the direction). Constraint tests add the drift carried through the row; gradient
    tests do not, since the gradient is evaluated at the x the search holds; its entries' rounding is a few ε of
    their terms, not 1E-10, so an entry of large cancelling terms cannot hide a descent along another.
  - A direction from an eigen solve or a null space is exact only to a few ε of its largest entry, so the level test
    along it allows that times Σ|g|; a flat eigenvector, only to that times Q's scale over the gap to the nearest
    curved eigenvalue. The reduced gradient's own rounding is a few ε of its terms, not 1E-10, so a
    small true pull along a flat direction is not hidden.
  - Each null-space column is refined by taking out its least-squares part along the working normals, which restores
    an entry far smaller than the rest that a one-pass complement drops.
  - A blocking distance's rounding (a few ε of the terms of normal·x − rhs, over the approach) is added to the drift of
    each moved entry.
  - Whenever a box side is in the working set (at the start or on joining), x is set onto it at once, so the
    gradient and multipliers are read where the working set says x is.
  - Multipliers solve Nᵀλ = −g with each equation shifted by a power of two first: the system is consistent at a
    stationary point, so the solution is unchanged, and equations of very different sizes are not dropped as rank.
    The independence test solves the same shifted equations, so the two read the same rank, and allows each residual
    entry only the solve's rounding (64ε of its terms and of the weights): the normals are exact inputs.
  - The objective is one exact sum over power-of-two-shifted vectors, so terms that overflow alone but cancel give
    the right value.
  - The working set starts with the equalities, then the inequalities met within the rounding of their own terms at
    the start (not their drift: a row only drift could reach may be well clear of x, and one x truly sits on blocks
    the first step toward it at length 0). Each joins
    only if its least-squares residual against the set so far passes rounding; a constraint dependent on the working
    set never blocks a step.
  - Each step minimises the objective over the working set's null space Z, on the gradient with its part along the
    working normals taken out. It uses ZᵀQZ through its eigen decomposition. A direction whose curvature is below
    rounding and that lowers the objective is followed as a ray: the step stops at the first constraint it meets, or
    the program is unbounded if there is none.
  - At a subspace minimum the multipliers come from least squares on the working set's normals. The lowest-numbered
    inequality whose multiplier is negative beyond its rounding leaves (Bland's rule); blocking ties go to the
    lowest-numbered too. Otherwise x is optimal.
  - The search has a move budget. Degenerate cycling cannot hang a recalculation; past the budget the answer is
    `#NUM!`.
- `quadratic-feasibility-math.ts` (pure): the feasible start, found by the same search on "minimise t with each row's
  excess at most t, x in its boxes, t ≥ 0". Each row is scaled by a power of two first, so a row of tiny coefficients
  counts as much as any other. Phase 1 meets every row only to one shared t, so a row far smaller than another is
  met only to the larger one's rounding: `feasibility-correction-math.ts` (pure) then moves x by a few
  bounded least-squares steps (`boundedLeastSquares` over the variables whose box has width, so x stays in its boxes
  and leaves a bound once the rows pull it inward; a step entry below 64ε of its largest is its rounding and taken
  as 0; drift is carried step by step) on exactly computed excesses, zeroing those of each equality and each inequality x is past (one x meets
  with equality may go slack). As in an active-set search, a step stops at the first inequality it would cross, which
  is zeroed from then on. Holding or releasing a row does not use up the settling steps; a fixed cap stops cycling. Each
  held row is scaled to its largest entry, and a held inequality a step leaves clear of is let go, so of two violated
  inequalities that cannot both be zeroed the stronger one decides x. The
  corrected point is kept if it meets every original row in its own terms, else the uncorrected one if it does; a
  failure is `#N/A`. The optimum the search returns goes through the same correction when it misses a row beyond
  its own allowance (the search's directions are exact only to the solve's rounding, which a dependent equality it
  does not hold can feel), and is kept as it is otherwise. LINPROG's simplex is not used: its tolerances are absolute and would misjudge rows far from 1.
- `quadratic-program-math.ts` (pure): reads Q, builds the constraints, and at the optimum sets each variable whose
  bound is in the working set exactly to that bound.
- `quadratic-programming.ts` registers the function. LINPROG's table reading (`programArgs`) moves verbatim into
  `linear-program-table-args.ts`, so both functions read the same arguments with the same code.

## Tests

- `tests/tools/generate_quadratic_program_reference.py` runs cvxpy 1.9.4 (Clarabel) with numpy 2.5.5 and writes
  `tests/engine/fixtures/quadratic-program-reference.json`. The fixtures cover:
  - hand-written cases: the issue's minimum-variance example shape, equality only, bounds only, a degenerate vertex,
    a positive semidefinite Q with a unique optimum, and two programs whose minimisers fill a segment;
  - generated positive definite and semidefinite programs;
  - the objective is pinned in every optimal case, and x wherever the minimiser is unique; the generator decides that
    from the optimal cone at cvxpy's x* (directions with Q·d = 0, c·d = 0 that cross no active side), not from Q;
  - infeasible and unbounded programs, by cvxpy's status;
  - drawn programs whose start sits on more constraints than variables, with equal bounds among them.
- `tests/engine/test_quadraticProgramScale.ts`: programs whose numbers are far from 1 (a huge coefficient beside a
  small one, tiny rows, bounds near ±1E17, an objective near overflow), each answer worked out by hand; and a
  property (`QUADPROG_SCALE_SEED`): a generated program with its rows, objective and variables rescaled by powers of
  ten answers with the original's objective, and its answer mapped back is feasible and meets the KKT conditions.
- Stated limit: numbers within about 1E±150 of overflow or underflow (in coefficients, bounds or intermediate
  products) may answer `#NUM!` or lose precision, as may an objective cancelling terms near 1E16.
- Stated limit: deciding entries within one program (coefficients in a row or column, gradient entries, the
  weights combining one constraint from others) that differ by more than about 1E8 may answer as a nearby
  program would (`#N/A`, `#NUM!`, or its optimum).
- Stated limit: below that ratio, a row whose slack is below about 1E-10 × (its coefficient ratio) of its terms may
  be read as active, so the answer is the one for that row moved by that much (the search's drift, 1E-10 per move,
  is carried through the row's largest coefficients).
- The argument rules, both ways: shapes, blanks, errors in cells, asymmetric Q, indefinite Q, infeasible, unbounded.
- Generated properties with a printed seed (`QUADPROG_SEED`):
  - for a box-only program with Q = LᵀL positive definite, the objective matches LSQ.LINEAR on the equivalent
    least-squares problem, an independent solver;
  - for general programs, x is feasible and satisfies the KKT conditions, with multipliers recovered by NNLS on the
    active normals;
  - no sampled feasible point does better.
