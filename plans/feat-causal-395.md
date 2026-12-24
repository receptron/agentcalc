# Causal inference: PROPENSITY, TREATMENT.EFFECT, DID (#395)

Two PRs, each revertable on its own: PR 1 PROPENSITY and TREATMENT.EFFECT ("Part of #395"), PR 2 DID ("Closes #395").

## PR 1 decisions (Codex consult)

- `TREATMENT.EFFECT(y, treat, covariates, [method], [part])`, as statsmodels'
  `TreatmentEffect(OLS(y, X), treat, results_select=Logit(treat, X).fit())`. method `"aipw"` (default), `"ipw"`, `"ra"` or `"ipwra"`; part `"ate"`
  (default), `"att"` or `"atc"`, in any case. `"aipw"` with `"att"` or `"atc"` is `#VALUE!` (statsmodels has no such
  estimate). No has_header.
- Output: a header row `""`, `coef`, `std err`, `z`, `P>|z|`, `[0.025`, `0.975]`; rows ATE (ATT, ATC by part), POM0,
  POM1, the potential outcome means over the part's population; then `No. Observations`.
- Point estimates are statsmodels' closed forms. Standard errors are the sandwich of the stacked, exactly identified
  estimating equations (POM0 and POM1, the arm regressions the method uses, the logit scores the method uses), HC0 with
  each moment centred on its mean: V = G⁻¹ S G⁻ᵀ / n with G the analytic Jacobian, summed in place. Each error is
  √(Σᵢ IFᵢ²) / n with IFᵢ = c·G⁻¹(ψᵢ − ψ̄), each IFᵢ divided by the largest before squaring, so no error comes from
  subtracting covariances and small influences are not squared away. statsmodels
  differentiates numerically, so the reference agrees to about six significant digits rather than to rounding.
- Scale: each covariate brought near 1, centred, and brought near 1 again; each arm regression in its own basis, the
  covariates centred on that arm's rows as its fit weights them; each arm's outcomes taken about the outcome of its heaviest row in its fit (its origin) and
  brought near 1 in that arm's own units, all by powers of two. Each POM is its arm's origin plus its estimate about
  it, the effect the origins' difference plus the estimates' difference, held as scaled numbers; z, p and the interval
  are formed from those before rounding into y's units. An estimate or error that is not finite there is #NUM!.
- Exact fits: an effect that is exactly 0 by construction (outcomes an exact common affine function of the covariates)
  can answer rounding-level estimates and errors, as statsmodels does; not special-cased.
- A row's propensity counts only through its own arm's probability, p and 1 − p each taken from its own side of the
  logistic, so the other arm's probability rounding to 0 (a treated row's p rounding to 1) does not refuse the fit.
- No clipping. statsmodels clips the propensity to [0.01, 0.99] (ipw, aipw) or [0.001, 0.999] (ipwra) inside its
  variance moments only, and its optimiser can then move the reported estimates. The ordinary reference cases keep every
  propensity inside those bounds; steep cases cross both, against statsmodels' own moments with the clip turned off.
  Documented as a deviation.
- statsmodels' `ipw_ra` results slice the propensity parameters as the last six, so they run only with five covariates.
  The generator uses statsmodels unpatched for five covariates and, for other widths, replaces that one slice with the
  propensity model's parameter count, checking that the line it replaces is there.
- `PROPENSITY(treat, covariates)`: each row's fitted probability, laid out as treat, from the same prepared logit design TREATMENT.EFFECT weights by (so it does not depend on a covariate's origin or a power-of-two change of its units; LOGIT.PREDICT on main depends on a large covariate's units: #511). Other changes of units can alter rounding, which near-collinearity amplifies; the guarantee was narrowed to that with Codex in review.
- Refusals: a cell that is not a number `#VALUE!`; covariates of a shape that does not fit y `#REF!` (as OLS); treat of
  another shape than y `#N/A`; treat other than 0 and 1 with both present `#NUM!`; a model the method uses that is
  unidentified or does not settle (separation, a rank-deficient arm, an arm with no more rows than the constant and
  covariates) `#NUM!`.

## PR 2 decisions (Codex consult)

- `DID(y, treated, post, [covariates], [cluster], [event_time])`: OLS of y on a constant, treated, post, treated·post
  and the covariates (pyfixest `feols("y ~ treated*post + x")`), the full coefficient table with `treated:post` the
  estimate, then `No. Observations`, `Df Residuals` (and `No. Clusters`). iid errors with t(n − k); with cluster CRV1,
  G/(G − 1)·(n − 1)/(n − k), with t(G − 1), as pyfixest.
- event_time: a common-adoption event study, an integer relative period on every row (controls too), post agreeing with
  event_time ≥ 0: y on treated, 1[event_time = k] and treated·1[event_time = k] for every k ≠ −1, and the covariates.
  Staggered adoption (did2s) needs unit and time ids and is left to its own function.

## Files

- `src/engine/functions/treatment-effect-math.ts`: the fits and the closed-form estimates (pure).
- `src/engine/functions/treatment-effect-weights-math.ts`: weights per part and method, with their derivatives (pure).
- `src/engine/functions/treatment-effect-sandwich-math.ts`: estimating equations, Jacobian and sandwich (pure).
- `src/engine/functions/treatment-effect-scale-math.ts`: the units the fit works in, and the answers carried back (pure).
- `src/engine/functions/treatment-effect-inference-math.ts`: z, p and the interval from scaled numbers (pure).
- `src/engine/functions/treatment-effect.ts`: arguments, the table, registration; PROPENSITY too.
- `tests/tools/generate_treatment_effect_reference.py`, its fixture and `tests/engine/test_treatmentEffect*.ts`.
- `docs/functions.md`, `docs/ChangeLog.md`, `docs/engine.api.md` if it moves.
