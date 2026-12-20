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

- The multiplier allowance stays as on main. The cycle is closed where it happens. In exact arithmetic, releasing a
  working inequality whose multiplier is negative lets the next step move away from it (Nocedal and Wright,
  Theorem 16.5). So a step that the row just released blocks within its own length's rounding shows that the
  release was rounding. The search puts that row back, keeps it out of `leavingConstraint` until x moves, and reads
  the next candidate, or stops as optimal. The rule is `isRoundingRelease` in `rounding-release-math.ts`, a pure
  function. `activeSetSearch` records the row it released and the rows kept on rounding.
- Rejected (review rounds 1 and 2): widening the allowance by the solve's error, in three forms (a share of each
  gradient entry, the residual in magnitude term by term, the signed exact correction). Each form hid a real negative
  multiplier somewhere, or still fell one rounding short where reach itself lost digits.
- Tests pin the #305 program and the review's programs: the ones that must still release, and the ones that must stop
  at 0. The rule is tested in both directions.

## Scope

- Only the step that follows a release. #292 (a real negative multiplier hidden by the allowance) is left as it is,
  and so are its pinned cases. #229 and #293 are untouched.
- Verified by an old-against-new run of `solveQuadraticProgramWithMultipliers` over generated programs: plain ones,
  ones with the objective and rows scaled, and ones with c shifted along the equality normals.
