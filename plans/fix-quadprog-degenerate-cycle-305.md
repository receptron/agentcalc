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
  Theorem 16.5). So when a step is blocked by the row just released, within its own length's rounding, the release is
  read as rounding. This is a heuristic, since the computed step itself rounds. The search puts the row back and keeps
  it out of `leavingConstraint` while the working set stays the one it was kept in. Any step taken frees every kept
  row, since a row joining at a fixed x can turn a kept multiplier truly negative. The rule is `isRoundingRelease` in
  `rounding-release-math.ts`, a pure function.
- Rejected (review rounds 1 and 2): widening the allowance by the solve's error, in three forms (a share of each
  gradient entry, the residual in magnitude term by term, the signed exact correction). Each form hid a real negative
  multiplier somewhere, or still fell one rounding short where reach itself lost digits.
- Tests pin the #305 program and the review's programs: the ones that must still release, and the ones that must stop
  at 0. The rule is tested in both directions.

## Scope

- Only a release that the very next step undoes. A cycle through two or more rows at one point (review round 3: four
  variables, two rows alternately released and met at length 0) is `#NUM!` on main and here alike, and is left for a
  separate issue.
- Only the step that follows a release. #292 (a real negative multiplier hidden by the allowance) is left as it is,
  and so are its pinned cases. #229 and #293 are untouched.
- Verified by an old-against-new run of `solveQuadraticProgramWithMultipliers` over generated programs: plain ones,
  ones with the objective and rows scaled, and ones with c shifted along the equality normals.
