# test: MINIMIZE's half-space projection stop bound scales with f (#647)

## Finding

`MINIMIZE_SLSQP_SEED=36490` draws a half-space whose normal is short, so the projection of the target lies far off
and f = √(1 + ‖x − t‖²) is large there. The engine stops on the boundary a little along it from the projection, with f
just over the test's fixed allowance of Kraft's accuracy above the projection's f. scipy's SLSQP (1.18.1, default
ftol) on the same program stops at the same point after the same number of evaluations, so the engine is not wrong.

The stop is Kraft's first-order test before the search: |g·d| below its accuracy. With B near the identity along the
boundary, a point u along it from the projection has |g·d| ≈ u²/f² while its f is ≈ u²/2f above the projection's, so
the gap that test stops at grows with the projection's f. A fixed number of shares of the accuracy is not its bound.

## Fix (test only)

`isProjectedStop` judges a stop: the row met to Kraft's accuracy, checked apart from f; then the projection, or f within KRAFT_STOP_SHARES of the accuracy times the projection's f. An inside
target (f = 1 there) keeps the old allowance; it grows with f. The engine is unchanged.

## Tests

- The seed's program, pinned in "cases the generated programs once failed": red under the fixed allowance, green
  under the scaled one.
- The verdict rejects that stop moved out of the half-space, which the f allowance alone would pass (Codex round 1),
  and moved along the boundary past the allowance. A stop may sit just inside the boundary: the sweep found
  outside targets stopping a few accuracies inside it, so the row is checked one-sided.
- A seed sweep of the generated projection test (run locally, not committed) found no stop past the new allowance.
