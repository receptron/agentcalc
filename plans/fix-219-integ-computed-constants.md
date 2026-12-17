# fix: INTEG.TEXT reads a computed constant exactly only where the engine agrees (#219)

Part of #128.

## Observed

INTEG.TEXT reads every part of a body written from numbers alone as an exact fraction: `0.1 + 0.2` is 3/10. The
engine computes the same part step by step in doubles. Where those steps cancel, the two values differ, and the exact
reading integrates a different body:

- `x^(2+(0.1+0.2-0.3)*2^30*2^24)` reads as x² and answers x³/3, but the engine computes the exponent as 3.
- The same holds for `SIN(x)^e`, `TAN(x)^e`, `POWER(x, e)`, and a coefficient such as `(0.1+0.2-0.3)*2^54*x`.

## Contract

- A node written from numbers alone (numbers, negation, + − * /, ^ and `POWER`) is read exactly only when its exact
  value and the engine's double agree.
  - **Agree** means both are 0, or they are within a relative bound far above a chain's rounding.
  - Otherwise the ratio reader reads that node as no ratio.
- Every rule that reads a constant through the reader then refuses it, including the exponent of every power rule.
- A factor free of x that is refused is still taken by linearity, written as the body writes it: `(0.1+0.2-0.3)*2^54*x`
  is `(0.1 + 0.2 - 0.3)*2^54*(1/2*x^2)`. An exponent refused this way makes the power `#N/A`.
- The engine's value is computed step by step with the engine's own step rules: `^` and `POWER` by the engine's
  `power`, a product or quotient below the smallest normal double flushed to 0 by `flushedSubnormal`, a sum or
  difference kept as it is. A part with a step the engine answers as an error (division by 0, overflow, a negative
  base to a fraction) is refused outright; it is not read exactly instead.
- The check is on each whole part written from numbers alone, not on the steps inside it. A step may cancel as long
  as the whole part agrees: `(x+(1-(0.1+0.2-0.3)))^2` integrates as before.
- A constant the engine reaches up to rounding is read exactly as before: `(0.1+0.2)*x` is `3/20*x^2`.
- **Cost.** A part that disagrees inside a linear u, such as `(x+1*(0.1+0.2-0.3))^2`, makes u unreadable, so that body
  is now `#N/A`. Main answered it correctly, because the power rule keeps u as written. A rule-by-rule check would keep
  such answers; this PR takes the single reader-level check, which cannot be wrong where it refuses.
- **Left out.** Cancellation inside a part with x, such as `(x + 0.1 + 0.2 - 0.3)*2^54`, has no constant to compare and
  is read exactly as before.

## Implementation

- `src/engine/functions/symbolic-float.ts` (pure):
  - `powerParts`, moved from `symbolic-integral.ts`;
  - `numberTreeValue` (a number, `STEP_ERROR`, or null for a node that is not written from numbers alone), and
    `floatOf` on top of it, which replaces the plain-double `floatOf` moved from `symbolic-integral.ts`;
  - `agreesWithEngine(q, value)`, which is new.
- `src/engine/functions/symbolic-product-factors.ts`: `factorsOf` and `signedFactorsOf` split only products with x
  and take out only minuses on them, so a part free of x that is now kept as written still runs its steps in the
  body's order (split, its factors could underflow in a new order). A minus on a number now stays with the number.
- `src/engine/functions/symbolic-rational-reader.ts`: a whole part written from numbers alone is read by an
  unchecked exact reader, then checked once with `agreedConstant`.

## Tests

- **Unit:** `numberTreeValue` against the engine's value or error for seeded constant chains, whose terms include
  subnormal differences, subnormal fractional powers and error steps; `agreesWithEngine` in both directions.
- **Engine:** the issue's bodies are `#N/A`; a refused factor is kept as written; constants that agree are read as before.
- **Differential against main:** only bodies with a refused constant change.
