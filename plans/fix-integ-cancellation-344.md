# fix: INTEG.TEXT reads a sum with x as a constant only where an identity shows it (#344)

## Problem

The ratio reader behind INTEG.TEXT checks a part against the engine's own value only when the part is written from
numbers alone. A sum with x that reads as a constant skips the check, so `x^(2+(0*x+0.1+0.2-0.3)*2^54)` integrates x²
while the engine computes x³.

## Permitted rule (Codex consults 1 and 2; review rounds 1 and 2)

A sum or difference with x whose exact reading is a constant (0 over a divisor with x included) is read only where an
identity each engine step keeps at every x where it has a value shows it constant (`constantValue` in
symbolic-float.ts):

- `a - a` of one interned node; `c·V ∓ ±c·V` for the same V and c from numbers alone, both sides products so both
  flush alike; for the parameter itself, also `x + -x` and x, x^1 and 1·x as one;
- `0·f`, `0/f`, `a/a`, `f^0`;
- steps between constants, evaluated as the engine evaluates them.

The part's own parts are read with their own checks, and the engine's value must then agree with the exact reading, so
a constant shown this way is treated exactly as one from numbers alone. Any other such sum makes the part _disagree_:
every part containing it is `#N/A`, on both passes. A product or quotient read as a constant need not be shown one by an identity, though where the engine has one constant for it the two must still agree; the rest is #404.

Per-coefficient double shadows were tried in earlier rounds and dropped: they miss the rounding of unlike degrees
added together (`x + 0.1 - x - 0.1`) and of `x/10` against `0.1*x`.

## Scope and limits

- Conservative: `x + 1 - x`, `(x+1)*(x-1) - x^2` and `(1/x+1/x) - 2/x` are now `#N/A` (the first is 0 at large x in
  the engine).
- A subnormal argument x: the engine flushes a subnormal result of x^1 or c·x there but not x itself, and its unary minus leaves a tiny positive
  value positive, so the parameter identities hold only where x is 0 or normal (as absorption at a large x is outside).
- Not checked, left to #404: a cancellation that leaves x in the result (`(0.1*x+0.2*x)*10 - 2.97*x`
  repeated), and terms the rules integrate one by one (linearity across an unread sum, by-parts expansions).

## Verification

- Old-vs-new over generated bodies (decimals, 10^14-scale constants, (0.1+0.2−0.3)·2^54, x−x style cancellations):
  no text changes in the sample; the only changes are new `#N/A`.
- `constantValue` against the engine itself at several points, for generated identities, and null for non-identities.
- Generated INTEG.TEXT suites over several seeds; the review's bodies both directions.
