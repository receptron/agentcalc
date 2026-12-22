# feat: INTEG.TEXT of a polynomial times a non-whole power of a linear u (part of #128)

## Scope

One family from #128: p(x)·g(u) with p a polynomial with exact coefficients and g = `SQRT(u)`, `u^e` or
`POWER(u, e)` for a linear u = a·x + b and an exact constant e that the engine does not compute as whole (`1/3`,
`-1/2`, `3/2`). The other #128 families (quadratics under SQRT, SINH/COSH powers, TAN/SEC powers past 2, irreducible
cubics, coefficients past 2^53) stay open.

## Rule

`rootPartsRule` (symbolic-integral-root.ts, pure, tools injected): substitute x = (u − b)/a, so p(x) = Σ cₖuᵏ exactly
(`composedWithLinear`), and ∫p·g dx = Σ cₖ/((k + e + 1)·a) · u^(k+1)·g. An exponent the engine computes as whole is
`#N/A` outright, as the body is a polynomial there. Each term goes through the existing `powerIntegral`, so its raised
exponent must agree with the engine's. The polynomial in u, as well as each written coefficient, stays below 10^15.
The body's own g and u are written as they are, so the text has a value wherever the body does, an odd root of a
negative u included, within the floating-point limits docs/functions.md states. It is one more parts rule in
`partsRuleOf`, so a product with two such factors, or with a cycling or inverse function as well, stays `#N/A`, and p
is bounded by the by-parts degree limit.

Not covered here: a polynomial written with `x^0` is read with that term as 1 by the rational reader every rule
shares, so the text has a value at 0 where the body is `#NUM!`. That is the class #405 tracks.

## Verification

- Exact texts for the common shapes, and `POWER(u, e)` against `u^e`.
- Generated bodies (a polynomial with a varying term times a root of a positive linear u): F' = f through DERIV.TEXT
  at points where the body has a value, and F(b) − F(a) against INTEGRATE, which must answer a number.
- Odd reciprocal roots of a negative u against INTEGRATE only, because DERIV.TEXT writes u^(e − 1), which the engine
  answers `#NUM!` for a negative u; other exponents of a negative u: the text has no value, as the body has none.
- The text has a value exactly where the body does at points either side of u = 0.
- Declines, each guard checked by removing it: two roots, the degree limit, a coefficient in u past 10^15, exponents
  the engine computes as whole.
- Old-vs-new over generated bodies: only `#N/A` answers change, each to a text checked against INTEGRATE.
