# fix: INTEG.TEXT applies a product's constant factors one at a time (#248, #205)

## Problem

With the parameter on both sides of a product, `factorProduct` multiplied every factor free of x together in front of
the integral. Separately the factors are in range; together they can underflow to 0 or overflow:
`(a*x)*(b*(c*EXP(x)))` wrote `a*b*c*(...)`, 0 at a = b = 1E-200, c = 1E300 where the body has a value.

## Rule (Codex consult)

Each factor free of x stays whole (`factorsOf` already keeps a maximal subtree free of x as one factor), and they are
applied to the integral one at a time in the body's order: `a*(b*(c*F))`. The fallback that integrates all factors
together is unchanged.

The docs' promise is narrowed: the factors keep their grouping and order, but the antiderivative itself can still leave
the double range where the body does not.

## Verification

- The issues' bodies: the text's value agrees with the body's at both extremes.
- INTEG.TEXT suites, with texts that change only in the nesting of constant factors.
