# fix: INTEG.TEXT reads a unary minus on a factor and a constant factor written last (#221, #222)

Both defects are in how INTEG.TEXT's product rule collects factors, so they are fixed together. Part of #128.

## Observed

- #221: `-SIN(x)*COS(x)` is `#N/A`, while `SIN(x)*COS(x)` integrates. The parser makes the minus a negation of the first
  factor, and no rule reads a negated SIN or COS factor.
- #222: `x*EXP(100000000*x)*100000000` is `#N/A`, while `100000000*x*EXP(100000000*x)` integrates. A side free of x is
  kept where the body writes it, ∫a·c as (∫a)·c. When ∫a needs a coefficient past 10^15, the rule returned null
  without trying the other order. For x mixed into both sides it already had that fallback (all the factors integrated
  together).

## Contract

The product rule tries, in order, and takes the first answer:

1. a side free of x kept in place, as before, so every answer the rule gave before is unchanged;
2. the factors as written: those free of x in front and the rest integrated together, else all of them together (the
   fallback that already ran when x was on both sides now also runs when step 1 fails);
3. only when the product has a unary minus on a factor: the same with each unary minus taken out, the integral negated
   when their number is odd.

A minus inside another operation (`(-x + 1)*y`, `(-x)^2`) stays in its factor. Bodies whose factors are still outside
the rules stay `#N/A`. `-SIN(x)^2` is a power of a negation, not a product, and is out of scope.

## Implementation

- `src/engine/functions/symbolic-product-factors.ts` (pure): `factorsOf`, moved unchanged, and `signedFactorsOf`.
- `src/engine/functions/symbolic-integral.ts`: `productRule` falls through to `factorProduct` and then
  `signedProduct`. `integrate` is memoised per node (nodes are interned), so the fallbacks reach each inner product once
  and a deeply nested product that fails stays fast.

## Tests

- Unit: factors as written, minus signs taken out and counted, and a seeded check that ± the product of the factors
  equals the body.
- Engine: texts for both issues, answers unchanged for bodies the rule read before, `#N/A` bodies, and generated
  signed and trailing-constant bodies checked by F′ = f and by INTEGRATE.
- A differential against main over generated products: only bodies that were `#N/A` change, and each changed answer
  differentiates back to its body.
