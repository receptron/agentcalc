# feat: INTEG.TEXT of a polynomial times a non-whole power of a linear u (part of #128)

## Scope

One family from #128: p(x)·g(u) with p a polynomial with exact coefficients and g = `SQRT(u)` or `u^e` for a linear
u = a·x + b and an exact constant e that is not whole (`1/3`, `-1/2`, `3/2`). The other #128 families (quadratics
under SQRT, SINH/COSH powers, TAN/SEC powers past 2, irreducible cubics, coefficients past 2^53) stay open.

## Rule

`rootPartsRule` (symbolic-integral-root.ts, pure, tools injected): substitute x = (u − b)/a, so
p(x) = Σ cₖuᵏ exactly (`composedWithLinear`), and ∫p·g dx = Σ cₖ/((k + e + 1)·a) · u^(k+1)·g. Each term goes through
the existing `powerIntegral`, so its exponent must agree with the engine's (an exponent the engine computes as whole
is `#N/A`) and its coefficient must be below 10^15. The body's own g and u are written as they are, so the text has
a value wherever the body does, an odd root of a negative u included. It is one more parts rule in `partsRuleOf`, so
a product with two such factors, or with a cycling or inverse function as well, stays `#N/A`, and p is bounded by
the by-parts degree limit.

## Verification

- Exact texts for the common shapes.
- Generated bodies (polynomial times a root of a positive linear u): F' = f through DERIV.TEXT at points and
  F(b) − F(a) against INTEGRATE; odd roots of a negative u against INTEGRATE only, because DERIV.TEXT writes
  u^(e − 1), which the engine answers `#NUM!` for a negative u.
- The text has a value exactly where the body does at points either side of u = 0.
- Old-vs-new over generated bodies: only `#N/A` answers change, each to a text checked against INTEGRATE.
