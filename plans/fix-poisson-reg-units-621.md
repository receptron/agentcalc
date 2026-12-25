# fix: POISSON.REG's fit in any units of x (#621)

## Problem

POISSON.REG had its own IRLS, on x in its own units and stopped on the coefficients' steps. A column in large units
stopped early with a different slope, and data whose slope runs to −∞ settled to a finite one in large units. #610
tried four repairs inside that loop and each lost a case main fits; #668's first round (stopping on the linear
predictor) accepted an unconverged slope along a near-collinear direction and lost a fit at unit x.

## Fix

POISSON.REG is GLM's Poisson log fit (`fitGlm`, one model built by `glmModel` for both), on every x at a power of
two near 1 as GLM, LOGIT and MNLOGIT work them. GLM already steps from exactly summed scores and settles on the
predictors, so it is unit-free; what it lacked were POISSON.REG's ranges. A model flag, `countRange`, set only for
Poisson with the log link, gives it:

- the weight μ itself and g′·value as value/μ, so neither (1/μ)² nor 1/μ passes the doubles for a mean near the
  smallest double;
- a last weight scaling that raises the weights toward the top of the range, so the information's inverse of such a
  mean stays finite;
- POISSON.REG's step budget, and a move halved as often as a double can be, so a fit far from its counts climbs to
  the range instead of failing;
- without a constant column, a first step outside the range halved back toward coefficients of 0 (means of 1);
- a mean that rounds to 0 below the doubles is kept (its row adds no information, so separation stays `#NUM!` as
  not identified); a zero count's Pearson term is μ;
- the score: a count fit's score is the exact sum of x·w·(y − μ) over its rows, from the counts and means as they
  stand, formed in scaled arithmetic and divided by the weights' power of two once; each score keeps its own power
  of two through its covariance term (`countScores`, `movesOf`), so no term is lost before the sum, whether near the
  smallest double or beside a count near the largest, a score past the doubles whose move is not still moves, and a
  small score is not lost beside another column's huge one; its means are the doubles e^η rounds to, and nothing
  finer is promised;
- raised weights formed from the original means and weights with the whole power applied once (`raisedProducts`):
  the shifts first would round a normal mean toward the smallest double before raising it;
- a move past the doubles shrunk, all coefficients by one power of two, to within the doubles (`movesOf`), so the
  halvings bring it back inside where they would otherwise never start;
- a column nonzero, of one sign, only at weighted zero counts answers `#NUM!` before IRLS (`countsSeparate`): the
  log-likelihood rises without end along it, and walking there over many unmerged rows takes seconds;
- rows merged by design (`countRows`), each column's fixed Σ x·w·y kept exactly as pieces and summed with the merged
  rows' −x·W·μ before one rounding: a merged mean count would round away a far smaller one beside it, and x times a
  merged row's weight is split exactly into two parts; IRLS then works per design, not per row;
- a count fit's weights raised toward the top of the range wherever the shift leaves one below the normal doubles,
  not only where the shifted solve fails: a finite inverse from rounded weights understates an error;
- a count fit's covariance answered only from weights a common power keeps: one still below the normal doubles once
  shifted or raised is permitted where its rounding stays below that of each column's information it enters, and
  otherwise the fit is `#NUM!` (fitting those is #720's);
- a count fit's columns shifted toward 1 only as far as every x survives the division exactly, but never less than the
  headroom shift that keeps the largest x's products in range (`losslessNearOneExponent`, POISSON.REG and GLM's
  Poisson/log; other links keep `nearOneExponent`): a shift that rounds an x near the smallest double erases or moves
  it, and an x the headroom shift still rounds is too small beside the largest to move its own mean;
- the score summed as plain doubles where every factor and piece lies safely inside them (`glm-count-score-math.ts`),
  a mean the shift takes to 0 excepted, by a running sum whose rounding is carried apart and accepted only where both ends of its error bound round alike,
  else exactly; scaled pieces otherwise;
- generated tables' unit-freedom held only where the information is not nearly singular: designs not nearly
  collinear, and fits whose x terms do not move η so far that a row's mean drops below the others' rounding (such a
  fit moves with units by its condition number times the rounding);
- the average from `countAverage` (the counts shifted to a largest near 1), and Pearson χ² divided before it is squared (over √μ where that ratio passes the doubles), so huge counts and tiny means do not overflow them;
- equal counts through a constant column answered exactly, with those counts as the means, where IRLS's rounding is
  many standard errors.

POISSON.REG keeps its own summary rows (Pearson χ² divided before it is squared, no Scale row).

## Not covered

- Without a constant, counts near either end of the doubles whose information spans beyond double precision can be
  `#NUM!` where a fit exists, and in a few such tables the verdict depends on x's units (#720). Restarting a failed
  step at coefficients 0 found more fits but made many more verdicts depend on the units, so it was not kept.
- Where a positive count's fitted mean rounds to 0, the summary's log-likelihood, deviance, Pearson χ² and pseudo r²
  are `#NUM!`: they would need η, which the fit's means no longer carry (#720). The coefficients are answered.
- A fitted mean is the double e^η rounds to; below the smallest normal double those are 2^−1074 apart, which limits
  the coefficients there (a count of the smallest double fits a slope inside the interval of η that rounds to it)
  (#720).
- A slope whose true value is near 0 under huge counts still carries IRLS's rounding, which can be many standard
  errors; only the all-equal case is exact.

## Verification

- `tests/engine/test_poissonUnits.ts`: #511's strata and generated tables scale with x's units and match GLM's
  Poisson coefficient rows; separation is `#NUM!` at every unit; #610's tiny count (POISSON.REG and GLM), two groups
  at small and huge counts and equal huge counts answer their closed forms. Most of these tests are red on main; the separation controls and a few range cases (the huge-x headroom case among them) pass there too.
- Differentials against main, run in the review: every other GLM family and link answers byte for byte as before over
  generated tables. Over generated count tables checked against an LP test for MLE existence, POISSON.REG no longer
  fits any table without an MLE, answers `#NUM!` for fewer tables with one, and its verdict depends on x's units in
  far fewer tables than on main; the fits main had and it lacks are those main answered at some units only.
