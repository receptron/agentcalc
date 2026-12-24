# fix: sum a sandwich covariance's scores in the coefficients' coordinates (#525)

## Problem

`scoreCovariance` (clustered and HAC: PANELOLS, IV2SLS, DID, OLS's HAC and clustered options) and `robustCovariance`
(HC0-HC3) formed the middle matrix in the orthogonal basis's coordinates and then applied A = R⁻¹ on both sides.
Each variance was then a signed sum over the middle matrix's entries, so a small variance beside larger terms that
cancel was lost: DID's constant in the issue's design had standard error 0 and `#NUM!` t and p.

## Change

For unweighted fits within a work budget, the middle of the sandwich is the Gram matrix of rows in the
coefficients' coordinates, so every variance is a sum of squares, each row an exact quotient of whole numbers,
correctly rounded. Weighted fits, PANELOLS with effects and designs past the budget keep main's arithmetic, verbatim; #595 carries
them.

- `exact-scores-math.ts` reads each design column and the residuals bit for bit as whole numbers at one power of
  two, the column's lowest set bit, so whole-number data stays short. XᵀX of those whole numbers, G, is reduced by
  fraction-free Gauss-Jordan to det(G) and adj(G), exactly.
- Each caller names a `ScoreSource`. OLS, PANELOLS without effects and DID (y as given, the residuals carried to its fitted units by their power of two,
  since centring y rounds each value on its own) give the response,
  and `refittedResiduals` replaces the rounded residuals by the exact fit's: numerators det(G)·Yᵢ − Σⱼ Xᵢⱼ·(adj(G)·XᵀY)ⱼ
  over det(G). A residual, or a group's residuals, that the exact fit makes 0 or cancel are then so, however the
  fitted doubles rounded. IV2SLS's residuals are structural (y less the endogenous columns), rounded before they reach here, so it gives none
  either. WLS (and the fits built on it) gives none: its whitened products √wᵢ·xᵢ and √wᵢ·yᵢ round
  before they reach the covariance, so an exact refit of those doubles is not the weighted fit's, and it keeps main's
  arithmetic. PANELOLS with effects gives none for the same reason: demeaning rounds each value of y and x on its own.
- Each observation's residual times its design row is an exact whole-number row. Cluster (`groupSums`) sums those
  rows within each group, and HAC (`windowSums`) over every run of up to L + 1 neighbours, the ends' shorter runs
  included, each run the previous one with its next row added and its first taken away. A pair l apart shares
  L + 1 − l runs, so the runs' outer products over L + 1 are the Bartlett kernel's lag products. HC uses each row on
  its own.
- `coefficientScores` takes each row into the coefficients' coordinates as adj(G)·S / (det(G)·q), q the residuals'
  denominator, with the columns' powers of two restored. `scaledQuotient` divides the whole numbers to at least 64
  bits, keeps the remainder as a sticky bit and converts once, so each score is the correctly rounded quotient. A
  score that is exactly 0 stays 0, a small score that cancels from large terms keeps its digits, and the transform
  has no reciprocal of Σx² to overflow.
- HC's weights no longer square the residuals, which are already in the scores: 1 for HC0, n/df for HC1, and
  1/(1 − h) or its square for HC2 and HC3.
- `weightedGram` forms the upper triangle of Σ (factor·ωᵢ uᵢ) uᵢᵀ and mirrors it, so the matrix is symmetric. Each
  coordinate whose nonzero scores span less than a fixed range is shifted by its own power of two, and each entry is
  a Dot2 sum (`compensatedDot`) of the shifted values, the shifts restored at the end; an entry that would land below
  the normal doubles, or a coordinate that spans more, is summed from each product's exact pieces and rounded once.
  A middle near the largest double does not overflow on the way, and rows whose scores are parallel give a matrix of
  rank one to rounding however many rows there are.
- The exact path has a work budget. `isExactAffordable` estimates the BigInt work, XᵀX of the whole numbers over every
  row, the elimination of G, the refitted residuals, the scores' products and the Gram entries, from the column count,
  the bits of the widest whole number (`columnBits`, read from the doubles without forming BigInts), the residuals' or
  response's bits and the count of rows of sums. Past the budget the covariance is main's, verbatim: the scores in the
  basis' coordinates and the congruence by R⁻¹.
- On the exact path the covariance carries, for each Wald block (every coefficient, or every one but the constant),
  whether the exact score rows make it singular (`exact-rank-math.ts`: the rows' rank from that column, by
  fraction-free elimination over whole numbers, stopping once the rank is full). `waldF` answers `#NUM!` there, and
  otherwise is main's: the rounded block's inverse. The rounded Gram matrix cannot decide this itself, since rounding
  can leave a singular one full rank and a full-rank one near singular. `scaledCovariance` keeps the verdicts.

## Scope

Every sandwich built on LINEST's orthogonalisation goes through these two functions; which take the exact path is
set by each caller's source. The unadjusted covariance
(R⁻¹D⁻¹R⁻ᵀ) is already a sum of positive terms. GARCH's sandwich (`sandwich-covariance-math.ts`) is a
finite-difference Hessian and score covariance, a different computation, and is left as it is.

## Verification

- New and exact rational sandwiches were compared over generated designs, the residuals given and refitted from the
  response: every family is within rounding of the exact value, HC2 and HC3 within the leverages' own rounding.
- The doubles path was compared with main's code over generated designs, with the source set to the doubles and with
  designs past the budget: every HC, cluster and HAC result is identical.
- `tests/tools/generate_covariance_cancellation_reference.py` writes exact diagonals for cell-dummy designs with
  tiny and large residuals in two or three clusters, the issue's case first. `tests/engine/test_covarianceCancellation.ts`
  checks HC0-HC3, cluster and HAC against them, and DID's clustered constant against √1.75·e. Main's code fails
  all three tests. A weighted perfect fit, a panel with entity effects whose scores are 0, a clustered IV2SLS whose structural moments
  are 0, and a past-budget design whose groups'
  residuals cancel answer as main.
- The same suite keeps what held on main. A cluster whose scores cancel exactly, at any x offset or at a constant
  x, has error 0. HC0, HC1 and HC3's constant that is a mean of identical outcomes has error 0 (HC2 did not hold on main). A clustered Wald test whose group
  scores have rank 1 is `#NUM!` at several x ranges. HAC scores near the largest double give a finite middle, and a
  small cross term beside them survives.
- `tests/engine/test_covarianceExactScores.ts` checks the following:
  - HC keeps a constant's small variance on a shifted binary predictor.
  - Cluster and HAC give a constant that is an exact cell mean a variance of 0, and so do OLS's cluster, HC0-HC3,
    HAC:0 and HAC:1 where the cell means need more digits than a double, and DID's and PANELOLS's clustered errors
    where each cell is its own cluster. The previous head failed both formula tests.
  - A reciprocal of Σx² that would overflow, group or run sums past the largest double, and a variance that is the
    smallest double all come out right.
  - The Wald test answers a full-rank block at extreme scales and gives `#NUM!` for a singular one and for a
    rank-two HC0 block with its columns in every order; a full-rank HC0 block whose rounded determinant is tiny
    answers main's exact F of 1.
  - Repeated rows whose scores are parallel give the Wald test `#NUM!` under HC0, HAC:0, singleton clusters and
    with every value past 2^300.
  - A column too long for one argument list is read: HC0 and two sign clusters give 1/n and ½.
- `tests/engine/test_scoreRows.ts` checks the following:
  - Exact reading and adj(G)·G = det(G)·I over generated designs.
  - Refitted residuals orthogonal to every column exactly, and none for a response in the columns' span.
  - The quotient correctly rounded over generated whole numbers of any length and range, half a unit measured at
    the answer's own exponent.
  - The run and group sums against direct sums.
  - The Gram matrix's shifted and exact-piece paths, coordinates far apart in scale, and a rank-one Gram matrix from
    parallel rows.
  - `columnBits` against `wholeColumn` over generated columns, and the budget on a small and a wide design and on a
    tall one with two groups, where only XᵀX's and the rows' terms decide it.
  - The exact rank against the Gram block's Bareiss determinant over generated rows of every rank.
- Cost: the scores are BigInt arithmetic. Per row it grows with the square of the column count, so HC and HAC with
  few lags cost a constant factor over main's doubles on large fits; the budget bounds the factor. The Gram matrix's
  exact-piece path for a coordinate spanning more than the shared range is outside the budget (#595). The timing is
  in the PR thread, pinned to its commit.
