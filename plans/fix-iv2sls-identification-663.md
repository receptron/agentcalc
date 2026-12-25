# fix: IV2SLS with instruments that exactly do not identify the fit (#663)

## Problem

y = 1, 2, 3, 4 on x = 2⁵⁴, 1, −2⁵⁴, −1 with an instrument of 1s: exactly ZᵀX = 0, so the instrument identifies nothing,
but 2⁵⁴ + 1 rounds to 2⁵⁴, the doubles' projection is a small nonzero column, and `IV2SLS` answers a coefficient with
standard errors and a Wald χ² under every cov_type. The exact scores saw the singular projection (`ivInputs` returns
null) but null meant only "fall back to the doubles".

## Approach

- `iv-identification-math.ts` (pure): `isExactlyIdentified` reads Z = [exog, instruments] and X = [exog, endog] as whole
  numbers (`wholeColumn`), forms ZᵀZ and ZᵀX exactly and checks rank(ZᵀZ) = Z's width and rank(ZᵀX) = X's width with
  `exactRank` (from #700). Column scaling by powers of two changes neither rank. Null past a work budget for the
  moments (rows × pairs × words²) and for each elimination (`isRankAffordable`, now exported).
- `firstStage` in `iv2sls-math.ts` answers `#NUM!` when the check is false, beside the doubles' collinearity check; null
  keeps today's doubles path. The check runs before any covariance, so every cov_type agrees.

## Verification

- Old against new (main's `ivSummary` beside this branch's) over generated designs: small integers, random doubles,
  far-apart powers of two, and cancelling ±2⁵⁴ columns with instruments of 1s, under unadjusted, robust and clustered.
  Every answer is identical except where the new one is `#NUM!` and the exact check is false.
- `tests/engine/test_ivIdentification.ts`: the issue's case under every cov_type, an exactly identified neighbour, a
  case with a constant, the pure check both ways (ZᵀX of 0, Z collinear only when over-identified, an all-0 column, no
  rows, no columns, subnormal and huge powers of two, null past the budget), and a seeded property suite against
  determinants of the integer Gram matrices.
