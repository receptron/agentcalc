# fix: TAYLOR's sine and cosine recurrence overflows in an intermediate where the coefficient does not (#169)

## Problem

#272 kept the product, quotient, EXP and LN recurrences in range. SIN, COS, SINH and COSH still overflowed in a step
while the coefficient it builds is finite: j·a_j in s_k = (1/k) Σ j a_j c_{k−j} and c_k = ∓(1/k) Σ j a_j s_{k−j}, as in
`SIN(1E308*x^2)`, which answered `#NUM!`.

## Scope

Part of #169. Only SIN, COS, SINH and COSH as TAYLOR's whole answer change; every other rule, and these four wherever
another node reads them, answers as on `main`. See "Left for #169".

- Variable powers take EXP(exponent·LN(base)); with #272 they keep their coefficients in range. The issue's
  examples whose coefficients truly pass the largest double stay `#NUM!`.

## Fix

A permitted list, not a test of what to refuse. Twice in review a rule of the form "take a coefficient wherever the
scaled route vouches for it" let a wrong value through: the vouching bounds one coefficient's error relative to itself,
and that is not enough for what later reads it, nor at the edge of the range. So recovery is now the exception, granted
where its bound is shown to suffice:

- The series rules all answer the plain recurrence, as on `main`: `sineCosine` is main's. TAN, COT, SEC, CSC, and any
  product, quotient or composition that reads a sine or cosine, get the plain series.
- Only where the root of the LAMBDA is a call to SIN, COS, SINH or COSH whose plain series has a coefficient that is
  no finite number does `taylor-mode.ts` evaluate that call again by `RECOVERED_AS_ANSWER`, through
  `recoveredSineCosine`. Its answer is TAYLOR's output and nothing reads it, so the limit on each coefficient's error
  is the whole claim.
- The same inversion for the argument, after a third review found the route trusting the argument's coefficients as
  exact: a slope lost to a rounded sum, as in `(1E180*x+2E154*x)-1E180*x`, or to products that underflow, read as an
  exact 0 and was answered. So the call recovers only where its argument is written as an exact polynomial and the
  series is expanded at 0, as `taylor-exact-polynomial.ts` decides from the expression alone: a left-associated sum or difference of
  terms, each a literal, the variable, the variable to a literal positive whole power, or a literal times one of those,
  every power once, unary minus allowed. Then each coefficient of the argument's series is a written literal, formed
  by no rounding. Anything else, a product of literals, a sum times the variable, a nested call, a reference, a point
  other than 0, answers as on `main`.
- `recoveredSineCosine` runs sine and cosine interleaved on the scaled route of `rangeKeptRecurrence.ts`, its start
  taken within a few roundings of Math.sin, Math.cos, Math.sinh or Math.cosh. `rangeKeptParts` recovers each series
  on its own, so a cosine that truly overflows does not take the sine's recovered coefficients with it.
- `rangeKeptParts` takes a coefficient only where its value plus its error bound lies below the largest double with a
  margin: a double is finite up to half an ulp past MAX_VALUE, and a value within its bound of MAX_VALUE can lie beyond
  it. `rangeKeptRecurrence`, which #272's operations use, is unchanged.

Refused on purpose, and pinned as `#NUM!` in the test: the quotients TAN, COT, SEC and CSC, where cancellation turns
a recovered coefficient's small error into a wrong answer for Codex's four cases
(`TAN(0.5+1.4E154*x-1.0707528800938292E308*x^2)` would have given 2.27E292 for 1.55E292), and a quotient refused by the
rule even where a recovery would have been right, as `TAN(1E308*x^2)`; a sine read by any other node, as
`0.5*SIN(1E308*x^2)`; an argument whose coefficients a rounded operation formed, Codex's three `COS` cases; a point
other than 0; and a coefficient near the largest double, as SINH's x² in
`SINH(1.2E-8+1.7976931348623157E308*x^2)`, which lies past it by more than half an ulp.

## Variable powers

`power` works f^g as EXP(g·LN f) in doubles, so where LN f or g·LN f passes the largest double the answer is `#NUM!`
though the coefficient fits; and where the start of g is a whole number the route forms terms of order (LN f)² that
cancel, as in `(1+1E308*x)^(1+x)`.

- `taylor-variable-power-math.ts`: with m = g₀ ∈ {0, 1, 2}, f^g = f^m · EXP((g − m)·LN f). The exponential starts at
  exactly 1, and the cancelling terms are never formed. LN f, (g − m)·LN f, its EXP, f^m and the product are built
  interleaved on `rangeKeptParts`, each step taking the bounds of the steps before it, and only the product is taken.
  No plain value is offered, so every coefficient comes from the bounded route: this route's own doubles can be finite
  and still wrong, by cancellation or underflow (review round 1).
- `taylor-mode.ts`: tried only when the plain answer is an error, for a root `^` or `POWER` of two exact polynomials at
  0 (the same gate as the sine and cosine recovery), so every answer the plain route gives is kept.
- Not covered: a power another rule reads, a start of g that is no whole number up to 2, a point other than 0. The
  underflow side is #582, and a constant power whose start's power underflows is #584.

## Left for #169

A sine or cosine read by another rule, TAN, COT, SEC and CSC among them: a sound version would pass each recovered
coefficient on with its error bound and have the reader take that bound in, answering only where its own result is
within the limit, as the quotient that cancels in Codex's cases would not be.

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

- Old (`origin/main`) and new `taylorCoefficients` side by side over generated series: each one-argument rule as the
  root, and the same call times 2, divided by the rule of another series, plus 1, and negated; arguments written as
  exact polynomials and in nested (Horner) form, mostly at 0 and some at another point; ordinary coefficients, a wide
  range of decades, and coefficients near the largest double, several seeds. Only a root that is a call to SIN, COS,
  SINH or COSH of an exact polynomial at 0 changes, only where `main` answered `#NUM!`, and every changed coefficient
  agrees with the sine and cosine recurrence worked in mpmath at 120 digits.
- `tests/engine/test_taylorExactPolynomial.ts`: each permitted form, and each near miss refused.
- `tests/engine/test_taylorFunctionOverflow.ts`: the recovered cases against mpmath, a circular cosine's sign
  included; the refused cases above; a sine recovered beside a cosine that overflows; a plain −0 kept in a recovered
  series; and sine and cosine, plain and recovered, bit for bit on ordinary series whose steps stay inside the
  doubles. The mpmath cases fail on `main`; the cosine's fails with its sign flipped; the quotients fail if the rules
  read the recovered series; `0.5*SIN` fails if any call, not only the root, recovers; Codex's `COS` cases fail
  without the polynomial gate, the point case without the check of 0, the SINH edge without the ceiling, and the −0
  if a recovered part overwrites what the plain recurrence kept.
