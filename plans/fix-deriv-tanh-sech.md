# Fix: DERIV.TEXT writes TANH's derivative through SECH (#220)

## Problem

`DERIV.TEXT(LAMBDA(x, TANH(x)))` wrote `1/COSH(x)^2`. `COSH(x)^2` overflows once `|x|` passes about 355, so the text
answered `#NUM!` where the derivative is a finite number (it underflows to 0 further out). Writing it as `1-TANH(x)^2`
would not overflow but cancels to 0 from `|x|` near 19, long before the true value leaves the double range.

## Change

- `symbolic-derivative.ts`: `TANH(f)` differentiates to `SECH(f)^2·f'`. The engine's `SECH` goes to 0 for a large
  argument instead of overflowing, and agrees with `1/COSH(f)^2` wherever that is finite.
- A derivative of order 2 or more differentiates the tree again, which now holds `SECH`. A call without a rule
  differentiates to 0, so `SECH` gets its own rule, `-SECH(f)·TANH(f)·f'`. `SECH` appears only in derivatives: the
  parser still does not read it in a body.

## Scope

- Other rules whose intermediate square overflows while the derivative is finite (`ASINH`, `ACOSH`, `ATAN` past
  `|x|` near 1.3e154) are left as they are: there the true value is near or below the double range, and rewriting
  them needs a different form per function.

## Tests

- `tests/tools/generate_symbolic_reference.py`: the `TANH(x)` case gains the points 400 and -700; the generator
  evaluates with enough working precision (`maxn`) that the large-x values come out as sympy's true values (0 after
  rounding to a double) rather than the noise `1 - tanh(x)^2` leaves at 30 digits. No other case's values change.
- With the old rule the test fails at 400 (`#NUM!`).
- A differential against main over generated bodies holding `TANH`, orders 1 to 3, at points out to `|x|` = 1000:
  wherever both give a number they agree, and every point that differs is one where main answered an error.
