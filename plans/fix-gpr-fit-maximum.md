# fix: GPR's fit goes past scipy's ftol stop only by rises rounding cannot explain (#245, #201)

## Observed

The generated property "fits to a maximum" in `tests/engine/test_gaussianProcessFit.ts` failed at random seeds on
every kernel, on PRs that do not touch GPR. Every seed reported on #245 and #201 reproduces on main.

## Cause: the search stops short of a maximum (an engine defect)

The engine's search is a projected BFGS that stops by scipy's L-BFGS-B rules. Its path is not L-BFGS-B's, so where it
stops differs from where scipy stops. Each failing trial was traced with the search instrumented (scratch only):

- The fit never stopped on the gradient. It stopped on ftol (one step lowering −log likelihood by at most `1e7·ε`
  of it) with the projected gradient far past gtol.
- Searching on from the stop raises the likelihood in every case, sometimes by whole units. The stop is no
  stationary point, so it is not a different maximum either.

The mechanism: on a flat ridge (amplitude against noise, a length scale with little effect), BFGS's learned
curvature shrinks the step to almost nothing, so one step barely lowers the value and ftol ends the search.
scikit-learn also stops early on most of these tables, usually with a ConvergenceWarning, at points of its own.

## A second cause, found in review: the likelihood's own rounding

The rational quadratic as scikit-learn writes it, `(1 + d²/(2αl²))^−α`, loses the low bits of a small `d²/(2αl²)` in
`1 + …`, and the power multiplies that loss by α. On low-noise tables the likelihood in doubles is then off by far
more than the rises a search finds: for x = 2i, y = i on 0…9 with the noise held at 1e-8, it reads 52.85 where the
60-digit value is 52.39. A search on those doubles alone (the coordinate rounds of an earlier version of this fix)
raised the double likelihood while lowering the true one.

## Fix

- `projectedBfgs` takes a `StopRule`. The default, `SCIPY_STOP`, is unchanged. With `freshAfterStall`, a step that
  lowers too little under learned curvature restarts the curvature at the identity, and a stall along the gradient
  itself ends the search unsettled.
- The rational quadratic has a log1p form, `exp(−α · log1p(d²/(2αl²)))`, through `correlations`, `gpFit`,
  `covarianceGradients` and `rationalTerms` (an optional `CorrelationForm`, the power form by default).
- `likelihoodRounding` (new): a first-order bound on the likelihood's rounding. Cholesky's factor is exact for
  `K + E` with `|Eᵢⱼ| ≤ γₙ₊₁ √(KᵢᵢKⱼⱼ)`, and under `E` the likelihood moves by `½ tr((ααᵀ − K⁻¹) E)`.
  `isTrustworthyGain` takes a gain only past both points' bounds.
- `trackingBest` (new): an objective that keeps the best finite value it was asked for.
- `risingStep` (new): the first step along one coordinate (sizes 1 down by halves to 2⁻²⁰, down then up) whose
  likelihood beats the point's past both bounds. Each probe asks for the value alone (one Cholesky). The rounding
  bound, which needs K⁻¹, is computed only where the value could be such a gain.
- `gpFitted`: scipy's stop first, as main stops (the incumbent). From there `projectedBfgs` goes on in the log1p
  form with `{ decreaseTolerance: 0, freshAfterStall: true }`, its best evaluation tracked. That point replaces the
  incumbent only where its log1p likelihood is higher by more than both bounds. Where the point kept has its log1p
  projected gradient past gtol, `risingStep` rounds follow until none rises, within a cap on rounds.

The earlier coordinate rounds on doubles alone are gone.

## The options, costed

- The coordinate rounds on doubles alone (the earlier version): they lost 60-digit likelihood on low-noise rational
  quadratics, by up to whole units.
- Dropping every value-only search, the gradient continuation ungated: it also lost 60-digit likelihood on a few
  low-noise rational quadratics. That came from the power form's rounding.
- The gated continuation without `risingStep`: no loss, but rarely it kept scipy's stop where the continuation's own
  gain was under the bound yet a single coordinate step rose past it, so the property failed at a few seeds.
- A sample of the rounding (the likelihood re-evaluated with the rows reordered), in place of the bound: it misses
  rounding that does not depend on the order, and let losses through.

## The property: stationarity, past rounding

"Fits to a stationary point": the projected analytic gradient at the fit, in the log1p form, is within gtol, or no
step along one log hyperparameter, from 1 down by halves to 2⁻²⁰, raises the log1p likelihood by more than both
points' bounds (`tests/engine/gprStationarity.ts`, its own implementation). That is the condition `risingStep`'s
rounds end on, unless their cap runs out first, in which case the property fails visibly.

## What stays open

The likelihood `"parameters"` reports is scikit-learn's, in the power form. On low-noise rational quadratics it can
sit far from the 60-digit value. A fit that rises in 60 digits can then read lower than main's in doubles. Reporting
the log1p value instead would leave scikit-learn's arithmetic and is not done here.

## scikit-learn parity

The clean scikit-learn fixtures still match within their tolerances. Two pinned tests document where the engine goes
past scikit-learn's stop:

- A single point with amplitude 45000, where scikit-learn stops on ftol one step from the start.
- Points 1E154 apart with α 1E308, where the first slope overflows and scikit-learn stays at the start. `risingStep`
  lowers the amplitude to its bound there, raising the likelihood.

## Verification

- Every seed on #245 and #201 passes.
- The property over many seeds per kernel, run sequentially.
- A differential of main's fit beside the new one over generated tables, low-noise rational quadratics among them,
  each fit's likelihood replayed at 60 digits (mpmath): no fit loses 60-digit likelihood.
- Pins against 60-digit values: x = 2i, y = i with low noise (scipy's stop kept, the double-only climb refused, a real
  climb on 16 rows taken though its double falls); y = x on 0…7 and 0…9; the log1p form and its α derivative at
  α = 1e5. Seed 158066's first table (likelihood above −12 and the gradient within gtol).
- Direct tests of the stop rules on `1e20 + x`, where a step's fall rounds away; unit tests of the bound, the gain
  test, the best-evaluation tracker, and `risingStep`'s calls (values alone, the bound only where it could pass).
