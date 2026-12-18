# fix: DERIV.TEXT writes TANH's derivative through SECH (#220)

## Problem

`DERIV.TEXT(LAMBDA(x,TANH(x)))` wrote `1/COSH(x)^2`. Evaluated where COSH's square overflows (at half the argument where COSH
itself overflows), the text answered `#NUM!`, where TANH's derivative is 0 to double precision. Every higher order inherited the same COSH, so they failed alike.

## Fix

The derivative rule writes `f'·SECH(f)^2` (symbolic-derivative.ts), f' first. SECH falls to 0 where COSH overflows, so
the engine's text stays finite wherever a double reaches, for TANH of a plain argument (Excel documents
`#NUM!` from SECH for an argument of absolute value 2^27 or more, so its answer there is `#NUM!` as on main). A rule for
SECH's own derivative, `−TANH(f)·f'·SECH(f)` (TANH first), carries the
higher orders. Where neither underflows, sech² and 1/cosh² agree.

- **f' first** (review 1): an outside factor meets f' before the square, as the quotient form was read, so
  `1E-307*TANH(y*x)` keeps its value where the product of the first two would be subnormal.
- **A scaled square printed as two factors** (review 1): the engine flushes a subnormal SECH(f)^2 to 0 before the scale
  restores it, so a SECH square in a product is printed as two factors, last (see the review 2-3 section). `TANH(355+1E300*x)`
  at 0 keeps the old value, and at 400 answers where the old text was `#NUM!`. A bare `SECH(f)^2`, and the higher powers of
  SECH at higher orders, are printed as powers; those can underflow where the old text, with a later scale, was normal.
- **A parameter spelled SECH** (review 1), in any case, would capture the call: TANH keeps `1/COSH(f)^2` there.
- SECH is an Excel function, but the text grows quickly with the order, as it did with COSH, and a high order passes
  Excel's limit on a formula's length.

## Scope

- Only TANH's rule changes. `DERIV.TEXT(LAMBDA(x,SECH(x)))` stays `#VALUE!`: the parser does not accept SECH as a body,
  and widening the accepted functions is a separate change.
- TAN's `1/COS(x)^2` cannot overflow (|COS| ≤ 1 and SIN/COS refuse large arguments), so it is left.

## Tests

`tests/engine/test_derivTanhFinite.ts`: the text of the first derivative, its value past COSH's overflow and where
finite, and a generated property: TANH bodies at drawn x on both sides of the overflow and several orders answer a
finite number. All three fail on main. The sympy reference suite (`test_symbolicCalculus.ts`) still agrees at every point.

## Review rounds 2-3: evaluation order (the owner's choice, then one rule)

Excel reads the text left to right. The owner chose to fix the cases found and document the rest; after the fifth case
the cases were replaced by one rule: in a product or quotient, each SECH square is applied last, one SECH at a time,
after every other factor and divisor (`y*z*SECH(x)*SECH(x)`, `SECH(x)/(y*z)*SECH(x)`), as the old text divides by
COSH's square last. Multiplying by SECH, at most 1, cannot overflow, and the product before it is the old text's
numerator. SECH's rule puts TANH(f) before f', so a repeated slope meets TANH first. SECH(g) cancels COSH(g) in a product,
as the old text's COSH powers cancelled. What is left: a quotient whose other factors overflow before SECH reduces them
(a scale near the top of the doubles over a divisor near the bottom) can answer `#NUM!` where the old text answered.
Where the SECH text passes Excel's longest formula, or the derivative passes the node budget, the derivative is taken
again with the old COSH rule and that text is written where it fits (review 4), so the text answers wherever the old
one did. A SECH square alone over a divisor is written starting with one SECH: `SECH(x)/y*SECH(x)`.
An enclosing LET or LAMBDA that binds SECH captures the text where it is read, as one binding COSH captures the old text.
