# fix: TAYLOR of a variable power below the normal doubles whose exponent starts at a fraction or past 2 (#702)

## Finding

`=TAYLOR(LAMBDA(x,(1E-200+x)^(2.5+x)),0,1)` answers 0, 0 (mpmath: 0, 2.5E−300) and `(1E-200+x)^(3+x)` to order 2 answers
`#NUM!` (mpmath: 0, 0, 3E−200). The factored route f^m·EXP((g − m)·LN f) that #701 added for a start below the normal
doubles builds f^m as a product of exact coefficients, so it admitted only m = g₀ of 0, 1 or 2.

## Fix

- New `taylor-power-start-math.ts` (pure):
  - `boundedPowerStart(f₀, m)`: f₀^m as 2^n · e^(m·ln(mantissa) + frac·ln 2), with f₀ = mantissa · 2^e and e·m split
    exactly by TwoProduct into n + frac; its bound is a power of two at least (2|m| + 4)·EPS, covering Math.log,
    Math.exp and the roundings. Unbounded for a base not above 0, an m that is not finite, an n past the exponents the
    bounded route carries, or a computed exponential (its argument at most (|m| + 0.501)·ln 2 in size) that is no normal double, whose rounding that bound does
    not cover.
  - `powerStep`: Miller's recurrence p_k = Σ ((m + 1)·j − k)·f_j·p_{k−j} / (k·f₀) as a bounded step, the weights exact
    for a whole m below 2^40 and bounded by their rounding otherwise.
- `underflowedVariablePower` admits any finite start; the base power is the product of exact coefficients for m of 0, 1
  or 2 as before, and `powerStep` otherwise. The overflow route and the #686 correction keep m to 0, 1 or 2.

## Checked

- The issue's two formulas and `(1E-120+x)^(3.25-x)` to order 4 against mpmath
  (`generate_taylor_variable_power_reference.py`'s UNDERFLOW_CASES).
- The generated check of the underflow route (base 2^(−q)·u against the same base unshifted) now draws m from 2, 2.5
  and 3, each with q just past where 2^(−q·m) leaves the normal doubles; admitting only 0, 1 and 2 fails it.
- `test_taylorPowerStart.ts`: the start against hand-worked powers of two, Math.pow where the power is normal, the
  refusals, and Miller's weights.
