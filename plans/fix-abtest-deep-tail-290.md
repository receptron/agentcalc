# fix: BAYES.ABTEST deep tails between two narrow arms far apart (part of #290)

## Problem

Past `LARGE_COUNT` trials, two narrow arms far apart, such as `=BAYES.ABTEST(1E14,2E14,99999630000000,2E14)`, answer a
probability deep in both arms' tails (about 5.7E-300) that was relatively about 4E-5 from the reference: the product
of the two densities peaks between the arms, inside one wide piece of either arm's own breaks, so the quadrature
samples that peak too coarsely.

## Approach

- For the probability P(pB > pA) only (`overBetaUpperTail`; ab-test-math's `quadratureBBeatsA`), `integratedOverBeta` adds breaks about the peak of the product of the two near-normal arm densities
  (`productPeakBreaks`): the precision-weighted mean of A's mean and B's scaled mean, at the same `SPREADS` multiples
  of the product's spread, kept inside (0, 1). They join the arms' own `interiorBreaks`; the integrand is unchanged.
- Only for arms apart: where the means lie within `APART_SPREADS` (3) of the two spreads summed, the peak is already
  among the arms' own breaks, and extra pieces only split the adaptive tolerance and multiply the work (identical
  arms took about three times the integrand calls with them).
- Only for the probability, and only with B below A: then its integrand, A's density times B's upper tail, is the product's tail. A loss or a distribution weights A's bulk; given the breaks, `(4.5E15,9E15,2.5E8,1E9,1,1,"expected_loss")` moved past 1E-9 of main. With B
  above A it is A's own bulk times a g near its limit, and the extra pieces only split the tolerance
  (`(1E10,2E120,1E10,1E120)` moved from 1 to 0.999999999999417 with them).
- The peak and spread are weighted by the spreads' ratio, narrow over wide, not by the variances: at 1E100 trials the
  variances' product underflows and the breaks were lost (`(1E8,1E100,99485700,1E100)`).

## Scope

- Covers the issue's first case (deep tails with narrow arms). The second case, equal arms with a tiny mean
  integrated over x (`(1E13,1E300,1E13,1E300)`), is outside this change: main already answers it as
  0.5000000000056933, within the 1E-9 the gamma-limit test in `test_bayes.ts` holds, so it no longer reproduces as
  reported; #290 is left open for its owner to close.

## Verification

- `deepTail` references in `bayes-placement-reference.json` from `generate_bayes_placement_reference.py` (mpmath),
  four pairs of arms far apart, one at 1E100 trials, whose ln B the generator takes at 140 digits: its log-gammas are
  near 2E102 and their difference near −2E10, so 60 digits leave none; the test holds them to the placement bound the other placed references
  use.
- Mutations: the variance-weighted peak fails the 1E100 reference; breaks for B above A fail the 1E120 winner test.
