# fix: INTEG.TEXT multiplies a product's constant factors as the body groups them (#248, #205)

## Problem

With the parameter on both sides of a product, `factorProduct` multiplied every factor free of x together, left to
right, in front of the integral, whatever their grouping in the body. Each is in range alone; grouped otherwise they
can underflow to 0 or overflow: `(a*x)*(b*(c*EXP(x)))` wrote `a*b*c*(...)`, 0 at a = b = 1E-200, c = 1E300 where the
body has a value.

## Rule

`groupedConstants` (symbolic-product-factors.ts, pure) takes the body's own product tree and leaves out the factors
with x, so the constants are multiplied as the body groups them: `((a*x)*b)*c` gives `(a*b)*c`, as before, and
`(a*x)*(b*(c*E))` gives `a*(b*c)`. The signed reading looks through unary minuses as `signedFactorsOf` does.

A first attempt (Codex consult) applied each constant in turn from the right; review showed that zeroes a left chain the
body applies left to right (`a*x*b*c*EXP(x)`), and lengthens its text. Following the body's tree fixes both shapes and
leaves left chains written as before.

The docs' promise is narrowed: the constants keep the body's grouping, but the antiderivative, or a step of the text,
can still leave the double range where the body does not.

## Verification

- Both shapes at both extremes: the definite integral from 1 to 2 equals e² times the constants' product.
- `groupedConstants` both directions; INTEG.TEXT suites unchanged.
