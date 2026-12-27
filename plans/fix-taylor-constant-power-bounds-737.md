# fix: TAYLOR bounds a constant power where a later factor lifts a lost coefficient (part of #737)

## Problem

A power the rational bounds do not take (a fractional, negative or larger-than-64 constant exponent) is still read as
exact: `1E300*(1+1E-200*x)^-1` to order 2 answers 0 at x², where the true coefficient is 1E−100.

## Design (Codex consultation on #737, the family after SQRT)

- `taylor-function-bounds.ts`: a `POWER` rule bounds a varying base to an exponent constant to the order kept by
  `powerStep`'s Miller recurrence from the bounded start, the route `SQRT` takes with 1/2. A base not above 0, a varying
  exponent (the next family) leaves the plain series.
- The view's start is `reducedPowerStart`: e^t is carried scaled (t less whole multiples of ln 2), so a large |m| keeps
  a bound where e^t alone passes the doubles, and its rounding grows with |t| rather than |m|, so a power of two such as
  `2^-1023` keeps a tight start. A constant base is routed too. `boundedPowerStart`, which the root recovery reads, is
  unchanged.
- `taylor-mode.ts`: `calledView` reads a power written either way (`^` or `POWER`) under the name `POWER`. A whole power
  from 0 to 64 keeps the rational bounds' view, which the guard stores first.
- A fifth route generation reads powers beside the earlier four, so a refusal they make stays.
- Out of scope: a call's own internal underflow (#852), nested arguments, variable powers and the later families on #737.

## Tests

`tests/engine/test_taylorFunctionUnderflow.ts`: a lifted lost coefficient written both ways, for fractional, negative and
larger exponents; a structural zero; an equal-power cancellation; the unlifted power; a subnormal its bound holds;
`functionView`'s varying exponent, arity and start nulls; a lifted start past the doubles; a constant base's power, exact and lost; and the generations.
