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

- Each multiplier's rounding also carries the solve's own error. With the working normals N of full column rank, the
  exact λ of Nᵀ·λ = −g is the computed one plus Σ_k reach_k·r_k, where reach_k is the shifted equations' solve for a
  unit change of g_k and r the exact residual at the computed λ. That correction is summed exactly and signed (terms
  that cancel cancel), and allowed a few ε of its own terms for the rounding of reach. The gradient's noise is carried
  separately, as before. The rule lives in a pure function in its own file (`multiplier-rounding-math.ts`) and
  `workingMultipliers` adds it.
- Rejected: a few ε of each gradient entry times its largest reach (hid #292's pinned 2^45 multiplier), and the
  residual carried in magnitude term by term (cancelling contributions added up and hid a −2 multiplier below #292's
  threshold; a one-unit shortfall still cycled).
- Tests pin the #305 program, the review's cancelling-equality programs in QUADPROG and MINIMIZE, the one-unit
  shortfall program, and the rule in both directions.

## Scope

- Only the allowance a multiplier must pass to leave the working set. #292 is the other side of the same allowance (a
  real negative multiplier read as 0 beside large gradient entries); this change does not address it, and the
  residual-based allowance leaves its pinned cases as they were. #229 and #293 are untouched.
- Verified by an old-against-new run of `solveQuadraticProgramWithMultipliers` over generated programs.
