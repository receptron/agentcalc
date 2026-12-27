# fix: a count fit's summary from η where a mean rounds to 0 (part of #720)

## Problem

`POISSON.REG` and `GLM(…,"poisson","log")` form each row's log-likelihood, half deviance and Pearson part from the
fitted mean μ. Where a positive count's μ = e^η rounds to 0 (or keeps only a subnormal's few digits), y·ln μ, y·ln(y/μ)
and (y − μ)²/μ are ∞ or NaN, so the four summary rows are #NUM! though the coefficients are answered.

## Approach

- `count-eta-terms-math.ts` (pure): `countLogTerm`, `countHalfDeviance`, `countPearsonPart` take y, μ and η. Where μ is a
  normal double, or y = 0, they are the existing forms (`poissonLogTerm`, bd0, the Pearson part moved here from
  `poisson-math.ts`). Below the normal doubles a positive count's terms come from η and r = μ/y, formed as
  (e^(η/4)/y)·e^(η/4)·e^(η/4)·e^(η/4) (exact quarters of η, so a subnormal mean is never rounded first):
  y·(η − ln Γ(1 + y)/y) − μ; y·(r − 1 − ln r) (a series near r = 1, never below 0); y·(r − 1)²/r. Where r leaves the
  normal doubles (d = η − ln y far below 0) half the deviance is y·(−1 − d) and Pearson's part ((y·e^(−η/4))·e^(−η/4))²,
  +∞ only where it passes the doubles.
- The null likelihood of a count fit is taken through the same `countLogTerm` at ln of the average, so an exact fit
  of equal counts below the normal doubles ties the null model (pseudo r² 0).
- `GlmFit` carries `etas`; `fitGlm` keeps the final rows' predictors; the count path of `logLikelihood`,
  `totalDeviance` and `pearsonChiSquare` and `poissonRows` read them.

## Contract

Each term below the normal doubles is held to a relative 1e−14 or one step of the subnormal grid, whichever is larger (a ratio of
rounded exponentials costs a few units in the last place). The summaries add rows as they are rounded, so a total of a few grid steps per row may round to 0 (as
on main). A Pearson χ² within a few units of the largest double may answer either its neighbour or #NUM!; further past
it is #NUM! and further below it finite. Settled with Codex in review round 2 instead of a higher-precision fallback.

## Scope

Only the summary rows. The units-dependent verdict of #720's main ask (fits that are #NUM! in some units of x) is left
open; it needs the count solve itself redone, which overlaps #637's GLM work.

## Verification

- Old and new per-row forms run side by side over generated (y, μ) with μ a normal double or y = 0: identical.
- `test_poissonUnits.ts`: the issue's table answers the closed forms for both formulas (red on main); the tiny-mean
  Pearson test now expects y²·e^(−η), which the subnormal mean no longer rounds.
- `test_countEtaTerms.ts`: closed forms at a mean rounded to 0, +∞ where Pearson passes the doubles, a subnormal count's
  terms on its grid, 0 (never below) at a mean equal or close to its count, and the mean's own forms elsewhere.
- `test_poissonUnits.ts` also pins equal subnormal counts (deviance, Pearson and pseudo r² 0) and a Pearson χ² just past
  and just below the largest double.
- An ad hoc sweep of the three terms against mpmath at 700 digits over generated (y, η) with μ below the normal doubles.
