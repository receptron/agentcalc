# test: MINIMIZE's half-space projection stop bound scales with f (#647)

## Finding

`MINIMIZE_SLSQP_SEED=36490` draws a half-space whose normal is short, so the projection of the target lies far off
and f = √(1 + ‖x − t‖²) is large there. The engine stops on the boundary a little along it from the projection, with f
just over the test's fixed allowance of Kraft's accuracy above the projection's f. scipy's SLSQP (1.18.1, default
ftol) on the same program stops at the same point after the same number of evaluations, so the engine is not wrong.

f's curvature along the boundary at the projection is 1/f, while B starts as the identity: each step falls short by
that ratio, and Kraft's absolute test (a step's change of f below its accuracy) fires at a gap above the minimum that
grows with f. A fixed number of shares of the accuracy is not the bound of that stop.

## Fix (test only)

`assertProjected` allows KRAFT_STOP_SHARES of the accuracy times the projection's f. f ≥ 1, so near projections keep
the old allowance. The engine is unchanged.

## Tests

- The seed's program, pinned in "cases the generated programs once failed": red under the fixed allowance, green
  under the scaled one.
- A seed sweep of the generated projection test (run locally, not committed) found no stop past the new allowance.
