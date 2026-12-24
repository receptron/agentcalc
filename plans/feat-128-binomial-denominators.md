# feat: INTEG.TEXT integrates a polynomial over a binomial a·xⁿ + b (#128)

#128 lists rational functions whose denominator does not split into linear and quadratic factors over the rationals
(`1/(x^3 + 2)`): today `#N/A`, as partial fractions stop at quadratic bases. This PR adds the binomial denominators
a·xⁿ + b, the family whose roots are known in closed form, and closes #128 with its remaining limits documented.

## Contract

- **Scope.** p/(a·xⁿ + b), exact a, b ≠ 0, 3 ≤ n ≤ 30, deg p < n after the power rule takes the polynomial part: the whole
  denominator once the ratio is reduced (reducible binomials such as `x^7 + 1` included), or one `APART` term to the power 1 beside linear
  and quadratic ones. Unless an earlier rule applies, a power of the binomial and every other irreducible base past quadratic stay `#N/A`; a general
  RootSum rule is left to a separate issue.
- **Method.** With R = |b/a|^(1/n), t = x/R and s = sign(a/b), the roots are R·e^(iπk/n), k odd for s = 1 and even for
  s = −1, simple. The residue at each is −z·p(z)/(n·b); a pair contributes A·ln qₖ − 2B·atan((t − cos θₖ)/sin θₖ). Each
  number is a sum of exact fractions times R^e and `COS` or `SIN` of `k/n*PI()`, the angle reduced in integers, so which
  roots are real and which terms vanish is decided exactly, never by a float tolerance.
- **Real roots.** Written through ln|a·xⁿ + b| = Σ ln|t − tₖ| + Σ ln qₖ + const with the reduced divisor, so at the double
  nearest a lone real root the text has a value where the body does, unless the body's own divisor rounds differently;
  two real roots add ln|(t − 1)/(t + 1)| as the existing `1/(x^2 - 2)` text does, with its limit where t rounds to ±1.
- **Order.** Only on the last pass, after partial fractions failed on the whole body, with its own ratio cache (the
  first passes' failures are cached per ratio), so every body an earlier rule answered keeps its text: `x^2/(x^3 + 2)`
  stays `"1/3*LN(ABS(x^3 + 2))"`.

## Files

- `src/engine/functions/binomial-fraction-math.ts` (new): the LN and ATAN factors as exact radical terms. Pure.
- `src/engine/functions/symbolic-integral-binomial.ts` (new): writes them.
- `src/engine/functions/symbolic-integral.ts`: `partialFractionTerm` and `rationalIntegral` try the rule on the last pass.

## Tests

- `tests/engine/test_binomialFractionMath.ts` (new): F′ = p/(a·xⁿ + b) in doubles over generated p, a, b, n; the real-root
  decisions; one structure in full; the declined inputs.
- `tests/engine/test_symbolicIntegralBinomial.ts` (new): texts, the earlier rules' texts kept, a value at a rounded real
  root, F′ = f and INTEGRATE over generated binomials, the `#N/A` limits.
- sympy cases for cubic, quartic, quintic and septic binomials and one beside a linear factor; fixture regenerated.
- Behaviour kept: base and branch side by side over generated binomial ratios: no answered text changed; the new texts
  checked F′ = f at high precision.
