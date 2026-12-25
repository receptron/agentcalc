# test: projected BFGS's generated quadratics check scipy's stopping rule, not a fixed gap (#619)

## Finding

The generated test held the search's value within a fixed share of the clamped minimum's, claiming the gap an ftol
stop leaves is of the order of ftol. Neither stopping rule bounds it that way:

- `PROJECTED_BFGS_SEED=873`: a gtol stop within gtol of the upper bound its slope pushes into. scipy's L-BFGS-B stops at the
  same point; a slope into a bound within gtol of it leaves up to gtol times that slope.
- Seeds 767378, 2165, 4427, 4607, 4724: ftol stops after a step nearly across the slope lowered f by little or nothing. ftol bounds
  that decrease, not the improvement left in another direction. scipy's L-BFGS-B, stepping otherwise, reaches the
  minimum there: an optimisation-quality difference within the engine's contract (it stops by scipy's rules, not on
  scipy's path), filed as #657.

Codex was consulted on the design (engine restart, ε-active set, a port of L-BFGS-B's Cauchy point, or the test) and
recommended the test change, with the engine question kept as its own issue.

## Fix (test only)

Each generated stop is settled and scipy's rule holds there (`ruleHolds`), its value is f's at its point, the point is
in the box, and the value lies between the clamped minimum's and the clamped start's. At a gtol stop the gap is held
to what the rule leaves: g² / 4a for a slope within gtol, gtol·|g| for a larger one, which sits within gtol of its bound.
The six seeds are pinned. The engine is unchanged.

## Tests

- The pinned seeds pass; with the gtol gap bound set to 0, seed 873 goes red.
