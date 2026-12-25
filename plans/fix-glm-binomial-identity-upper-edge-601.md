# fix: a binomial identity GLM near all its trials is fitted on its failures (#601)

## Problem

A binomial identity fit whose mean lies within ulps of 1 keeps only a few digits of 1 − μ, and with them of the
variance μ(1 − μ) Fisher's covariance weighs its row by. The same fit of the failures puts that row's mean near 0,
where it is exact, so the two orientations' standard errors differed (#601). With identical rows one success short of
all their trials at a constant column, the fit's verdict turned on the rounding of
1 − μ and changed with the units.

## Fix

Following Codex's design consult on #601:

- `src/engine/functions/glm-complement-math.ts`, pure: `failureSide` finds the design's constant column
  (`constantEntry`, so a constant x without `const` counts) and gives the failure shares (from the counts) where every
  row has successes, the smallest failure share above 0 is below the smallest success share, every row's trials are
  at most 2^53, and its trials less its successes is exact (`twoSum`). Everything else keeps the successes: ties, a
  row without successes (its fitted mean can sit near 0, which reflection puts near 1), a complement that would
  round, and trials past the doubles' integers (where one ulp of a share near ½, coarser among the failures, can be
  many standard errors). `successCoefficients` maps the failures' coefficients back: the constant column's 1/entry, carried to twice the doubles' digits, less its coefficient and rounded once, every other negated.
- A reflected constant-only fit takes its coefficient from the count totals, Σs/(ΣT·entry), in exact rational arithmetic (`exactRational`), and
  rounded once (`constantOnlyCoefficient`): mapped back from the failures' it would be rounded twice (Codex's C-bis
  decision on round 6). The guarantee is for the coefficient in the scaled column's units; restoring a column's
  units rounds again when the result is subnormal, as on main for every scaled-design fitter (#692).
- `glm.ts` fits the chosen side for binomial + identity, takes the summary rows from that fit (log-likelihood,
  deviance and Pearson χ² are the same either way), and maps only the coefficients; the covariance is unchanged by
  the reflection, and z, p and the intervals are recomputed from the mapped coefficients.

## Verification

- `tests/tools/generate_glm_upper_edge_reference.py` solves #601's rows at high precision and writes the coefficients and
  standard errors of both orientations; `test_glmFailureSide.ts` compares both orientations against it at every edge
  scale. The constant-column case is checked against its closed form, share (T − 1)/T and standard error
  √((1 − 1/T)/3)/T times the units, at several scales. Both are red on main.
- `test_glmFailureSide.ts` also checks a reflected fit against its failures fitted as successes (the same summary rows,
  the slope negated, the constant's z and interval recomputed), and pins Codex's kept-successes cases: a contrast
  rounded away among the failures, trials past 2^53, rows near none beside a row of all successes, and rows without
  successes beside rows of 9 in 16 (z against its closed form), and a constant column of 3 at 2^53 trials whose
  shares differ in the last digit.
- `test_glmComplement.ts` covers `failureSide` (chosen, kept on ties, rows without successes, nearer-none, inexact
  complements, trials past 2^53, no constant column, a constant column anywhere, missing trials, no rows) and
  `successCoefficients`.
- Why the smallest shares: a share p keeps 1 − p to a relative ε·p/(1 − p), worst at the largest p short of 1, and a
  failure share likewise; the side whose worst is smaller is fitted. A failure share of 0 rounds nothing and does not
  count.
- Mutations that each go red: ties fitted on the failures; the constant's entry ignored; failure shares taken as
  1 − share; the exactness check dropped; the trials cap dropped; failure shares of 0 counted; rows without successes
  allowed; the summary rows taken from the successes with the failures' fit; 1/entry rounded before the subtraction; the constant-only totals path dropped; the totals summed in doubles; the quotient in double-double.

## Not in scope

- The switch needs a constant column, successes in every row, and an observed failure share above 0 strictly below
  every success share; a fitted mean near 1 alone does not trigger it.

- Rows near both edges, and a fitted mean near 1 with no observed share there: the side chosen from the observed shares
  does not certify the fitted tail (#677).
- The binomial log link's failure share near 1 (#675).
