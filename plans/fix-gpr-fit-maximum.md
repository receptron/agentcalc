# fix: GPR's fit settles only at a stationary point (#245, #201)

## Observed

The generated property "fits to a maximum" in `tests/engine/test_gaussianProcessFit.ts` failed at random seeds on
every kernel, on PRs that do not touch GPR. Every seed reported on #245 and #201 reproduces on main.

## Cause: the search stops short of a maximum (an engine defect)

The engine's search is a projected BFGS that stops by scipy's L-BFGS-B rules. Its path is not L-BFGS-B's, so where it
stops differs from where scipy stops. Each failing trial was traced with the search instrumented (scratch only):

- The fit never stopped on the gradient. It stopped on ftol (one step lowering −log likelihood by at most `1e7·ε`
  of it) with the projected gradient far past gtol.
- The probe's rise is many orders of magnitude above the likelihood's rounding at those points.
- Searching on from the stop raises the likelihood in every case, sometimes by whole units. The stop is no
  stationary point, so it is not a different maximum either.

The mechanism: on a flat ridge (amplitude against noise, a length scale with little effect), BFGS's learned
curvature shrinks the step to almost nothing, so one step barely lowers the value and ftol ends the search.
scikit-learn also stops early on most of these tables, usually with a ConvergenceWarning, at points of its own.

## Fix

- `projectedBfgs` takes a `StopRule`. The default, `SCIPY_STOP`, is unchanged. With `freshAfterStall`, a step that
  lowers too little under learned curvature restarts the curvature at the identity, and a stall along the gradient
  itself ends the search unsettled. Only the projected gradient within gtol is a settled stop. `isStationary` is
  exported.
- `stationarySearch` (new) runs `projectedBfgs`. Where it ends with the projected gradient past gtol (a stall, a
  failed line search, its budgets), rounds of `coordinateSweep` (new, values only, steps from 1 down to 2⁻²⁰ in
  each log hyperparameter, the best point kept) alternate with `projectedBfgs` from the best point. The rounds
  stop at a stationary point, or when a sweep lowers nothing or their own evaluation budget runs out: a best-effort
  exit.
- `gpFitted` uses it with `{ decreaseTolerance: 0, freshAfterStall: true }`.

Best-effort exits remain where the likelihood's double rounding exceeds what its remaining slope gives over any step.
For example, y = x on 0…9 with a rational quadratic: tiny moves change the likelihood by about 1e-3 in doubles, while
a 60-digit evaluation shows a smooth slope. There the fit stops at a point no coordinate step improves. In 60-digit
arithmetic too, that point has a higher likelihood than main's stop.

Two earlier attempts were dropped:

- Restarting the scipy-rule search while a restart lowered the value by more than ftol. It left gradients past gtol.
- Dropping ftol alone. Learned curvature can shrink a step until it lowers nothing, with a large gradient left.

## The property: stationarity, checked on the gradient

"Fits to a stationary point": the projected analytic gradient at the fit is within gtol, or, at a best-effort exit,
no step of the coordinate search's sizes along any one log hyperparameter raises the likelihood
(`tests/engine/gprStationarity.ts`). The first clause is the guarantee. The second is the engine's own exit
condition, checked from outside.

The earlier probe, with pair-averaged curvature and a per-kernel rounding allowance, is gone. Its rounding factors
were estimates, not bounds, and the pair average measured a central difference.

## scikit-learn parity

The clean scikit-learn fixtures still match within their tolerances. Two pinned tests document where the engine now
goes past scikit-learn's stop:

- A single point with amplitude 45000, where scikit-learn stops on ftol one step from the start.
- Points 1E154 apart with α 1E308, where the first slope overflows and scikit-learn stays at the start. The
  coordinate rounds lower the amplitude to its bound there, raising the likelihood.

## Verification

- Every seed on #245 and #201 passes.
- The property over many seeds per kernel, run sequentially, counting best-effort exits.
- A differential of main's fit beside the new one over generated tables: no fit loses likelihood.
- Pins: y = x on 0…7 and 0…9 (higher than main's stop, and main's stop fails the property); seed 158066's first
  table (likelihood above −12 and the gradient within gtol). With `freshAfterStall` false it fails.
