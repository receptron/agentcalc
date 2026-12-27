# fix: GLM binomial log summary where the fitted mean falls between two doubles (#804)

## Problem

A binomial log-link fit's summary (deviance, log-likelihood, Pearson χ²) reads y − μ and 1 − μ. Where the shares are
doubles and the maximum likelihood mean falls between two of them, μ's rounding is as large as the residuals: one row's
residual rounds to 0 and the other's to a whole step, and the summary is about twice the true one
(`=GLM(A1:A2,B1:B2,"binomial","log",FALSE,,,C1:C2)` over (2^125 − 2^115, 1, 2^125) and (2^125 − 2^115 + 2^72, 1,
2^125)). #798 takes the failure shares only where 1 − y has lost the counts' digits, which these rows have not.

## Change

Settled with Codex in a design consult on the issue, and reshaped after review round 1. The summary decisions live in
`glm-summary-tails-math.ts` (pure).

- **A fit saturated over its groups of equal design rows** (as many groups as coefficients; a constant-only fit is one
  group) has each group's maximum at its own weighted mean. Where that mean is above ½, the summary takes it. Each row's
  residual q̄ − f comes from the failure shares' differences about the group's mean, (q̄ − c) − (f − c) with c the
  rounded mean. No rounded mean is read, and a group whose rows share their shares has a residual of exactly 0.
- **Any other fit**: a row also takes its tails where q − f holds the residual that y − μ lost. That means past q's
  rounding (the predictor's rounding Σ|x·β| through dq/dη = −μ, plus −expm1's) and away from y − μ by more than that
  rounding and √ε of itself. It is decided once for all rows that share a fitted share, so the rows about one fitted
  mean take one arithmetic. Within the predictor's rounding an exact fit keeps main's arithmetic, even where the slope
  cancels most of the constant.
- **The null model** takes the centred residuals at the overall mean wherever the fit's row took tails, so the fit and
  the null model read a row alike and the pseudo R² stays finite.
- With tails above ½, the deviance and the log-likelihood take both half deviances from d = q − f:
  −T·y·log1pmx(−d/y) for the success side. The failure side is −T·f·log1pmx(d/f) where q is within a factor of two of
  f, and the counts' own deviance from the ratio otherwise, where d/f near −1 would lose q/f's digits. Pearson's part
  takes the same residual. `binomialTerm.ts` exposes the saddle-point term from given half deviances.

## Tests

- `tests/tools/generate_glm_binomial_log_reference.py`, mpmath at 400 bits, at the exact maximum:
  - constant-only fits: the issue's rows and the same rows two and three steps apart; unequal weights; three rows;
    shares near 1/32 and near 3/4; and a fitted share far below one row's beside an all-success row;
  - two saturated two-group fits: halfway groups, and mirrored groups whose pseudo R² is 0;
  - a three-group line that is not saturated. Its q comes through rounded coefficients, so it is compared to a
    tolerance set by the square of q's rounding over the residual.
- An exact two-group fit whose slope cancels most of the constant: deviance and Pearson 0, and main's log-likelihood.
- `tests/engine/test_glmSummaryTails.ts`:
  - the predictor's rounding keeping an exact fit;
  - one decision per fitted share;
  - the centred residuals and their weights;
  - the groups' maxima.
- #798's exact-fit and near-perfect tests are unchanged.
