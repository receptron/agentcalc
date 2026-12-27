# fix: GLM binomial logit/probit/cloglog Fisher weights and failure shares near 1 (#794)

## Problem

Under the binomial's logit, probit and cloglog links the scores already took the fitted upper tail from η, but the
IRLS and covariance weights 1/(V(μ)·g′(μ)²), the score's g′(μ) and the observed failure share 1 − y were formed from
the rounded mean and share. Near a mean of 1 those keep only ε/(1 − μ) of their digits, so rows a few failures short
of 1e15 trials gave coefficients off in the fifth digit and standard errors off in the second.

## Change

Settled with Codex in a design consult on the issue.

- Each share link carries `shareTerms(η)`: dμ/dη and dμ/dη/(μ(1 − μ)), both from η with 1 − μ its upper tail.
  logit: μq and 1; probit: φ(η) and φ/(μq); cloglog: e^η·q and e^η/μ.
- `glmModel` gives a binomial fit under a share link those terms (`GlmModel.shareTerms`); other families keep
  main's arithmetic, since the terms assume V(μ) = μ(1 − μ).
- The Fisher base is their product, in IRLS and in the covariance, and the score's g′(μ) is 1/(dμ/dη). The weights
  take η alongside the means.
- `glm.ts` supplies the failure shares (T − s)/T from the counts for the share links as well. The upper-tail score
  reads them without the log link's gate; the lower-tail split score is unchanged.
- Out of scope: the summary rows (deviance, log-likelihood, Pearson χ², pseudo R²) under the share links. The null
  log-likelihood keeps main's path where only the share links supply failure shares, so the summaries do not move.
  #836's known-fit summary stays log-only.

## Tests

`tests/tools/generate_glm_binomial_share_reference.py` solves each case's score equations at 400 bits from the
integer counts (Fisher scoring with step halving on the log-likelihood, then Newton) and inverts the Fisher
information there. Cases: #794's rows, their complements, an interior row beside near-1 rows and a row of all
successes, unequal trials, and grouped rows just short of all successes. `test_glmBinomialShareTail.ts` compares
coefficients and standard errors within IRLS's settling share `STEP_SHARE`, since probit's and cloglog's Fisher
steps converge only linearly.
