# fix: BAYES.ABTEST and BAYES.BINOMIAL keep their answer past 2^53 (#280)

## Problem

Once a count passes 2^53, `BAYES.ABTEST`'s probability answered 0 and `BAYES.BINOMIAL`'s β was 0. Two causes, each
enough on its own:

1. The arm's shapes were summed left to right: `priorB + trials - successes` adds the prior to the trials first, and
   past 2^53 that sum rounds the prior away, so the failures' shape came out 0.
2. The quadrature's logit centre, `log(mean / (1 - mean))`, is infinite once α/β passes 2^53, because `1 - mean`
   rounds to 0; every break was dropped and the density integrated to 0.

## Fix

- `betaShapes` (conjugate-posterior-math.ts, pure) counts the failures before adding the prior. `BAYES.BINOMIAL`'s
  `betaPosterior` and `BAYES.ABTEST`'s arms both read their shapes through it.
- `logitBreaks` takes the centre as `log α - log β`, the same logit of the mean, without the cancellation.

## Scope

- Not here: `expected_loss` and `lift_interval` past 2^53 still lose their digits through an absolute tolerance and a
  cancellation in their own integrands (#281).
- Other `log(x / (1 - x))` sites (ordlogit, glm links, location-scale families, garch) take the logit of a
  probability, not of a shape ratio, and are not changed.

## Verification

- `tests/engine/test_bayes.ts`: `BAYES.ABTEST` on Beta(1 + s, 1) arms against the closed form α_B / (α_A + α_B), at
  counts below and past 2^53; `betaShapes` and `BAYES.BINOMIAL` keep the prior of 1. Reverting either cause alone turns
  the past-2^53 cases red; reverting the posterior's sum turns the `BAYES.BINOMIAL` case red.
