# feat-82: SURVREG, parametric accelerated failure time models

Issue: receptron/agentcalc#82 (split from receptron/GUIChatPluginSpreadsheet#1732).

## What

`SURVREG(durations, events, covariates, [distribution], [part])`: the accelerated failure time regression
log T = x·β + β₀ + σ·W that lifelines 0.30.3 fits with `WeibullAFTFitter` (W the smallest extreme value),
`LogNormalAFTFitter` (W normal) and `LogLogisticAFTFitter` (W logistic), each with its defaults: an intercept
on the scale, the shape a constant.

- `part` "summary" (the default): a row per covariate (x1, x2, …), the intercept and the shape parameter as
  lifelines reports it (log(rho), log(sigma), log(beta)), each with the coefficient, standard error, z, p and
  95% interval (the engine's statsmodels-style table, z reference); then the log-likelihood and AIC. The
  corner cell names the distribution.
- `part` "predict": a column, one row per covariate row, the median survival time lifelines' `predict_median`
  gives. A row with a blank covariate is blank; a row whose duration or event is blank (left out of the fit)
  is still predicted, so new subjects can be scored beside the data.

## Rules (pure, own files)

- `survreg-laws.ts`: each law's log density and log survival at a standardised log time u with the first two
  derivatives in u, its median, and the sign that turns log σ into lifelines' shape parameter. The normal
  survival's slopes go through the Mills ratio √(2/π)/erfcx(u/√2), finite where Q(u) underflows.
- `survreg-math.ts`: the fit. Newton's method (`newton-math.ts`' damped `maximise`) runs in b = β/σ, c = 1/σ,
  where the log-likelihood is concave for these log-concave laws, so the maximum is unique and reached from
  any start. Coefficients and covariance go back to (β, β₀, shape) by the delta method (exact at a stationary
  point). AIC = 2k − 2ℓ. Newton starts with no effects and c small enough that no |u| exceeds 1 (the Weibull's
  curvature e^u would otherwise swamp the rest).
  Newton stops when a step moves every parameter by at most 1e-13 of that parameter's standard error and no longer shrinks (it is
  no smaller than the step before, measured in the earlier step's standard errors), or when it is within the rounding of θ (`survreg-stop.ts`); the stop does not
  depend on the parameters' scale, and a fit that does not settle so within Newton's steps is `#NUM!`. The log-likelihood is an exact sum of its terms, and each entry of its gradient and information an exact sum of its products, rounded once; each subject's u is formed once in double, as lifelines and R form it, and that rounding is part of the contract.
  A maximum is accepted first where it is identified in the parameters Newton runs in; only where no preparation gives that is one identified in the
  reported parameters (which the log times' line only translates) accepted, since it cancels against the line. A median is e to the exact sum of its
  terms (each covariate as its slope in its own units times x less that slope times its centre, every product kept as its two exact parts at a power of two, and the sum rounded once), and the largest number where that overflows by the rounding of its largest term only; the reported intercept is the same exact sum at x = 0. The fit is prepared on the
  events first (covariate standards, the line); where that does not settle it is prepared on every subject, unless the events' residuals were all rounding, which no preparation can bound. A
  subject censored below the rest is left out of the start's reach. Where that start does not settle, Newton starts again by one rule (survreg-start.ts): the censored subjects whose curvature in the slopes (its law's times |x̃|²) outweighs all the events' are "strong" (at b = 0 its rank-1 curvature can swallow the events'); the fit without them gives the level and scale, and the slopes are those nearest its that hold every strong subject at the u where its own law's curvature times |x̃|² falls to one (bisection on u ≤ 0), a convex QP solved by QUADPROG's solver. Far durations take the log of their ratio to
  the first. The log times' line is refined eight times by fitting its
  own residuals (each residual summed exactly and rounded once), so an exact line leaves residuals at rounding. A residual departs from the line by one rule: its distance from the centre of the tested rows the line was fitted on exceeds 16 units in the last place of the larger of two roundings: that of the largest single term that enters it, its own (log time, level, each covariate's share) or that of any row the line was fitted on; and the rounding the line carries to it, Σ_k |h_ik|·ulp(the largest term of fitted row k) with h_ik = x̃_i·(X̃ᵀX̃)⁻¹·x̃_k (survreg-floor.ts), which bounds rounding magnified by extrapolation or nearly collinear covariates (the user's decision, rounds 54–55).
- `survreg-scaling.ts`: the fit runs on covariates centred and scaled over the events where they vary in them, else over all subjects (the centre the exact mean rounded once and the scale the power of two at or below the root mean square deviation, so deviations that balance still balance; moments formed in ratios, so they neither
  overflow nor underflow; a constant column keeps spread 1) and on log times taken relative to the first event's duration (log1p,
  so durations far from 1 keep their differences), less their least-squares line (with its constant) on the covariates — the events' line where they identify it, else
  all subjects' — scaled by the
  spread of what is left: the log time is then uncorrelated with the covariates, so a strong effect does not tie
  the scale to the slopes in the information. The scale is the events' residual spread where they vary, else that of the events with the subjects censored at
  or above the lowest event (a subject censored below an exact event line only gains as σ → 0, so it cannot bound the likelihood; early
  censoring barely moves the fit), and residuals that each lie within 16 units in the last place of the largest term they are formed from (a log time, the level or a covariate's share of the line), or of the rounding the line carries to it from its fitted rows, whichever is larger, of their centre (log times, level and covariate shares; durations on an exact line) are `#NUM!` unless subjects censored at or above the events' exact line bound σ, in which case the fit is prepared on the events with them (the rounding a row receives is first checked against a triangle-inequality bound that needs no pairs of rows, so the exact sum is formed only for rows near the floor). A
  covariate whose distance from its centre overflows has its deviations formed at a quarter scale and its spread taken there by the same rule; where the power of two at or below the root mean square deviation lies below the smallest double, the spread is the power of two at or below the largest deviation.
  Durations within a factor 2 of the first use log1p, others a difference of logs. Offsets and units do not decide
  whether Newton settles. Coefficients
  and errors go back to the data's scale row by row (a huge slope error does not overflow into the others; z and p are formed per covariate spread, so a subnormal slope does not round them), and
  medians are evaluated on the fitted scale (a covariate with no effect adds nothing, however far it lies; each enters as slope·x − slope·m, its slope kept at a power of two).
- `survreg.ts`: the handler; durations, events and covariates read through COXPH's `coxSubjects`.

## Numerical scope

Double precision, with:

- normal (not subnormal) inputs;
- censored subjects within about 1e10 of the events' spread in covariates and log times;
- fits that settle within the shared 100-step Newton limit (`newton-math.ts`), each step measured against its parameter's standard error; outside it the answer is `#NUM!`;
- a known limit, not a bound (the user's decision, round 45, replacing the slope-error bounds of rounds 43 and 44): in a design dominated by censored subjects' tails, with a very flat slope, Newton can creep in steps so small against that slope's growing standard error that the stop accepts them short of the maximum, and that slope's coefficient, standard error, z, p and interval then answer from where it stopped. Rescaling the log times moves such a design inside any bound on the error, so none is set; the three creeps found are pinned at what they answer.
- a range limit (the user's decision, round 46): a fit where any parameter's variance on the fitted scale passes the largest number is `#NUM!`, even where its standard error would be one (in practice slope standard errors past about 1e153). Two such fits are pinned at `#NUM!`. Widened (round 53): a variance that passes the largest number only on its way to the data's units leaves that coefficient's error, z, p and interval cells as errors, and the intercept's too, with the coefficients kept; one such fit is pinned (test_survregLimits.ts).
- a centring limit (the user's decision, round 49): covariates keep their balance about the centre only where each deviation from it is a double; a column whose values span more than 53 bits about their centre rounds in that subtraction, and its slope answers from the rounded deviations. One such fit is pinned at its current answers.
- an underflow limit (the user's decision, round 52): a subject whose law terms underflow to 0 adds nothing to the fit, even where their product with its covariates would be representable (in practice slope standard errors past about 1e149). Two such fits are pinned at their current answers (test_survregLimits.ts).

Inputs outside this scope may answer `#NUM!`; review findings outside it are declined with a reason.

## Errors

- Argument errors in the order COXPH answers them: columns of different lengths (#N/A), then the first error cell,
  then per subject a negative duration (#NUM!) or an event flag or covariate that is not one (#VALUE!).
- A duration of 0 is #NUM! (its logarithm is taken).
- An unknown distribution or part is #VALUE! (read after the data, as COXPH reads ties).
- Fewer subjects than regression coefficients (covariates and intercept) is #NUM!, before the information matrix
  is built.
- No event is #DIV/0! (as COXPH); a fit that does not settle (σ running to 0, all durations equal, separated
  data) or covariates that are not identified (a constant or collinear column) #NUM!.
- A predicted median that overflows is #NUM!.

## Ground truth

`tests/tools/generate_survreg_reference.py` (PEP 723: lifelines 0.30.3, pandas 2.3.3, `uv run`): seeded
samples drawn from all three models and fitted with each. lifelines' default minimisers stop short of the
maximum (the log-logistic's by up to a part in a thousand in a coefficient), so the script also fits with
Newton-CG (lifelines' own fitter, its minimiser switched as lifelines' convergence advice suggests) and keeps
the higher log-likelihood.

## Tests (`tests/engine/test_survreg.ts`)

- Every fixture case through the sheet: coefficients, standard errors, log-likelihood, AIC and medians to a
  stated tolerance.
- Argument rules and errors both ways; the laws' derivatives against finite differences.
- Seeded properties (SURVREG_SEED): scaling all durations by k moves only the intercept by log k and the
  log-likelihood by −(events)·log k; shifting a covariate moves only the intercept.

## Docs

`docs/functions.md` (list entry and paragraph) and the registry description.
