# feat: INTEG.TEXT nests a by-parts sum whose expanded coefficients pass 10^15 (#128)

#128 lists "By-parts sums whose exact coefficients pass 2^53 (`x^19*EXP(x)`): today `#N/A`, as coefficients are written
exactly." The expanded sum Σₖ (−1)ᵏ p⁽ᵏ⁾·Gₖ₊₁(u)/aᵏ⁺¹ needs i!/|a|ⁱ⁺¹, past 10^15 from `x^18*EXP(x)` on. This PR writes
that sum nested where the expanded one cannot be written. The issue stays open for its other families.

## Contract

- **Method.** Iᵢᵏ = ∫xⁱ·Gₖ(u) = xⁱ·Gₖ₊₁(u)/a − (i/a)·Iᵢ₋₁ᵏ⁺¹, I₀ᵏ = Gₖ₊₁(u)/a, by parts once per level; ∫p·g(u) is
  Σ cᵢ·Iᵢ⁰. The numbers written are p's coefficients, i/a and ±1/a, each still below 10^15.
- **Order.** Only on the last pass (`PASSES`, the value renamed from `"root"` to `"fallback"` as it now holds both late
  rules), after the expanded sum failed on the whole body: `100000001*x*EXP(100000001*x)` keeps its expanded text through
  the product's retry with its constant, where nesting `x*EXP(100000001*x)` first would have taken it.
- **Reach.** Every caller of the by-parts sum: p·g(u) for g among EXP, SIN, COS, SINH and COSH, and the polynomial times
  a product-to-sum term. Not the EXP, SINH or COSH times SIN or COS rule: each of its levels holds a SIN and a COS
  integral, so its nesting doubles per level; it stays `#N/A` past 10^15.
- **Precision.** As the expanded sum: its terms reach i!/|a|ⁱ⁺¹·G, so near 0 they cancel to a small value with the absolute
  error of the large ones; docs/functions.md says so.

## Files

- `src/engine/functions/symbolic-integral-nested-parts.ts` (new): `nestedParts`, `CyclingCall`.
- `src/engine/functions/symbolic-integral.ts`: `byParts` tries `expandedParts`, then, on the last pass, `nestedParts`.

## Tests

- `tests/engine/test_symbolicIntegralNestedParts.ts` (new): the `x^18*EXP(x)` text in full, SIN and a slope of 1/3,
  `x*EXP(100000001*x)` (was `#N/A`), F(b) − F(a) against INTEGRATE on intervals where the integrand dominates the
  rounding, and the `#N/A` limits; `x^18*EXP(x)` and `x*EXP(100000001*x)` leave test_symbolicIntegral.ts's `#N/A` lists.
- sympy cases at degrees 18 to 20; fixture regenerated.
- Behaviour kept: base and branch side by side over generated high-degree polynomials times cycling calls: no answered
  text changed; the new texts checked F′ = f in high precision.
