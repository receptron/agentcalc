# fix: GPR's fit goes on past scipy's ftol stop, to the gradient (#245, #201)

## Observed

The generated property "fits to a maximum: no small move of a hyperparameter within the bounds raises the
likelihood" in `tests/engine/test_gaussianProcessFit.ts` failed at random seeds on every kernel, on PRs that do not
touch GPR. Every seed reported on #245 and #201 reproduces on main.

## Cause: the search stops short of a maximum (an engine defect)

Each failing trial was traced with the search instrumented (scratch only):

- The fit never stopped on the gradient. It stopped on scipy's ftol rule (one step lowering −log likelihood by at
  most `1e7·ε` of it) with the projected gradient far past gtol.
- The probe's rise is many orders of magnitude above the likelihood's rounding, so it is no floating-point noise.
- Searching on from the stop raises the likelihood in every case, sometimes by whole units.
- The stop is not at any local maximum, so it is not a different maximum either.

The mechanism: on a flat ridge (amplitude against noise, a length scale with little effect) the inverse Hessian
BFGS learned elsewhere shrinks the step to almost nothing, so one step barely lowers the value and ftol ends the
search. scikit-learn stops early on the same tables too, usually with a ConvergenceWarning. Its stopping points do not
match the engine's, because the two searches follow different paths. Example, seed 158066, trial 0 (Matérn):
the likelihood was −12.7136 at the stop, scikit-learn reaches −11.6141, and the fixed fit reaches the same.

## Fix

- `projectedBfgs` takes a stop rule. The default, `SCIPY_STOP`, is scipy's L-BFGS-B, unchanged.
- `gpFitted` uses `TO_THE_GRADIENT`: no ftol, and a step that barely lowers the value under a learned inverse
  Hessian starts it afresh at the identity instead of ending the search. The search then ends only where the
  projected gradient is within gtol, where a step along the gradient itself lowers nothing, or on scipy's budgets.
  Up to the point where scipy's ftol would stop, the path is scipy's own, so a fit that stopped on the gradient is
  unchanged.

Two first attempts were dropped:

- Restarting the scipy-rule search from its stop while a restart lowered the value by more than ftol. It left fits
  with the gradient still past gtol, because a fresh start's first step along a small gradient lowers the value by
  about the gradient's square, which can be below ftol.
- Dropping ftol alone. BFGS's learned curvature can shrink a step until it lowers nothing at all, with a large
  gradient left, which is why a stalled step now restarts the curvature estimate.

## The property, restated from the stop rule

The old threshold, a rise of 1e-7 of the likelihood, was not derived from anything. A fit that stops on the
gradient promises that no log hyperparameter's slope is past gtol. A move of h may therefore rise by gtol·|h| to
first order, plus two terms:

- On a ridge or a bound face the likelihood can curve up along a coordinate at such a stop. The probe measures that
  second-order part from the pair of opposite moves and sets it aside.
- The rounding of the two likelihoods compared. `tests/engine/gprLikelihoodRounding.ts` bounds it to first order:
  ½ Σ |ααᵀ − K⁻¹|ᵢⱼ · |δKᵢⱼ|, where each correlation's relative rounding is a few ε times what its formula
  amplifies. For the rational quadratic that is α, because the formula raises a rounded base to the power α. For the
  RBF and Matérn kernels it is the scaled distance in the exponent. The bound only matters for a rational
  quadratic with α near its upper bound. There, for example at seed 100627 with α at 1e5, the likelihood is
  jagged at the 1e-7 level and the analytic gradient points the wrong way.

## scikit-learn parity

The scikit-learn fixtures (clean cases only) still match within their tolerances. One pinned test, a single point
with amplitude 45000, documented scikit-learn stopping on ftol one step from the start. The engine now goes on to
the gradient there, so that test checks that the likelihood rises past scikit-learn's and the noise's slope ends
within gtol.

## Verification

- Every seed on #245 and #201 passes.
- The property over many seeds per kernel, run sequentially, with a scratch sweep that forces the kernel.
- Break-verify: with the old fit restored, the test fails on the reported seeds.
- A differential of main's fit beside the new one over generated tables. Every changed fit has a higher
  likelihood.
