# fix: INTEG.TEXT applies a product's constant factors where the body applies them (#248, #205)

## Problem

With the parameter on both sides of a product, `factorProduct` multiplied every factor free of x together, left to
right, in front of the integral. Each is in range alone; multiplied together they can underflow to 0 or overflow:
`(a*x)*(b*(c*EXP(x)))` wrote `a*b*c*(...)`, 0 at a = b = 1E-200, c = 1E300 where the body has a value.

## Rule

`constantSteps` (symbolic-product-factors.ts, pure) walks the body's product tree and lists the factors free of x
innermost first, each on the side the body writes it; where both sides of a product have x, the right side's come
before the left's. `appliedConstants` applies them in turn to the integral of the factors with x:
`(a*x)*(b*(c*E))` gives `a*(b*(c*F))`, the left chain `a*x*b*c*E` gives `a*F*b*c`. The signed reading looks through
unary minuses as `signedFactorsOf` does. A part free of x stays one factor.

## Why this order (Codex consults)

The body never multiplies by the integral F, so no placement of the constants is in range wherever the body is; every
fixed order has extreme values where it fails. Tried and rejected in review: a right fold from the front (zeroes a
left chain applied left to right), and grouping the constants as the body groups them once the factors with x are
removed (`a*(b*c)*F`: b·c underflows where the body never computes it). Following each side's own order of
application, the right side first, fixes the reported cases of both shapes. Documenting the limit only was considered
and rejected, as it leaves the issue's failure in place.

## Accepted costs

- The text can still leave the double range where the body does not (`a*x*b*EXP(x)` at x = 300, a = 1E200,
  b = 1E-200: a·F overflows). Documented.
- Right-nested factors, and a compound factor written after the integral (`a/b`), cost parentheses, so a long sum of
  such terms can pass the cell's text limit where main's text fitted. A left chain of simple factors keeps main's
  length. The cap is kept.

## Verification

- The right-nested shape, plain and signed, at all four points (definite integral from 1 to 2 against e² times the
  constants' product, and the primitive at x = ±300); the left chain at both extremes of the definite integral and
  the two-constant chain at x = 300; the signed two-constant chain's text and its value at x = 300.
- `constantSteps` names exactly the constants `factorsOf` and `signedFactorsOf` read, over generated product trees.
- Mutations (the signed call reading as written; the right-first order flipped) turn the suites red.
- Old-vs-new over generated products: changed texts differ only in the order and grouping of factors free of x.
