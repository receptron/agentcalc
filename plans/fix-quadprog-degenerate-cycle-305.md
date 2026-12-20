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

- The multiplier allowance stays as on main. A release is taken back as rounding only when both of these hold:
  - The row just released stops the very next step before it moves. It blocks first, within the length's rounding,
    and short of the full step a non-ray takes (`isRoundingRelease`, `rounding-release-math.ts`).
  - x lies exactly on the released row and on every working row: normal·x − rhs is 0 for the doubles as stored
    (`isExactlyOn`). A row merely within rounding of x can have real slack, and leaving it a real descent (review
    round 6). With the next condition, the undo is permitted only at an exact KKT vertex.
  - The released row's multiplier is exactly 0 or more at x, where the working set with that row held is n
    independent rows over n variables (`exactMultiplierSign`, `exact-multiplier-sign-math.ts`). Cramer's rule gives the
    sign from two determinants. Every double is read bit for bit, each row is scaled by a power of two to whole
    numbers, and the determinants are taken by Bareiss elimination in BigInt, so the sign is exact. Q·x + c is summed
    exactly.

  Where any condition fails, the release stands exactly as on main. A vertex reached by taking a release back is
  answered only if every working inequality's multiplier there is exactly 0 or more; otherwise the search is `#NUM!`,
  as main is on such a program. The rounded allowance can hide another row's real negative there (#292's region,
  review round 6). A row taken back is kept out of
  `leavingConstraint` while the working set stays the one it was kept in, and any step frees it.

- Rejected (review rounds 3 to 5): the self-block alone, and the self-block with a rounded sign test. Each round found
  a program where a rounded step turned back toward a truly negative multiplier, and main's `#NUM!` became a false
  optimum.
- Rejected (review rounds 1 and 2): widening the allowance by the solve's error, in three forms (a share of each
  gradient entry, the residual in magnitude term by term, the signed exact correction). Each form hid a real negative
  multiplier somewhere, or still fell one rounding short where reach itself lost digits.
- Tests pin the #305 program and the review's programs: the ones that must still release, and the ones that must stop
  at 0. The rule is tested in both directions.

## Scope

- Only a release that the very next step undoes. A cycle through two or more rows at one point (review round 3: four
  variables, two rows alternately released and met at length 0) is `#NUM!` on main and here alike, and is left for a
  separate issue.
- Only the step that follows a release, and the answer at the vertex it leads to. #292 (a real negative multiplier hidden by the allowance) is left as it is,
  and so are its pinned cases. #229 and #293 are untouched.
- Verified by an old-against-new run of `solveQuadraticProgramWithMultipliers` over generated programs: plain ones,
  ones with the objective and rows scaled, and ones with c shifted along the equality normals; and degenerate vertices
  (more rows than variables tight at one integer point), with c lifted along a tight row and with a translated row a
  small slack off a large rhs.
