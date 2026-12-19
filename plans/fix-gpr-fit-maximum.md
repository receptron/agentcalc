# fix: GPR's generated property asks for a maximum scikit-learn's own fit does not promise (#245, #201)

## Observed

The generated property "fits to a maximum" in `tests/engine/test_gaussianProcessFit.ts` failed at random seeds on
every kernel, on PRs that do not touch GPR. Every seed reported on #245 and #201 reproduces on main.

## Cause: the property, not the fit

GPR follows scikit-learn's GaussianProcessRegressor: its start, its bounds, and scipy's L-BFGS-B stopping rules
(gtol on the projected gradient, ftol on one step's decrease, maxiter / maxfun). Each failing trial was traced with
the search instrumented (scratch only): the search stopped by ftol, as scipy's rule says it should, at a point where a
small move of a hyperparameter still raises the likelihood. scikit-learn stops short on such tables too, often with a
ConvergenceWarning. Stopping there is scikit-learn's contract, so the property "no small move raises the likelihood"
asked for more than the fit promises, and failed wherever the drawn table had a flat ridge.

A sweep over generated tables on every kernel found each stop to be one of scipy's rules, holding where it was
reported, and never below the start's likelihood. The rare failed line searches (rational quadratic, a hyperparameter
at its bound) reach the same likelihood and hyperparameters as scikit-learn 1.10.0 on the cases checked.

## Fix: test what the fit promises

- `projectedBfgs` reports which of scipy's rules stopped it (`stop`), the value the last accepted step started from
  (`previousValue`), its accepted steps and evaluations (`iterations`, `evaluations`), and the evaluations counted when
  the last step was accepted (`evaluationsAtLastStep`). `freshStepFails` reruns one line search with fresh curvature
  from a point. None of it changes where the search stops.
- `gp-fitting-math.ts` exports the objective (`negativeLikelihood`), the box (`fittingBox`) and the start
  (`fittingStart`) that `gpFitted` already used, so a test can replay the search.
- `tests/engine/scipyStopRules.ts` re-checks the reported rule from outside: gtol (settled, projected gradient within
  scipy's gtol), ftol (settled, the last step lowered the value by no more than scipy's ftol relative to it), both only
  with the budget unspent, since the budget is checked first; budget (unsettled, maxiter reached or maxfun exceeded at
  an accepted step, whatever the slope). Each of these comes where the budget was last checked, right after an
  accepted step or at the start's own gtol check, so its final evaluation count must equal `evaluationsAtLastStep`.
  Line search (unsettled, past gtol, the last accepted step past ftol, and a fresh line search from the stop fails
  too, within the budget as scipy checks it: maxiter not reached and maxfun not exceeded at the last accepted step,
  since scipy checks maxfun only after an accepted step and the line search that fails after it may itself run past
  maxfun; #338).
- `tests/engine/gprScipyStop.ts` replays GPR's search. The generated property replaces "fits to a maximum": the
  formula's hyperparameters are the replayed stop's, and the reported rule holds there. "Never below the start" and
  the scikit-learn fixtures stay as they were.
- Pins: every seed reported on #201 and #245, and those met in other gate runs and review; fixed GPR tables that
  stop by gtol, ftol and a failed line search, pinned by rule only, since the kind can turn on Math's last bits across
  Node versions; and, in `test_projectedBfgs.ts`, each kind of stop on exact arithmetic with doctored stops that each
  clause alone rejects, and a line search that scipy and the engine both end past maxfun.

## Scope

- The fit is unchanged: main's `gpFitted` and the new one give bit-identical results over generated tables on every
  kernel (`git show origin/main:src/engine/functions/gp-fitting-math.ts` beside the branch).
- Left out, as separate features: a fit that goes past scikit-learn's stop to a better maximum, and a likelihood
  computed more accurately than scikit-learn's own formulas. Either changes answers that now match scikit-learn.
