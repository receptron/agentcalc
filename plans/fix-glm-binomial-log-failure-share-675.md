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
  - `failureOf`, `countsCarryFailure`, `gatedFailure`, `gatedFitted`, `tailsOf`, `nullTailsOf`: a row's observed and
    fitted failure shares, and where a row takes them;
  - `tailedPearsonPart`.
- `glm-math.ts`:
  - `GlmData.failures` holds the observed shares, and `GlmModel.fittedFailure` gives q = −expm1(η);
  - a row takes the shares f and q only where its counts carry digits 1 − y lost: 1 − y misses f by more than √ε of
    f (`countsCarryFailure`). Every other row runs main's arithmetic throughout, so a fit with no such row is main's
    fit bit for bit; at an exact fit 1 − y and 1 − μ agree to the last bit, where q from a rounded η would not, and a
    row's trials magnify any difference into a residual the fit does not have;
  - for such a row: the IRLS weight base is μ/q, in the steps and the covariance; above ½ the split score's residual
    is q − f; the observed check, end slope and likelihood gain take f; the summary takes both shares;
  - an all-success row keeps its exact 0 and, in the summary only, takes q where 1 − μ misses q by more than √ε of q;
  - a constant-only fit whose rows share y and f takes that pair as its fitted shares in the summary, its maximum
    likelihood exactly; its Fisher weights are unchanged;
  - the null model's mean and failure share are the rows' common ones where they share them, else weighted means;
  - the fitted failure shares are formed only for this model, so no other model takes an extra pass over the design.
- `glm-rows-math.ts`: `mergedRows` merges the failure shares in the same groups, keeping a group apart unless both
  its outcomes and its failure shares merge.
- `glm-observed-math.ts`: the binomial log terms take f where given. Above ½ the score is then (q − f)/q, which
  y − f·μ/q loses; without f the terms are main's.
- `glm-families.ts`: the binomial's deviance and log-likelihood take the tails where given.
- `binomialTerm.ts`: `binomialLogTerm` takes the failure count where the caller has it, rather than n − x.

## Left out

- A fitted mean halfway between doubles, every share a double: the success-side residual rounds to zero or a
  full step, as on main (#804).
- A row with failures whose 1 − y keeps f but whose 1 − μ loses q keeps main's arithmetic (Codex's consult).
- The logit, probit and cloglog links: their Fisher bases also need the link's slope from η, and their pinned
  expectations need independent references first (Codex's consult on #675).
- `meansOf`'s 0 < μ < 1 check: a finite η whose e^η rounds to 1 stays refused, as before.

## Tests

`tests/engine/test_glmBinomialLogTail.ts` compares GLM against the references from
`tests/tools/generate_glm_binomial_log_reference.py`: coefficients, standard errors, log-likelihood, deviance,
Pearson χ² and pseudo R². The cases are the issue's rows, scaled x, repeated rows, every mean near 1, and ordinary
counts. It also has unit cases for `failureShares` and `tailedPearsonPart`. Against main's sources five of the tests
fail.
