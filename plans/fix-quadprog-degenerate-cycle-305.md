# Fix: QUADPROG is #NUM! where a multiplier that is exactly 0 is solved as a tiny negative (#305)

## Problem

`=QUADPROG({25,14,28;14,8,16;28,16,32},{0,-5,0},{4,1,-3;4,1,3;-1,0,0},{2;1;0},{-1,3,4},0,{-2,1;-2,0;0,0})` is `#NUM!`.
Its only feasible point is x = 0 (scipy's `linprog` puts every coordinate's minimum and maximum at 0), so the answer is
x = (0, 0, 0) with objective 0, and the KKT multipliers exist (5 on x₂ ≤ 0, 0 elsewhere).

The search starts at 0 holding the equality and the sides x₂ ≤ 0 and x₃ ≥ 0, a full-rank set. Two multipliers are
exactly 0, but the least-squares solve returns them as a negative of the order of the solve's own rounding of the
nonzero one. `workingMultipliers` gives each multiplier only the rounding the gradient's noise carries into it; the
gradient entries those multipliers rest on are exactly 0 with no noise, so the allowance is far below the solve's
rounding. `leavingConstraint` drops x₃ ≥ 0, the step in the freed direction is rounding, the same side blocks it at
length 0, and the search cycles to the move budget.

The generated-program suite `tests/engine/test_quadraticProgramMultipliers.ts` draws a seed per run, so CI meets this
at random.

## Change

- The multiplier allowance stays as on main. A release is answered as rounding only when all of these hold:
  - The row just released stops the very next step before it moves. It blocks first, within the length's rounding,
    and short of the full step a non-ray takes (`isRoundingRelease`, `rounding-release-math.ts`).
  - With that row held again, x is an exact KKT point (`isExactKktVertex`, `exact-kkt-math.ts`). x meets every row,
    and lies on every held row and every equality, exactly as the doubles are stored (`residualSign`). The held rows
    are n independent rows over n variables. Every held inequality's multiplier is exactly 0 or more
    (`exactMultiplierSign`: Cramer's rule, with each double read bit for bit, each row scaled by a power of two to
    whole numbers, Q·x + c summed exactly, and Bareiss determinants in BigInt). For Q positive semidefinite such a
    point is a minimum, so the search answers it at once.
  - QUADPROG's own program only, and only where that program is the given one exactly (`isExactProgram`): Q is
    exactly symmetric and positive semidefinite as stored (`isExactlySemidefinite`, symmetric Bareiss elimination in
    BigInt), and no row loses a digit to its scaling to a unit row (`scalesLosslessly`). QUADPROG accepts a Q that
    curves down within rounding, and a scaled row can drop an entry; either can make an exact KKT point of the
    search's program no minimum of the given one (review round 8).
  - Only where the caller opts in (`SolveOptions.certifyRoundingRelease`). QUADPROG's handler is the only caller that
    does. `MINIMIZE`'s SLSQP subproblems and `SURVREG`'s start build their own programs and stay on main's path, bit
    for bit (review round 9).

  Where any condition fails, the search takes main's step. Nothing is carried to later moves.

- At a certified point, the objective is ½·xᵀ·Q·x + c·x summed exactly over the given Q and rounded once
  (`exactObjective`), since the terms can cancel past a rounded Q·x (review round 9). Each held row's multiplier is its
  exact value on the row as given, det Aⱼ / det A by Cramer's rule in BigInt, rounded once (`exactMultipliers`); one
  that rounds to infinity makes the multiplier helper `#NUM!`, while QUADPROG, which spills no multipliers, still
  answers x and the objective (review round 11). A refit in doubles, rescaled through a row's
  power-of-two scaling, could come out wrong in sign or size, infinite included (review rounds 9 and 10). The search
  checks the certificate only where the caller opted in, so other callers do no BigInt work (review round 10).

- Rejected (review rounds 9 and 10): refitting the multipliers in doubles at a certified point, then patching the exact
  zeros. Round 10 found nonzero multipliers wrong in the same way; the rule is now the exact value for every held row.
- Rejected (review round 9): the certificate on every caller's program. It also reached `MINIMIZE` and `SURVREG`.
- Rejected (review round 8): the certificate on the search's program alone, without the exact-program condition above.
- Rejected (review rounds 6 and 7): putting the row back and keeping it out of later releases, even with exact checks
  on the released row and, at the answer, on every held row's sign. A kept row was freed by a later step before the
  final check, the check ignored rows outside the working set, and one chosen basis at a degenerate vertex refused
  main's correct answer. The certificate above replaces all of it.
- Rejected (review rounds 3 to 5): the self-block alone, and the self-block with a rounded sign test. Each round found
  a program where a rounded step turned back toward a truly negative multiplier, and main's `#NUM!` became a false
  optimum.
- Rejected (review rounds 1 and 2): widening the allowance by the solve's error, in three forms (a share of each
  gradient entry, the residual in magnitude term by term, the signed exact correction). Each form hid a real negative
  multiplier somewhere, or still fell one rounding short where reach itself lost digits.
- Tests pin the #305 program and every review program except the two-row cycle left out of scope below: those that
  must stop at 0, and those that must keep main's answer or error. Each part of the certificate is pinned by a program
  that fails without it.

## Scope

- Only a release that the very next step undoes, at a point that is an exact KKT point. A cycle through two or more
  rows at one point (review round 3: four variables, two rows alternately released and met at length 0) is `#NUM!` on
  main and here alike, and is left for a separate issue.
- Only the step that follows a release. #292 (a real negative multiplier hidden by the allowance) is left as it is,
  and so are its pinned cases. #229 and #293 are untouched.
- Verified by an old-against-new run of `solveQuadraticProgramWithMultipliers` over generated programs: plain ones,
  ones with the objective and rows scaled, and ones with c shifted along the equality normals; and degenerate vertices
  (more rows than variables tight at one integer point), with c lifted along a tight row and with a translated row a
  small slack off a large rhs. A third set perturbs every pinned program (variables permuted, rows and objective scaled
  by small integers, c nudged, far box sides widened); it reaches the certificate, and each changed answer's x is checked
  against every row, and its objective against the exact optimum found by enumerating every active set in rational
  arithmetic over the stored doubles (the script is posted on the PR). The oracle also checks that Q is exactly
  symmetric, that the reported objective is f(x) rounded once, and that every multiplier is finite and every
  inequality multiplier is 0 or more, and, within a relative tolerance on the rounded weights, that x and the multipliers
  satisfy stationarity (a box side may carry the rest) and complementarity on the rows as given.
- `MINIMIZE` and `SURVREG` are checked end to end on main and here: every such formula the test suites hold gives the
  same answer.
