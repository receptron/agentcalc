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
- The stopping rule (decided on #1727, option (1), after contract round 2 broke the measured-curvature check with a
  kink, a steep coordinate and a budget the Hessian could not fit): match scipy's stopping and the contract with it.
  Only Kraft's tests stop the search. The differenced Hessian is gone.
- No descent check (decided on #1727 after contract round e11, option (B′)): where Kraft's tests hold at a feasible
  point, that point is the answer, as in scipy. The descent check (a line search along the projected gradient before
  answering) went past scipy on some programs but sent others to `#NUM!` or a worse point than scipy's stop. This
  rolls back to scipy's level the earlier review fixes that rested on it: a step whose change in f cancels to 0
  (now limit 9), an f whose decrease no search could measure (limit 8), B started afresh where its curvature left the
  subproblem no solution (limit 9), and real curvature in the line search on a rounding-sized start (limit 7). Their
  tests now assert scipy's answer, each pinned by its scipy probe.
- The gradient and the line search (decided on #1727 after contract round e3): difference f exactly as scipy's
  SLSQP does, and search as Kraft's slsqp.c does. Each earlier fix put a re-difference on one stopping path and the
  next round found another; with scipy's gradient and Kraft's search, the paths are scipy's own.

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
  - The line search is Kraft's (scipy 1.18.1's slsqp.c) on the L1 exact penalty f + Σ μᵢ·violationᵢ: a trial is
    taken where the penalty falls by a tenth of its first-order change; each next share is the minimum of the
    quadratic through that change, and no less than a tenth of the share; the eleventh trial is taken whatever it
    does, B updated there. A step that is no descent direction resets B. Each μᵢ follows Powell's rule on |λᵢ|, as scipy's `slsqp.c` does (decided on #1727 after
    contract round 4: the doubled μ let a full step through that scipy's search shrinks, and Kraft's |Δf| test then
    stopped short of the minimum; Kraft's eleventh trial now moves a point just outside a row onto it).
  - B is the BFGS approximation of the Lagrangian's Hessian, with Powell's damping so it stays positive definite,
    updated on every accepted step, with no floor on the update's curvature sᵀ(damped y): only an exact 0 resets B,
    as in slsqp.c (decided on #1727 after round e19, option (F′): a floor skipped the update where y lay along an
    equality's normal and stopped short of scipy's minimum; sᵀ(damped y) is still computed, not taken as 0.2·sᵀBs,
    which would move the last bits of most updates). B is held as LDLᵀ factors and each update is applied to them as two rank-one
    terms by Fletcher and Powell's composite-t method (`ldl-factor-math.ts`, pure), as slsqp.c does, so B's entries
    are never formed (decided on #1727 after contract round 7: on a steep valley a dense B lost the shallow curvature
    across it to rounding, and the step overshot where scipy's did not). A subproblem that fails with the learned B (damping can leave a curvature QUADPROG
    reads as flat) is solved once more with B the identity before the search gives up.
  - Stopping. Kraft's tests, as scipy runs them with acc = 1E-6: after a step, |f − f0| or ‖s‖ below acc; before
    one, |∇f·d| + Σ|λᵢ·cᵢ| below acc (slsqp.c tests the step's length only after taking it); feasibility is judged
    on each row's own miss against 1E-9 of max(1, ‖x‖∞, that row's b), so an unrelated large row does not loosen it, and the rows' total miss must be below acc,
    as in slsqp.c, however large x or b is. Each trial scales the last step and its first-order change by the new
    share, so it rounds as scipy's does. Where they hold at a
    feasible point, that point is the answer, as in scipy.
  - Where the step is no descent direction at a feasible point, the point is the answer where Kraft's tests hold.
    Otherwise B starts afresh once, and a feasible point where the identity's step is
    still none is unconverged (`#NUM!`). At an infeasible point, B starts afresh once, then restoration is tried.
  - Each subproblem is solved in coordinates scaled by powers of two (`slsqp-scaling-math.ts`, pure) that bring B's
    diagonal into [1, 4). QUADPROG reads curvature below 1E-10 of Q's scale as flat, so a B learned on one steep
    coordinate would read as unbounded and reset on every step; Kraft's LDLᵀ solve has no such test. A power of two
    rounds nothing, and a row's multiplier is the same in either coordinates.
  - The scaled subproblem is then solved in the coordinates y = Cᵀ·d of B's Cholesky factor C = L·√D, taken from the
    LDLᵀ factors (`slsqp-factored-math.ts`, pure), where the curvature is the identity, the rows are J·C⁻ᵀ and the box
    sides are rows: Kraft's least-distance
    form (decided on #1727 after contract round 5). Diagonal scaling cannot help a B steep along a direction across
    the coordinates (BFGS on a steep valley), which QUADPROG alone read as flat. A B with no factor is `#NUM!`, and B
    starts afresh as before.
  - Feasibility is judged on each row's own miss, so a repeated row is no stricter; the L1 penalty still sums. Each
    miss a·x − b is summed exactly (`exactDot`). Rounded, large terms could cancel a miss, and exactly dependent rows
    could disagree, which leaves no step. Rows that contradict by less than the tolerance may answer a point within
    it or `#N/A`, because restoration's least squares sees repeated rows (a stated limit). So may a row whose
    coefficients are large enough that one unit in x's last place moves it past the tolerance: restoration's
    correction then rounds away (a stated limit; scaling the tolerance by the row's coefficients would instead accept
    the cancelled miss that exact summation now rejects). Divide such a row by its largest coefficient.
  - f's gradient is forward differences exactly as scipy's SLSQP takes them (`forward-difference-math.ts`, pure):
    approx_derivative's "2-point" with the absolute step √ε, or √ε·max(1, |x_k|) toward x_k's sign where √ε rounds
    away, fitted to the box by `_adjust_scheme_to_bounds` ("1-sided": turned back where only the other side has room,
    else the whole room on the larger side), divided by the step that really lands. Where f is not finite ahead, the
    same step is taken back (scipy would stop); f must be finite one step on one side of the points visited, inside
    the box (a stated limit: give the domain as bounds). f's rounding over the step reads as a slope of about √ε·|f|;
    where that swamps f's slope, x is found only to where the noise leaves it, as in scipy (a stated limit).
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

  Tests hold x and f(x) at scipy's default run or nearer its tight run, coordinate by coordinate. Infeasible cases expect `#N/A`. scipy
  1.18.1 reports them as a line-search stop (status 8), not as incompatible constraints (status 4), so the generator
  shows infeasibility itself, by the least total violation.
- The contract (decided on #1727, option (1)): where scipy 1.18.1's SLSQP reaches a feasible KKT point, also with f
  scaled by 1 ± 1E-12 (decided on #1727 after round e15: a tie at one of Kraft's tests that rounding decides is no
  contract on which side MINIMIZE lands; the contract generator records scipy_kkt this way), MINIMIZE
  lands within 1E-4 of it, except where the rounding of scipy's subproblem solver decides one of Kraft's tests
  (decided on #1727 after round e16, as one general limit: MINIMIZE solves each subproblem exactly, scipy's
  LSQ/NNLS rounds in proportion to the gradient, and where that difference decides |Δf| or ‖s‖ below 1E-6, a row met,
  or the 1/10 acceptance, the two can stop at different points; the e13 case of the curvature limit, the e15 tie and
  an exact step onto a row that leaves f unchanged are instances), and except where rounding in the forward-difference
  gradient decides where the search stops, as it does in scipy (decided on #1727 after round e20, option (A′), as one
  general limit), and except where a subproblem's multipliers are not unique (rows or bounds
  held at its step depend on each other): any of Kraft's tests can then stop MINIMIZE, without an error, at a point
  that is no minimum, even where scipy reaches the minimum (decided on #1727 after rounds e22 to e33). A finding falls here, whatever scipy does, only if all three are confirmed: the rows or
  bounds at the step are dependent; one of Kraft's tests stops the search; and MINIMIZE's multipliers at that step are
  a valid set for its subproblem (nonnegative on inequality rows and bounds, zero on rows the step does not land on,
  and balancing the subproblem's gradient, all to rounding). Whether a remedy works does not decide it. The docs give
  one, a second search from the answer with f multiplied up, which a steep penalty term in f can defeat. Option (K), choosing such multipliers by
  scipy's own nonnegative least squares, was tried once and not taken: it reached the minimum on the review cases of
  rounds e22 to e25, but turned some right answers on other programs into scipy's own wrong stops, and not through
  rounding (#293 holds the attempt). `tests/tools/generate_minimize_equal_step_reference.py` records scipy with and
  without the extra rows and from the stop, and `tests/engine/test_minimizeEqualStep.ts` pins all of it and checks the first and third condition on each; elsewhere MINIMIZE answers what scipy's stopping would, or `#NUM!`. Where scipy stops
  successfully short of the minimum, a point whose f is within 1E-6 of scipy's stop counts as that stop (decided on
  #1727 after (B′): contract seeds found small-f programs where both stop on Kraft's absolute |Δf| test at nearby
  points further apart than 1E-4, and scipy started at MINIMIZE's point stays there; limit (1) applied to scipy's stop).
  Where scipy stops at a point that misses a row by more than MINIMIZE's tolerance, scale that row up, both
  sides, until scipy's test sees the miss: MINIMIZE's answer is acceptable if it meets the rows and scipy then stops at
  the same point, x within 1E-4, with f scaled by 1 and 1 ± 1E-12 (decided on #1727 after rounds e35 to e37; a restart
  is no test of it, since it resets the curvature learned). So is any stop scipy makes at the same point, from the same
  start, on the program in an equivalent form: rows or f times a positive constant, rows reordered, or rows shown to be
  redundant removed, and no other. A `#NUM!` or `#N/A` that comes from rounding on very large numbers is a documented limit
  where the nearest representable x still misses the row by more than the stopping test allows (decided after round
  e34); a silent wrong answer there is not. `tests/engine/test_minimizeRowTolerance.ts` pins both beside scipy
  (`tests/tools/generate_minimize_row_tolerance_reference.py`).
  One general limit under (b) (decided on #1727 after round e18, option (G)): wherever an accepted step at a feasible
  point changes f or x by less than 1E-6, Kraft's absolute tests stop there, as scipy's do, however far from the
  minimum; the limits below on such steps are examples of it. A wrong point that
  scipy also stops at is a documented limit, listed in docs/functions.md: an f within 1E-6 of its minimum's (Kraft's
  tests are absolute), an f whose rounding cannot place x, a nonsmooth f whose differences show no descent at a kink (vanishing or uphill), a step
  below x's own rounding, an improvement in f below f's own rounding, a curvature over the difference step that
  outweighs f's slope (turning it around, or exaggerating it so no trial gives a tenth of the predicted fall), a
  first-order change below 1E-6 before any trial, a step below 1E-6 on the eleventh trial where one steep coordinate
  uses up the search, a step kept as short as f's slope where f is linear along a direction the rows leave free,
  a step that meets an equality and leaves f unchanged, and a step shrunk below 1E-6 by curvature learned on a steep
  part of f (where it falls near 1E-6, MINIMIZE and scipy can stop on opposite sides of the test, since scipy's
  subproblem solver rounds in proportion to the gradient; decided on #1727 after round e13 to be a limit under
  contract (a) too), and an eleventh trial that crosses a steep minimum to a point of the same height, and a full
  step that crosses the minimum and changes f by less than 1E-6, and a first step that a row cuts below 1E-6, and a trial the line search has shortened whose step or change
  in f is below 1E-6.
  Each subproblem also carries QUADPROG's stated limits, even where scipy succeeds (decided on #1727 after contract
  round 6): numbers near the ends of the double range, and rows so nearly dependent that the weights combining one
  from the others leave a coefficient more than about 1E8 smaller than theirs; and (decided on #1727 after round e21,
  option (D)) numbers of very different sizes: a multiplier beside large gradient entries that the equality rows cancel
  can be read as 0, which answers a wrong point without an error. QUADPROG's rank decision on nearly dependent rows
  is a follow-up issue.
  `tests/tools/generate_minimize_contract_reference.py` (`uv run ... [--seed N]`, prints its seed) draws strictly
  convex quadratics scaled and ill-conditioned across decades (objective, curvature, rows, a large term along a row's
  normal, starts at the minimum), takes the exact minimum from the KKT system, and records whether scipy reached it
  and where it stopped in `tests/engine/fixtures/minimize-contract-reference.json`. Where scipy does not reach it,
  the test accepts the minimum, scipy's stop or a point whose f is within 1E-6 of its f (where scipy reports
  success), a point whose f is within 1E-6 of the minimum's, or `#NUM!`. A case is drawn again when a shift past the tolerance changes f by less than its rounding,
  or when f's rounding over scipy's step, as a slope, would shift x past the tolerance (decided on #1727: there the
  noise decides where any SLSQP stops). The in-test `resolvable` filter of the scaled property skips the same cases.
- The penalty's multipliers are QUADPROG's own for the subproblem it solved (decided on #1727 after round e20, option
  (M′)): a least-squares fit at the step counted a row a little clear of it as active and split one row's multiplier
  over several, so μ grew and the line search stopped short. On a relaxed subproblem the fit stays: at δ = 1 QUADPROG
  can hold a relaxed row instead of δ's bound, and that row's multiplier then carries δ's penalty.
  `tests/engine/test_quadraticProgramMultipliers.ts` holds the multipliers to the KKT conditions, with the box as
  rows and as a box.
- `tests/engine/fixtures/minimize-rounding-cases.json` pins generated programs on which the two ways of getting the
  multipliers stop at different points (option (A′)): seeds 1219 and 138 under the difference limit (with an exact
  gradient the spread goes), 1165 and 1222 under the subproblem limit (scipy's own runs fall on both sides). On 1165
  the fitted multiplier was itself off; that, not rounding, is why the old and new answers differ. A rounding-sized
  nudge moves these end points, so `test_minimizeConstraintsRounding.ts` pins what does not depend on it: the rows
  and box hold, f is within Kraft's accuracy of the minimum's, and x is beside it.
- The half-space projection property holds x to the contract's 1E-4·max(1, |x|), not 1E-7 (decided on #1727): on its
  seeds 100, 107, 123, 127 and 146 at 8d78a715, √ε forward differences turn the slope's sign out to 1.8E-7–4.0E-7 from
  the optimum (noise over curvature 2.1E-7–4.9E-7), where scipy itself misses by 1E-5–2E-3. The 1E-7 test on f stays.
  Off the projection it also accepts f within 10 times Kraft's 1E-6 of the projection's f (decided on #1727 after
  round e19, option (P1)): the general limit's absolute stops, which scipy makes at the same point (seed 385268,
  pinned against scipy under f scaled by 1 and 1 ± 1E-12).
- `tests/tools/generate_forward_difference_reference.py` writes `tests/engine/fixtures/forward-difference-reference.json`:
  scipy's approx_derivative gradients at points across decades and either sign, with bounds on none, one or both
  sides, at or beside the point and narrower than the step. `tests/engine/test_forwardDifference.ts` matches them to
  the bit, and tests the step, the box, f's domain and #NUM! by hand.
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
