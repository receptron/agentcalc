# Fix: GLM's identity fits without a constant start inside where the projection is on the edge (#681)

## Problem

A binomial or Poisson identity fit without a constant column starts IRLS from its first step, or, where that leaves
the range, halves back toward the columns' weighted least-squares projection of the constant predictor. Where that
projection is itself on the range's edge (#681's rows at s = 1: the projection is `[0, 1/4]`, the first row's mean 0),
`clearlyInside` refuses it and the fit answers #NUM!, while at s = 1e6 the same data fits. The maximum is inside:
`(√2/12)/s` and `(2 − √2)/4`.

## Change

Codex's recommendation on the issue: a start with every mean positive exists exactly where some coefficients make
every mean positive, and for an identity link that is the feasibility problem `Ad ≥ 1` (A the design in units of each
column's largest entry).

- `glm-positive-start-math.ts` (new, pure):
  - `positiveStart(design, largestMean)` finds the coefficients with the largest margin. It solves the linear program
    "maximise t over (d, u, t) with every row's mean Aᵢd ≥ t, every row's terms Σ|Aᵢⱼ|uⱼ ≤ 1 and u ≥ |d|" with
    LINPROG's simplex, where A is the design with each column in units of its largest entry. That t is the largest
    share any mean can be of the largest row's terms, which is the margin GLM's start must clear. So wherever any
    start clears the margin, this one does.
  - It scales d so the largest mean is `largestMean` and maps it back to the columns' units. It is null where no
    coefficients make every mean positive, or where they would not map back to finite coefficients with every mean
    positive.
  - `signedStart` is a quick start for a design whose every column shares a sign: each coefficient takes that sign.
    `startAnchor` tries it first, then the linear program.
- The largest mean is a half for binomial and the outcomes' average for Poisson, so a start at counts far past 1 is at
  their scale.
- `glm-math.ts` `startAnchor`: for a concave fit (binomial or Poisson identity) without a constant, the projection is
  kept where it is clearly inside; otherwise the anchor is `positiveStart`'s point. Only inputs that answered #NUM!
  before take the new anchor; `interiorFit`, the covariance and the acceptance rules are unchanged.

## Tests

`test_glmNoConstantStart.ts`:

- #681's rows at every scale in the issue (including negative, `1e±300` and `1e6`): s·slope and the z coefficient
  against the closed forms, and the standard errors against the unit fit's. The old test pinned #NUM! here.
- The Poisson identity fit on the same rows: both coefficients a quarter (each score is 1/coefficient − 4).
- Still #NUM!: rows whose maximum is on the edge, and opposite rows no coefficients make positive.
- Codex's narrow-margin rows: a fit at four tiny row sizes, the smallest clearing the margin by a factor of 1 + 5e-7, and `#NUM!` below it;
- a wide design of ten columns; and #681's rows with counts of 2^80 under Poisson (both
  coefficients 2^78).
- `positiveStart`: every mean positive with the largest a half in any column units; null for infeasible designs, a
  zero row, no rows or columns, and coefficients that would not be finite; positive means beside a column whose largest entry is far above its
  others; `signedStart` for shared and mixed signs.

## Left for #792

The program runs only where its tableau is within a cap checked before it is built. Past the cap, where the simplex's
tolerance loses a narrow margin, or where many columns include one of mixed signs, the fit stays `#NUM!` as on main.
