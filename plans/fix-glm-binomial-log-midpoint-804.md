# fix: GLM binomial log summary where the fitted mean falls between two doubles (#804)

## Problem

A binomial log-link fit's summary (deviance, log-likelihood, Pearson χ²) reads y − μ and 1 − μ. Where the shares are
doubles and the maximum likelihood mean falls between two of them, μ's rounding is as large as the residuals: one row's
residual rounds to 0 and the other's to a whole step, and the summary is about twice the true one
(`=GLM(A1:A2,B1:B2,"binomial","log",FALSE,,,C1:C2)` over (2^125 − 2^115, 1, 2^125) and (2^125 − 2^115 + 2^72, 1,
2^125)). #798 takes the failure shares only where 1 − y has lost the counts' digits, which these rows have not.

## Change

Settled with Codex in a design consult on the issue, and reshaped after review rounds 1 and 2. The summary decisions
live in `glm-summary-tails-math.ts` (pure).

- **Where the counts fix the maximum**: the rows are grouped by their design row. The fit's maximum is known from the
  counts where every group has its own coefficient (as many groups as coefficients; a constant-only fit is one group),
  or where a constant column exists and every column's score Σx·(s − T·P) is exactly 0 at the pooled share P. The
  second case covers groups sharing one share and symmetric designs whose shares differ. Each group's share Σs/ΣT is
  then exact in BigInt, the doubles read as integers over their smallest power of two. Each row's mean, fitted
  failure share 1 − share, observed failure share (T − s)/T and residual s/T − share are rounded once from it, on
  either side of ½. Round 2 found that centring rounded failure shares, or reading a rounded mean, still lost the
  residual; this replaces both.
- **The likelihood gain**: where the counts fix the maximum, the fit carries the log-likelihood it gains over the null
  model, Σ T·KL(share at the maximum ‖ P), formed from the shares' exact difference. The pseudo R² reads it, because
  the difference of two rounded log-likelihoods can lose or reverse a gain far below their ulps.
- **Any other fit**: a row also takes its tails where q − f holds the residual that y − μ lost. That means past q's
  rounding (the predictor's rounding Σ|x·β| through dq/dη = −μ, plus −expm1's) and away from y − μ by more than that
  rounding and √ε of itself. It is decided once for all rows that share a fitted share, so the rows about one fitted
  mean take one arithmetic. Within the predictor's rounding an exact fit keeps main's arithmetic, even where the slope
  cancels most of the constant. Where every mean is its row's share, the fit is exact as μ reads it; q's distance
  from f is then the coefficients' error, and nothing is recovered.
- **The null model** has its mean from the pooled share rounded once. A row is read from the counts at that share
  wherever the fit's row took tails, so the fit and the null model read a row alike and the pseudo R² stays finite.
- Where a row carries an exact residual, or above ½ with tails, the deviance and the log-likelihood take both half
  deviances from d = q − f = y − μ. Each side x against its fit m is −T·x·log1pmx(−(x − m)/x) where m is within a
  factor of two of x, and otherwise the counts' own deviance, which reads m itself and gives T·m at x = 0. Pearson's part takes the
  same residual. `binomialTerm.ts` exposes the saddle-point term from given half deviances.
- The fit carries its summary tails, so the grouping runs once per fit, and only where the counts are given.

## Tests

- `tests/tools/generate_glm_binomial_log_reference.py`, mpmath at 400 bits, at the exact maximum:
  - constant-only fits: the issue's rows and the same rows two and three steps apart; unequal weights; three rows;
    shares near 1/32 and near 3/4; a fitted share far below one row's beside an all-success row; a row without
    successes; a mean half a step above ½; trials that are not a power of two; and #798's means near 0;
  - two saturated two-group fits: halfway groups, and mirrored groups whose pseudo R² is 0;
  - three groups sharing one share beside a constant, at 31/32 and at 3/4, whose pseudo R² is 0;
  - three symmetric groups whose shares differ but whose slope score vanishes, whose pseudo R² is 0;
  - two saturated groups a step of μ's apart, whose pseudo R² is 1;
  - a mean far below one row's share;
  - a three-group line that is not saturated. Its q comes through rounded coefficients, so it is compared to a
    tolerance set by the square of q's rounding over the residual.
- An exact two-group fit whose slope cancels most of the constant: deviance and Pearson 0, and main's log-likelihood.
- An exact geometric fit outside the known maxima: deviance and Pearson 0, as on main.
- `tests/engine/test_glmSummaryTails.ts`:
  - the predictor's rounding keeping an exact fit;
  - one decision per fitted share;
  - the exact shares and residuals, either side of a rounded mean and with trials that are not a power of two;
  - when the counts fix the maximum (vanishing scores included), and when they do not, with the likelihood gain;
  - no recovery where every mean is its row's share;
  - a row without successes.
- #798's exact-fit and near-perfect tests are unchanged, except its means near 0: those now match the reference to
  the last bit, one ulp from main.
