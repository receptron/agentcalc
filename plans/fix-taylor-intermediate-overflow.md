# fix: TAYLOR's sine, cosine and inverse-function rules overflow in an intermediate where the coefficient does not (#169)

## Problem

#272 kept the product, quotient, EXP and LN recurrences in range. The rest of #169 overflowed in a step while the
coefficient it builds is finite, answering `#NUM!` or a slope of 0:

- SIN, COS, SINH, COSH (and TAN, SEC, CSC through them): j·a_j in s_k = (1/k) Σ j a_j c_{k−j}, as in `SIN(1E308*x^2)`;
- ASIN, ACOS, ATANH: the derivative a′ that the rule integrates, (k+1)·a_{k+1}, as in `ASIN(1E308*x^2)`;
- ATAN and ASINH of a start near the largest double: the radicand's a₀², so 1/(1 + ∞) and ∞^(−1/2) gave a slope of 0,
  as in `ASINH(1E308+1E307*x)`.

## Scope

- Variable powers take EXP(exponent·LN(base)); with #272 they already keep their coefficients in range. The issue's
  examples whose coefficients truly pass the largest double stay `#NUM!`.
- ACOSH of a start whose square overflows is `#NUM!` because Excel's ACOSH is (#101), so it takes no scaling.
- A square that overflows at a later coefficient while the start's does not is left as it was: its coefficients
  mostly overflow themselves, and the rule below refuses to recover from such a factor.

## Fix

One rule throughout, the one #168 and #272 use: where every coefficient of the plain recurrence is finite, it is the
answer, bit for bit; a coefficient it loses is taken from the scaled route of `rangeKeptRecurrence.ts` only where that
route vouches for it.

- `rangeKeptParts` generalises `rangeKeptRecurrence` to a recurrence that builds several series at once: each part is
  recovered or left on its own, so a cosine that truly overflows does not take the sine's recovered coefficients with
  it. `rangeKeptRecurrence` is the one-part case.
- `sineCosine` runs sine and cosine interleaved on the scaled route, its start taken within a few roundings of
  Math.sin, Math.cos, Math.sinh or Math.cosh.
- `integratedProduct` forms an inverse function's c_k = (1/k) Σ j a_j f_{k−j} in one step on the scaled route, where the
  plain one forms a′ first. It reads f only up to its next-to-last coefficient, which is all c needs.
- For a start whose square passes the largest double, the inverse rules work g on b = s·a, s the power of two that
  brings a₀ near 1, with the 1 in g written as s²: a′·g(a) = s^degree·b′·g_s(b), degree 0 for ASINH and 1 for ATAN.
  The coefficients are scaled back once at the end. The scaling is taken only where every b_k is exact, as a
  coefficient scaled below the smallest double can matter times a large one, and where b² is in range.
- A factor built from a square that passed the largest double is finite but wrong (1/(1 + ∞) = 0); recovering a
  coefficient from it would put a wrong number where `#NUM!` stood. Such a factor keeps the plain integration.

## Verification

- Old and new `SERIES_RULES` and the series operations side by side over generated series: ordinary coefficients and
  coefficients over a wide range of decades, several seeds; every answer the same, bit for bit.
- The same over series with coefficients near the largest double: every coefficient that moved checked against the
  recurrences worked in mpmath; each lies within the limit of it, or within the smallest double of a subnormal one.
- `tests/engine/test_taylorFunctionOverflow.ts`: the issue's cases and their neighbours against mpmath
  (`tests/tools/generate_taylor_function_overflow_reference.py`); a sine recovered beside a cosine that overflows; the
  plain answer kept where scaling loses a coefficient that matters and where the factor's square overflowed; and
  sine, cosine and the integrated product bit for bit on ordinary series. The mpmath cases and the recovered sine fail
  on the old code; the two that pin the plain answer fail without the exactness check and the square's gate.
