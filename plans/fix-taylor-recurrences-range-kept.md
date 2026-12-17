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
- A coefficient the plain recurrence kept finite stands. Those it did not are taken from the scaled route all together
  or not at all: only where the bound of every coefficient is within `SCALED_ERROR_LIMIT` of itself and every kept
  coefficient is itself vouched for (an exact 0 or a normal number) and agrees with the scaled one to that limit of
  itself, compared without rounding the limit onto the subnormal grid. Products that overflow while their sum does not have cancelled, and cancellation can leave no digit of the
  rounding of earlier coefficients standing; a series with any coefficient not finite is #NUM! whole, so a partial
  recovery shows nothing, and one beside a kept coefficient that is wrong would show that coefficient.
- A taken or kept coefficient must be 0 or a normal number as a double: a subnormal can keep fewer digits than the
  limit vouches for, and a later division in the same formula carries that loss up into a normal answer.
- The bound is worked in rounded arithmetic, so each step's spread carries a small margin over what it bounds, and
  `boundedStep` normalises every factor it is given so its products keep their digits. The helpers work in a permitted
  form and vouch for nothing outside it: finite mantissas, nonnegative uncertainties and exponents within
  `SUPPORTED_EXPONENT`; at most `MOST_FACTORS` factors a product and `MOST_DIVISORS` divisions, each by a finite
  number other than 0; and a `rounded` allowance that is a power of two. These keep a step's mantissa products and
  BigInt alignment small and every product of an allowance exact.
- Inputs that are not finite are left to the plain recurrence. EXP takes the scaled route only where e^{a₀} is a
  normal double: every coefficient carries it, so elsewhere the kept start cannot be vouched for and nothing is taken,
  and the exact sums, which shift by about |a₀|/ln 2 bits, are not worked for nothing. Far past the doubles the scaled
  start would read as an exact 0, so the gate is needed for correctness too.

## Tests

`tests/engine/test_taylorRangeKept.ts`:

- generated series for each operation: a coefficient the plain recurrence keeps finite stands bit for bit, and one it
  recovers agrees with the plain recurrence worked on inputs scaled into range by powers of two, wherever that
  reference is a normal number; a share of trials must recover one;
- the four formulas above, against mpmath;
- a quotient whose step cancels the rounding of q₀ down to a₂/3: refused where the error outweighs a₂, answered where
  a₂ outweighs it.
- the gate at its threshold: the same quotient refused and answered on either side of the limit;
- coefficients vouched for in scaled form that are subnormal or 0 as doubles stay as the plain recurrence left them;
- the bound of one step stays above the error it bounds after its own rounding;
- EXP of a start whose power is no normal number keeps the plain recurrence's answer.
- a product that recovers an exact 0 from opposite overflowing terms, and one that stays infinite;
- EXP answering where e^{a₀} is normal and not where it is subnormal or 0;
- a kept coefficient below the normal numbers, one whose bound is not small, one wrong beyond the limit, and a kept 0
  that a later division would carry up: each leaves the series as the plain recurrence left it;
- exponents outside the supported range, negative radii, products longer than a step has, divisions it does not bound
  and inexact allowances vouch for nothing;
- LN and quotient coefficients recovered past an overflowing product, which the property skips; a step at the ends of the range is
  worked.
