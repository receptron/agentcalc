# fix: a TAYLOR whole power checks only the steps that read a loss (part of #802)

## Problem

`rangeKeptPower` checks a whole power's coefficients with #618's prefix taint: every step from the first base coefficient
not vouched for is checked against the bounded power. A step that reads no loss is then checked too, and the bound cannot
vouch for a normal-sized cancellation, so `(1+x^2-0.5*x^4+1E-200*1E-200*x^3)^2` at 0 to x⁴ is `#NUM!`.

## Design (Codex consultation on #802; products came first in #849)

- A coefficient is checked where it lost a value itself (#618's own flags: below the normal doubles, or Miller's quotient
  rounded below them), or where it reads a loss through the polynomial every route of the power evaluates: the products of
  `wholePower`'s repeated squaring, each worked with the product rule (`termReadsLoss`) and its own underflowed terms.
- An exact 0 among the power's own products is one every term of which has an exact 0 factor: a 0 a cancellation formed
  takes nothing as exact. A base coefficient's exact 0 is #835's (vouched, plain 0). A lost factor with no bound is never
  absorbed, from the base or from a product along the way.
- Miller's recurrence is not analysed separately: `powerFromNonzero` answers Miller's coefficients only where they are
  within 2^−40 of the exact series of the plain base (`keptOrExact`), or that series, so the polynomial decides what a
  coefficient reads.
- Everything else is #835's: `trusted` chooses the bounds, checks are capped to #618's taint and to #835's vouched prefix (so the relaxed mask only shrinks), strict readers and formulas
  outside the grammar keep #618's refusals; #618's prefix squaring losses stay in the strict reading only.

## Tests

`tests/engine/test_taylorRationalUnderflow.ts`, block "TAYLOR's whole power reads a loss only through the terms of its
steps": newly answered squares, cubes and fifth powers from nonzero and zero starts, and two former REFUSED fixtures whose
answer is exact; refused: an inexact zero start, a lost squaring product, lifted losses, absorption of a factor with no
bound (from the base and inside the squaring), and #802's SIN examples outside the grammar.
