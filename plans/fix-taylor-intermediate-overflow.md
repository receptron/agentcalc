# fix: TAYLOR's sine and cosine recurrence overflows in an intermediate where the coefficient does not (#169)

## Problem

#272 kept the product, quotient, EXP and LN recurrences in range. SIN, COS, SINH and COSH still overflowed in a step
while the coefficient it builds is finite: j·a_j in s_k = (1/k) Σ j a_j c_{k−j} and c_k = ∓(1/k) Σ j a_j s_{k−j}, as in
`SIN(1E308*x^2)`, which answered `#NUM!`. TAN, COT, SEC and CSC are built from them and failed with them.

## Scope

Part of #169. This PR changes only the sine and cosine recurrence. The inverse functions answer as on `main`; see
"Left for #169".

- Variable powers take EXP(exponent·LN(base)); with #272 they keep their coefficients in range. The issue's
  examples whose coefficients truly pass the largest double stay `#NUM!`.

## Fix

The rule #168 and #272 use: where every coefficient of the plain recurrence is finite, it is the answer, bit for bit;
a coefficient it loses is taken from the scaled route of `rangeKeptRecurrence.ts` only where that route vouches for it.

- `rangeKeptParts` generalises `rangeKeptRecurrence` to a recurrence that builds several series at once: each part is
  recovered or left on its own, so a cosine that truly overflows does not take the sine's recovered coefficients with
  it. `rangeKeptRecurrence` is the one-part case.
- `sineCosine` runs sine and cosine interleaved on the scaled route, its start taken within a few roundings of
  Math.sin, Math.cos, Math.sinh or Math.cosh.

## Left for #169

The inverse functions ASIN, ACOS, ATANH, ATAN and ASINH, costed here and not done.

- What it would buy: `ASIN(1E308*x^2)`, whose derivative a′ overflows in (k+1)·a_{k+1} before the integration divides
  it back, would answer `0, 0, 1E308` where it answers `#NUM!`; ATAN and ASINH of a start whose square passes the
  largest double would answer their slope where it is a wrong 0, as `ASINH(1E308+1E307*x)` (0.1).
- What was tried: integrating a′·g(a) in one step on the scaled route, and for ATAN and ASINH working g on the series
  scaled by the power of two that brings a₀ near 1, with the 1 in g written as s².
- Why it is unsound as tried (Codex review of the first version):
  - The scaled route took the factor g(a) as exact. Its rounding is not in the bound, so a coefficient just past the
    largest double was answered as a finite number: `ATANH(0.9999999999+3.5953865671722714E298*x^2)` gave a finite
    x² coefficient where the true one, b/(1−a²), passes the largest double; ASIN and ACOS did the same.
  - An exact scaling of the input does not keep g's own recurrence from cancelling. ASINH and ATAN of
    [A, A·r, A·r²/2] and [A, A·r, A·r²] (A = 75·2^520 and 5·2^520, r = 3·2^100) answered a large wrong coefficient
    where the truth is tiny, or of the wrong sign.
  - `ATAN(1E200+1E305*x)` to order 3 still passed the largest double before the final scaling.
- What a sound version needs: g formed on the bounded route too, so each factor coefficient carries an error bound
  that covers its rounding and the cancellation in 1 ± a²; the integration taking that bound in, and answering only
  where the result is within the limit; and the scaling applied so no intermediate passes the range before it is
  undone.

## Verification

- Old (`origin/main`) and new `SERIES_RULES` side by side over generated series: ordinary coefficients, a wide range
  of decades, and coefficients near the largest double, several seeds. Ordinary and wide: every answer the same, bit
  for bit. Near the limit, only the sine family moves, and the inverse functions answer as on `main`, Codex's cases
  included.
- The sine family against the first version of this PR: unchanged on all of the above.
- `tests/engine/test_taylorFunctionOverflow.ts`: the issue's SIN case and its neighbours against mpmath
  (`tests/tools/generate_taylor_function_overflow_reference.py`); a sine recovered beside a cosine that overflows; and
  sine and cosine bit for bit on ordinary series. The mpmath cases and the recovered sine fail on `main`, and the
  recovered sine fails with both series judged as one part.
