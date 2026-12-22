# fix: TAYLOR's power answers each coefficient exactly where its plain recurrence loses precision (#257, #253, #173)

## Problem

`powerSeries` (a^r for a constant r) keeps the plain recurrence where every step keeps its precision. Where a step
overflowed, lost bits below the normal numbers, or lost a weight (r + 1)·j − k, a scaled route with error bounds took
over, and three kinds of answer stayed wrong:

- #257: the scaled route could not vouch for the whole series, so the plain answer stood, a false 0 past an
  overflowed k·a₀.
- #253: the scaled route vouches only to 2^-40 of a coefficient, so main's answer, far less accurate, stood wherever
  it lay inside that bound.
- #173: ACOSH and ASINH of a large quadratic read a reciprocal root whose x³ cancels; the scaled route could not vouch
  for it, and the plain series, with p₂ = finite/∞ = 0, stood.

Answering per coefficient (scaled where vouched, plain elsewhere) was tried and withdrawn: plain coefficients before
the loss can be wrong too, by rounding then cancellation (x⁴ of (1 + 1E20x + 1E-20x² + 2E307x⁵)² was 8192, exactly
1E-40).

## Decision (Codex design consult, recorded in the PR)

Where the plain recurrence loses precision (the same detection as before), the whole series is worked exactly:
p_k = p₀·N_k/(k!·a₀^k), N_k a sum of products of the inputs as whole numbers times powers of two, rounded once.
p₀ = a₀^r is exact for a whole r up to a limit. For a positive a₀ and 2r a whole number up to the same limit (SQRT
among them), each coefficient is rounded as the root of its exact square, so ties are exact too. Otherwise p₀ is e^(r·ln|a₀|)
carried as a double-double, ln taken from a₀ − 1 near 1 so a huge r does not magnify its error, and each coefficient
is correctly rounded unless it lies within that pair's error of a tie. Every order is replaced, not only those after
the loss, because the earlier ones can be wrong as above. A series with no loss keeps the plain answer bit for bit. A
start whose power is not finite answers null as before; one whose power is 0 or subnormal, or a non-finite input,
keeps the plain series.

The scaled power route and the helpers only it used are deleted.

## Consequences

- Several `#NUM!` and plain-answer pins become the correctly rounded coefficients; each new value is from
  `tests/tools/generate_taylor_power_reference.py` (mpmath, exp(r·ln a) from the inputs as doubles).
- Asking for a higher order can change an earlier coefficient, when the higher order is what triggers the exact
  route. The whole-series fallback before had the same kind of dependence.
- Cost: only on the lossy branch; the integers grow with the order, which TAYLOR caps.

## Verification

- `tests/engine/test_exactPowerSeries.ts`: whole powers against a BigInt-fraction oracle, bit for bit, over generated
  series; every coefficient a number or an infinity for exponents across the doubles' range.
- Old against new `powerSeries` over generated series: every changed answer is exactly the exact route's.
