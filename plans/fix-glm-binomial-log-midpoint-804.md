# fix: GLM binomial log summary where the fitted mean falls between two doubles (#804)

## Problem

A binomial log-link fit's summary (deviance, log-likelihood, Pearson χ²) reads y − μ and 1 − μ. Where the shares are
doubles and the maximum likelihood mean falls between two of them, μ's rounding is as large as the residuals: one row's
residual rounds to 0 and the other's to a whole step, and the summary is about twice the true one
(`=GLM(A1:A2,B1:B2,"binomial","log",FALSE,,,C1:C2)` over (2^125 − 2^115, 1, 2^125) and (2^125 − 2^115 + 2^72, 1,
2^125)). #798 takes the failure shares only where 1 − y has lost the counts' digits, which these rows have not.

## Change

Settled with Codex in a design consult on the issue.

- `glm-tail-math.ts`: a row also takes its tails where q − f holds the residual that y − μ lost. The conditions:
  - both the mean and y are above ½, and both shares are positive;
  - q − f is past a few ulps of q's own rounding;
  - q − f differs from y − μ by more than √ε of itself, #798's threshold.

  At an exact fit, q − f is only q's rounding, so the row keeps main's arithmetic. The same rule reaches the null
  model's tails.

- With tails above ½, the deviance and the log-likelihood take both half deviances from d = q − f, as
  −T·y·log1pmx(−d/y) − T·f·log1pmx(d/f). Neither then reads the rounded mean. Pearson's part already takes its
  residual from q − f above ½. `binomialTerm.ts` exposes the saddle-point term from given half deviances.
- A constant-only fit whose counts give failure shares, and whose mean is above ½, takes its summary at the exact
  maximum. The mean is the outcomes' weighted mean and the failure share is the failure shares' weighted mean, both
  the null model's. This generalises the shared pair, which took that only where every row shared its shares.

## Tests

- `tests/tools/generate_glm_binomial_log_reference.py`, mpmath at 400 bits:
  - the issue's fit, and the same rows two and three steps apart, at the exact mean (constant-only);
  - a two-group slope fit whose groups' means each fall between two doubles. This one is compared to a tolerance
    set by the square of q's rounding over the residual, because its q comes through rounded coefficients.
- #798's exact-fit and near-perfect tests are unchanged.
