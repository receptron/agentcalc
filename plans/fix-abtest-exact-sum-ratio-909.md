# fix: BAYES.ABTEST's exact sum keeps its digits at very large counts (#909)

## Problem

`exactBBeatsA` formed each term as exp(ln B(αA + i, βA + βB) − ln(βB + i) − ln B(1 + i, βB) − ln B(αA, βA)). With
very large counts ln B(αA, ·) is of order the counts, so the difference of the two ln B values keeps only their
rounding: on main `=BAYES.ABTEST(1E15,3E15,0,0)` is not 2/3, and `=BAYES.ABTEST(4867328302979890,7700000000000000,0,0)`
answers 1.

## Change

- `src/engine/functions/beta-shift-ratio-math.ts` (new, pure): `logBetaShiftRatio(q, p, r)` = ln[B(q, p + r)/B(q, p)].
  For p past Stirling's reach it is Stirling's form of the four ln Γ, regrouped so each logarithm is of a ratio
  through log1p and the −x and ln √2π terms cancel exactly; below it the plain ln B difference, where ln B(q, p) is
  no larger than about p·ln q.
- `src/engine/functions/ab-test-exact-sum-math.ts` (new, pure): the exact sum. Term 0 is e^logBetaShiftRatio(αA, βA,
  βB); each next is the last times (αA + i)(βB + i)/((αA + βA + βB + i)(1 + i)), carried as a mantissa times a power of
  2 so a first term below the smallest double still starts the walk and rescaling adds no rounding. The terms are
  added in the same scaled form and rounded once; a first term whose log is past what any later term could recover
  from answers 0 at once.
- `ab-test-math.ts` takes `exactBBeatsA` from there; `special-functions.ts` exports `STIRLING_FROM`.

The walk is multiplied, not summed on the log scale: summed logs round each step to its log's magnitude, which an
mpmath sweep showed costs digits at ordinary counts where main's terms kept them.

## Verification

- `tests/tools/generate_bayes_exact_sum_reference.py` (mpmath, digits past the largest shape's magnitude) writes
  `tests/engine/fixtures/bayes-exact-sum-reference.json`: the issue's rows, their mirrors (sum over A), rare successes
  in huge trials, and a seeded batch. `tests/engine/test_bayesExactSum.ts` holds each answer relative to itself; on main
  many of them fail.
- A wider seeded sweep against the same mpmath sum, old and new side by side (not committed), found no case where the
  new sum is meaningfully worse than main's away from answers near 1, where both keep the absolute rounding of the
  first term's logarithm. A small answer on the mirrored route (1 minus a sum near 1) keeps only that absolute
  rounding, as on main; it is #966.
