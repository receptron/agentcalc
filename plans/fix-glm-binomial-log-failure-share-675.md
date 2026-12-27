# fix: GLM binomial log link keeps a mean near 1's failure shares (#675)

## Problem

Under the binomial's log link, a fitted mean near 1 needs two failure shares: the observed one, f = (T − s)/T, and the
fitted one, q = 1 − μ. GLM rebuilt both by subtraction from rounded values, 1 − y and 1 − μ, which keep only a few of
their digits there. #601's rows under the log link lost about a thousandth of the constant and about a hundredth of its
standard error.

## Fix

Gated on the binomial family with the log link (`glmModel` sets `fittedFailure`, and the handler sets `failures`);
every other family and link takes the paths it took before.

- `glm-tail-math.ts` (new, pure):
  - `failureShares`: (T − s)/T at or above half the trials (exact by Sterbenz), else 1 − s/T;
  - `failureOf`, `tailsOf`: a row's observed and fitted failure shares;
  - `tailedPearsonPart`.
- `glm-math.ts`:
  - `GlmData.failures` holds the observed shares, and `GlmModel.fittedFailure` gives q = −expm1(η);
  - the IRLS weight base is μ/q, in the steps and the covariance;
  - above ½ the split score's residual is q − f;
  - the observed check, end slope and likelihood gain take f;
  - deviance, Pearson χ², log-likelihood and the null log-likelihood take both shares (the null model's fitted
    share is the weighted mean of f).
  - the summary is permitted to take a row's fitted shares only where they differ from the row's own by more than
    its predictor's rounding; within it the row takes y and f themselves (`snappedShares`). A rounded predictor
    misses an exact fit by μ·δη, which a row's trials magnify into a residual the fit does not have;
  - the null model's failure share is the rows' common one where they share it, else their weighted mean;
  - the fitted failure shares are formed only for this model, so no other model takes an extra pass over the design.
- `glm-rows-math.ts`: `mergedRows` merges the failure shares in the same groups, keeping a group apart unless both
  its outcomes and its failure shares merge.
- `glm-observed-math.ts`: the binomial log terms take f. Above ½ the score is (q − f)/q, which y − f·μ/q loses.
- `glm-families.ts`: the binomial's deviance and log-likelihood take the tails where given.
- `binomialTerm.ts`: `binomialLogTerm` takes the failure count where the caller has it, rather than n − x.

## Left out

- The logit, probit and cloglog links: their Fisher bases also need the link's slope from η, and their pinned
  expectations need independent references first (Codex's consult on #675).
- `meansOf`'s 0 < μ < 1 check: a finite η whose e^η rounds to 1 stays refused, as before.

## Tests

`tests/engine/test_glmBinomialLogTail.ts` compares GLM against the references from
`tests/tools/generate_glm_binomial_log_reference.py`: coefficients, standard errors, log-likelihood, deviance,
Pearson χ² and pseudo R². The cases are the issue's rows, scaled x, repeated rows, every mean near 1, and ordinary
counts. It also has unit cases for `failureShares` and `tailedPearsonPart`. Against main's sources five of the tests
fail.
