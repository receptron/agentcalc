# fix: TAYLOR's product, quotient, EXP and LN recurrences overflow where their coefficients do not (#169)

## Problem

The recurrences in `src/engine/functions/taylor-series-math.ts` form products that can leave the number range while
the coefficient they build does not, so TAYLOR answered `#NUM!`:

- the quotient: `=TAYLOR(LAMBDA(x, 1.5E308/(1E308+1.5E308*x)), 0, 1)`, b_j·q_{k−j};
- LN: `LN(1E308+1.5E308*x)`, j·l_j·a_{k−j};
- EXP: `EXP(709+1.1*x^2)`, j·a_j·e_{k−j};
- the Cauchy product: `(1E308+1.5E308*x)*(1.5-1.5*x)`, a_j·b_{k−j}.

## Scope

Part of #169. Left for later:

- SIN and COS, a coupled recurrence of two series;
- ASIN's derivative, which overflows in `derivedSeries` before the integration divides it back;
- ASINH and ATAN, whose radicand a² is out of range before the root brings it back, so the scaled form would have to
  pass between operations;
- variable powers take EXP(exponent·LN(base)), so they gain only what these four recurrences gain.

## Fix

The design #168 and #240 use for the constant power, in its own pure file `rangeKeptRecurrence.ts`:

- Where every coefficient of the plain recurrence is finite, it is the answer, bit for bit.
- Otherwise the series is also built on a scaled route: each step is a sum of products of factors held as a
  mantissa and a power of two, every product exact (`productPieces`), the sum rounded once (`scaledSum`), then divided
  by each exact divisor. Each coefficient carries a bound on its error: every product's spread from its factors'
  bounds, the sum's rounding and each division's.
- A coefficient the plain recurrence kept finite stands. One it did not is taken from the scaled route where its bound
  is within `SCALED_ERROR_LIMIT` of itself, and stays as it was elsewhere: products that overflow while their sum does not have
  cancelled, and cancellation can leave no digit of the rounding of earlier coefficients standing.
- Inputs that are not finite are left to the plain recurrence.

## Tests

`tests/engine/test_taylorRangeKept.ts`:

- generated series for each operation: a coefficient the plain recurrence keeps finite stands bit for bit, and one it
  recovers agrees with the plain recurrence worked on inputs scaled into range by powers of two, wherever that
  reference is a normal number; a share of trials must recover one;
- the four formulas above, against mpmath;
- a quotient whose step cancels the rounding of q₀ down to a₂/3: refused where the error outweighs a₂, answered where
  a₂ outweighs it.
