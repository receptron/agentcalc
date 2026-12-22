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
- What the refinement is permitted to do (review rounds 1–2, restated as a permitted rule after three findings on it):
  the refined point is kept only where it meets every stated row within its allowance, misses no stated row more than
  the point did (exact excess, beyond 64ε of the row's terms), its objective is finite, and the multipliers fitted
  there on the rows as given are finite and not negative on any inequality or box. Anything else answers the point
  as the search left it, as main does.
- `optimumOf` applies it after `onEveryRow`.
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
