# fix: a count fit's summary from η where a mean rounds to 0 (part of #720)

## Problem

`POISSON.REG` and `GLM(…,"poisson","log")` form each row's log-likelihood, half deviance and Pearson part from the
fitted mean μ. Where a positive count's μ = e^η rounds to 0 (or keeps only a subnormal's few digits), y·ln μ, y·ln(y/μ)
and (y − μ)²/μ are ∞ or NaN, so the four summary rows are #NUM! though the coefficients are answered.

## Approach

- `count-eta-terms-math.ts` (pure): `countLogTerm`, `countHalfDeviance`, `countPearsonPart` take y, μ and η. Where μ is a
  normal double, or y = 0, they are the existing forms (`poissonLogTerm`, bd0, the Pearson part moved here from
  `poisson-math.ts`). Below the normal doubles a positive count's terms come from η: y·η − μ − ln Γ(1 + y) (Γ through its
  series for small y), y·(ln y − η) − y + μ, and y²·e^(−η) − 2y + μ as one exponential (y² can underflow and e^(−η)
  overflow apart).
- `GlmFit` carries `etas`; `fitGlm` keeps the final rows' predictors; the count path of `logLikelihood`,
  `totalDeviance` and `pearsonChiSquare` and `poissonRows` read them.

## Scope

Only the summary rows. The units-dependent verdict of #720's main ask (fits that are #NUM! in some units of x) is left
open; it needs the count solve itself redone, which overlaps #637's GLM work.

## Verification

- Old and new per-row forms run side by side over generated (y, μ) with μ a normal double or y = 0: identical.
- `test_poissonUnits.ts`: the issue's table answers the closed forms for both formulas (red on main); the tiny-mean
  Pearson test now expects y²·e^(−η), which the subnormal mean no longer rounds.
- `test_countEtaTerms.ts`: closed forms at a mean rounded to 0, +∞ where Pearson passes the doubles, and the mean's own
  forms elsewhere.
