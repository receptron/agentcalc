# fix: QUADPROG refines a full-rank vertex onto its working rows (#425)

## Problem

`tests/engine/test_quadraticProgramScale.ts` fails for `QUADPROG_SCALE_SEED=814020`, on main too. Trial 35's rescaled
program ends at the right working set (two equalities, the fifth variable's lower bound, two inequalities: a full-rank
vertex), but the last blocking move left the working rows a residual of the solve's rounding, which the other working
normals amplify. `optimumOf` returns the point as soon as every row is met within its allowance, and the large
multipliers turn that residual into an objective error past the exact verdict's allowance.

## Decision (Codex consult)

Engine, not test: the program is not ill-conditioned beyond the documented limits, and the exact optimum is
reachable. The test's tolerance, the generator and the stationarity tolerances stay as they are.

## Fix

- `quadratic-vertex-refinement-math.ts` (pure): where the working set holds as many constraints as x has entries, put
  x back on the working non-box rows (each held as an equality) with `correctedPoint`, the held boxes fixed; keep the
  result only if it still meets every stated row, else the point as it was.
- The refined point must stay optimal: no working inequality's multiplier negative beyond its rounding there
  (`leavingConstraint`, the search's own test). A working inequality the search counted as active within its
  allowance can be slack, and forcing it tight would leave the optimum (review round 1).
- `optimumOf` applies it after `onEveryRow`, and answers the unrefined point where the refined objective is not finite.
- `solveQuadraticProgramWithMultipliers` (SLSQP's subproblem) answers the same x and fits its multipliers there, not
  where the search ended (review round 1).
- `meetsEveryRow` is exported from `quadratic-feasibility-math.ts` and used by its existing checks.

## Tests

- `tests/engine/test_quadraticVertexRefinement.ts`: the pure rule both ways (vertex corrected, non-vertex and box-only
  unchanged, out-of-range working index, refinement that misses a stated row kept as it was), and the seed's program
  pinned against the exact verdict.
- `=QUADPROG(1,-1E110,1E200,1E200)` now answers the exact `[1, -1e110]` where it answered `[0.9999999999999999,
-9.999999999999999e109]`.
- Differential against main over generated programs (half of them rescaled as the suite does): no program whose
  answer newly fails the exact verdict.
