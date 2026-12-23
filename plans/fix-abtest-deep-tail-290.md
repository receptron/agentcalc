# fix: BAYES.ABTEST deep tails between two narrow arms far apart (part of #290)

## Problem

Past `LARGE_COUNT` trials, two narrow arms far apart, such as `=BAYES.ABTEST(1E14,2E14,99999630000000,2E14)`, answer a
probability deep in both arms' tails (about 5.7E-300) that was relatively about 4E-5 from the reference: the product
of the two densities peaks between the arms, inside one wide piece of either arm's own breaks, so the quadrature
samples that peak too coarsely.

## Approach

- `integratedOverBeta` adds breaks about the peak of the product of the two near-normal arm densities
  (`productPeakBreaks`): the precision-weighted mean of A's mean and B's scaled mean, at the same `SPREADS` multiples
  of the product's spread, kept inside (0, 1). They join the arms' own `interiorBreaks`; the integrand is unchanged.

## Scope

- Covers the issue's first case (deep tails with narrow arms). The second case, equal arms with a tiny mean
  integrated over x (`(1E13,1E300,1E13,1E300)`), is not addressed here and stays open on #290.

## Verification

- `deepTail` references in `bayes-placement-reference.json` from `generate_bayes_placement_reference.py` (mpmath),
  three pairs of arms far apart; the test holds them to the placement bound the other placed references use.
