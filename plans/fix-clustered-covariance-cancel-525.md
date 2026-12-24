# fix: sum a sandwich covariance's scores in the coefficients' coordinates (#525)

## Problem

`scoreCovariance` (clustered and HAC: PANELOLS, IV2SLS, DID, OLS's HAC and clustered options) and `robustCovariance`
(HC0-HC3) formed the middle matrix in the orthogonal basis's coordinates and then applied A = R⁻¹ on both sides.
Each variance was then a signed sum over the middle matrix's entries, so a small variance beside larger terms that
cancel was lost: DID's constant in the issue's design had standard error 0 and `#NUM!` t and p.

## Change

The middle of every sandwich is the Gram matrix of rows in the coefficients' coordinates, so every variance is a sum
of squares. Each row's numerator and denominator are exact whole numbers, and only their quotient is approximated,
within two units in the last place.

- `exact-scores-math.ts` reads each design column and the residuals bit for bit as whole numbers at one power of
  two, the column's lowest set bit, so whole-number data stays short. XᵀX of those whole numbers, G, is reduced by fraction-free Gauss-Jordan to det(G) and adj(G), exactly.
- Each observation's residual times its design row is an exact whole-number row. Cluster (`groupSums`) sums those
  rows within each group, and HAC (`windowSums`) over every run of up to L + 1 neighbours, the ends' shorter runs
  included, each run the previous one with its next row added and its first taken away. A pair l apart shares
  L + 1 − l runs, so the runs' outer products over L + 1 are the Bartlett kernel's lag products. HC uses each row on
  its own.
- `coefficientScores` takes each row into the coefficients' coordinates as adj(G)·S / det(G), with the columns'
  powers of two restored. The numerator and denominator are whole numbers, so the score is rounded only where it
  becomes a double, within two units in the last place. A score that is exactly 0 stays 0: a group whose scores
  cancel, or a constant that is an exact cell mean. A small score that cancels from large terms keeps its digits,
  and the transform has no reciprocal of Σx² to overflow.
- HC's weights no longer square the residuals, which are already in the scores: 1 for HC0, n/df for HC1, and
  1/(1 − h) or its square for HC2 and HC3.
- `weightedGram` forms the upper triangle of Σ (factor·ωᵢ uᵢ) uᵢᵀ and mirrors it, so the matrix is symmetric. Where
  every score lies well inside the doubles' range, each entry is a Dot2 sum (`compensatedDot`), as if in twice a
  double's precision. Elsewhere each product's exact pieces are summed and rounded once, so a middle near the largest
  double does not overflow on the way and a sum of subnormal terms keeps its digits. Rows whose scores are parallel
  then give a matrix of rank one to rounding however many rows there are, which a plain sum loses as it drifts.
- The exact path has a work budget. `isExactAffordable` estimates the BigInt work, the elimination of G and the
  scores' products, from the column count, the bits of the widest whole number (`columnBits`, read from the doubles
  without forming BigInts) and the count of rows of sums. Past the budget, `robustCovariance` and `scoreCovariance`
  take main's arithmetic: the middle in the orthogonal basis's coordinates and R⁻¹ on both sides. A wide fit with
  long mantissas then costs what it did on main.
- `waldF` reads the tested block as correlations and eliminates the largest remaining pivot first
  (`isSingularToRounding`). A pivot within rounding of 1 makes the block singular, and so does a variance that is
  not positive. Read as correlations, the block's own scale can neither overflow nor underflow the test.

## Scope

Every sandwich built on LINEST's orthogonalisation goes through these two functions. The unadjusted covariance
(R⁻¹D⁻¹R⁻ᵀ) is already a sum of positive terms. GARCH's sandwich (`sandwich-covariance-math.ts`) is a
finite-difference Hessian and score covariance, a different computation, and is left as it is.

## Verification

- Old and new were compared with exact rational sandwiches over generated designs. For HC0, HC1, cluster and HAC,
  the new worst relative error is far below the old one. HC2 and HC3 are bounded by the leverages' own rounding in
  both.
- A differential against main's `scoreCovariance` over generated designs agrees to rounding, and so does the HC
  path against the exact reference. With the budget forced to 0, the fallback equals main exactly on every case of
  the same differential, HC and cluster/HAC both.
- `tests/tools/generate_covariance_cancellation_reference.py` writes exact diagonals for cell-dummy designs with
  tiny and large residuals in two or three clusters, the issue's case first. `tests/engine/test_covarianceCancellation.ts`
  checks HC0-HC3, cluster and HAC against them, and DID's clustered constant against √1.75·e. Main's code fails
  all three tests.
- The same suite keeps what held on main. A cluster whose scores cancel exactly, at any x offset or at a constant
  x, has error 0. HC's constant that is a mean of identical outcomes has error 0. A clustered Wald test whose group
  scores have rank 1 is `#NUM!` at several x ranges. HAC scores near the largest double give a finite middle, and a
  small cross term beside them survives.
- `tests/engine/test_covarianceExactScores.ts` checks the following:
  - HC keeps a constant's small variance on a shifted binary predictor.
  - Cluster and HAC give a constant that is an exact cell mean a variance of 0.
  - A reciprocal of Σx² that would overflow, group or run sums past the largest double, and a variance that is the
    smallest double all come out right.
  - The Wald test answers a full-rank block at extreme scales and gives `#NUM!` for a singular one and for a
    rank-two HC0 block in every order.
  - Repeated rows whose scores are parallel give the Wald test `#NUM!` under HC0, HAC:0, singleton clusters and
    with every value past 2^300.
  - A column too long for one argument list is read: HC0 and two sign clusters give 1/n and ½.
- `tests/engine/test_scoreRows.ts` checks the following:
  - Exact reading and adj(G)·G = det(G)·I over generated designs.
  - The quotient's rounding at any range.
  - The run sums against direct sums.
  - The Gram matrix's plain and carried paths, and a rank-one Gram matrix from parallel rows.
  - `columnBits` against `wholeColumn` over generated columns, and the budget on a small and a wide design.
  - The rounding test.
- Cost: the scores are BigInt arithmetic. Per row it grows with the square of the column count, so HC and HAC with
  few lags cost a constant factor over main's doubles on large fits. With many lags the rolling runs are cheaper than
  main's lag products. The budget bounds the factor; past it the cost is main's. The timing is in the PR thread,
  pinned to its commit.
