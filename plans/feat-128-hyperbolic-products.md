# feat: INTEG.TEXT integrates powers and products of SINH and COSH (#128)

#128 lists "powers and products of SIN, COS, SINH and COSH" among the rules INTEG.TEXT lacks. The circular half shipped in
`plans/feat-128-trig-products.md`; this plan is the hyperbolic half. The issue stays open for its other families.

## Contract

The rule takes the same products as the circular one, with SINH(uᵢ) and COSH(uᵢ) in place of SIN and COS:

- each uᵢ = aᵢ·x + bᵢ linear with an exact nonzero slope;
- each factor to a whole power n ≥ 1, the powers summing to at most `MAX_TRIG_DEGREE`;
- alone, or times an exact polynomial (then by parts, through the core table's SINH/COSH cycle).

Main already integrates one bare SINH or COSH, alone or times a polynomial; what it lacked is a product of two or more
such factors in x, or one written to a whole power (`SINH(x)^2`, and `x*SINH(x)^1`, which the parts rule does not read;
the circular rule now expands `x*SIN(x)^1` the same way). Factors free of x stand beside them as in the core table.

**Method.** The hyperbolic product-to-sum identities (A&S §4.5):

- sinh A·sinh B = ½(cosh(A + B) − cosh(A − B))
- cosh A·cosh B = ½(cosh(A + B) + cosh(A − B))
- sinh A·cosh B = ½(sinh(A + B) + sinh(A − B))

Angles are normalized by sinh(−θ) = −sinh θ and cosh(−θ) = cosh θ, equal terms merged, and each term integrated: c·SINH → c/α·COSH,
c·COSH → c/α·SINH; a term with α = 0 is a constant times x (COSH(0) = 1 gives c·x).

**Families do not mix.** A product with a circular and a hyperbolic factor, both varying with x (`SIN(x)*SINH(x)`), is
`#N/A`: no product-to-sum identity joins them. A factor free of x is taken out first, so `SINH(x)*COS(1)` is integrated.

**Constants.** A term with α = 0 and β ≠ 0 writes SINH(β) or COSH(β); where that overflows the text would be `#NUM!` at every x,
so the answer is `#N/A` (`COSH(x)*COSH(x + 800)`), as the circular rule refuses a constant past the circular limit.

**Precision.** As for the circular rule, terms can cancel where the body is small. A written angle is a sum of the body's, so
near the body's own overflow the text can leave the double range where the body does not (`SINH(x)^2` at 355.5 is finite;
its text's `SINH(2*x)` is not). The core table's floating-point limits already say so.

## Unchanged behaviour

The rule takes products main answered `#N/A` for: two or more SINH/COSH factors with x, one to a whole power, and a
polynomial times one SIN, COS, SINH or COSH written to the power 1. A polynomial times one bare call keeps main's parts
text. Checked on samples, not exhaustively: origin/main and the branch were run side by side over generated sums of
products of SIN, COS, SINH, COSH, EXP, TAN, SEC, LN, SQRT, ATAN and polynomials, with powers including 1; every sampled
body main answered kept its text.

## Tests

- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- `tests/engine/test_symbolicIntegralHyperbolic.ts`: text shapes, the `#N/A` bodies above, generated products (F' = f by
  DERIV.TEXT and F(b) − F(a) against INTEGRATE).
- `tests/engine/test_trigProductMath.ts`: generated factors of either family, the expansion against the product and the
  integrated terms' derivative; a mixed family is null.
