# fix: TAYLOR bounds a constant power where a later factor lifts a lost coefficient (part of #737)

## Problem

A power the rational bounds do not take (a fractional, negative or larger-than-64 constant exponent) is still read as
exact: `1E300*(1+1E-200*x)^-1` to order 2 answers 0 at x², where the true coefficient is 1E−100.

## Design (Codex consultation on #737, the family after SQRT)

- `taylor-function-bounds.ts`: a `POWER` rule bounds a varying base to an exponent constant to the order kept by
  `powerStep`'s Miller recurrence from the bounded start, the route `SQRT` takes with 1/2. A base not above 0, a varying
  exponent (the next family) leaves the plain series.
- The view reads its own power route (`VIEW_POWER_ROUTE`). Its start, `reducedPowerStart`, puts the mantissa in
  [√½, √2) so a base near 1 keeps its size in t, carries e^t scaled (t less whole multiples of ln 2) so a large |m|
  keeps a bound where e^t alone passes the doubles, and rounds by |t| rather than |m|. Its weights are summed exactly
  and rounded once, scaled, so a small fractional exponent keeps an exact derivative and a huge one does not overflow.
  Where a₀^m is an exact quotient (a power of two to a whole power, a whole m up to the limit, an exact dyadic root
  raised to a whole power) or its square is one (2m whole), each coefficient is worked in exact rationals
  (`certifiedPowerSeries`) and rounded once at its own scale: its bound is exact where the rounded double is the
  coefficient, else half a unit of its last digit. It replaces the recurrence's bound. A general real power of any other
  start keeps the recurrence's bound, so a lift deeper than that bound is refused even where main's plain value is
  right: certifying it needs interval exp/log work, left out of this change. The root recovery and `SQRT` keep the recovery route, so their
  answers and refusals are unchanged.
- The power view fails closed: a coefficient that may have lost digits stands only on a finite bound, so one past the
  carried exponents is refused even where its plain value is right. Every other rule keeps main's convention.
- A constant base's power stays read as an input double, as on main: its own underflow is #852's scope, and an exact
  subnormal power such as `2^-1060` stays exact.
- `taylor-mode.ts`: `calledView` reads a power written either way (`^` or `POWER`) under the name `POWER`. A whole power
  from 0 to 64 keeps the rational bounds' view, which the guard stores first.
- A fifth route generation reads powers beside the earlier four, so a refusal they make stays.
- Out of scope: a call's own internal underflow (#852), nested arguments, variable powers and the later families on #737.

## Tests

`tests/engine/test_taylorFunctionUnderflow.ts`: a lifted lost coefficient written both ways, for fractional, negative and
larger exponents; a structural zero; an equal-power cancellation; the unlifted power; a subnormal its bound holds;
`functionView`'s varying exponent, arity and start nulls; a lifted start past the doubles or of a base near 1; a huge exponent's lifted loss; the fail-closed refusals; coefficients that are exactly single doubles kept; a large power, an exact power of two and a small exponent kept; a constant base left as before; `SQRT` on the recovery route, with its older refusal; and the generations.
