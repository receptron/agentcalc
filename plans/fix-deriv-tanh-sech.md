# fix: DERIV.TEXT writes TANH's derivative through SECH (#220)

## Problem

`DERIV.TEXT(LAMBDA(x,TANH(x)))` wrote `1/COSH(x)^2`. Evaluated where COSH's square overflows (at half the argument where COSH
itself overflows), the text answered `#NUM!`, where TANH's derivative is 0 to double precision. Every higher order inherited the same COSH, so they failed alike.

## Fix

The derivative rule writes `f'·SECH(f)^2` (symbolic-derivative.ts), f' first. SECH falls to 0 where COSH overflows, so
the engine's text stays finite wherever a double reaches, for TANH of a plain argument (Excel documents
`#NUM!` from SECH for an argument of 2^27 or more, so its answer there is `#NUM!` as on main). A rule for SECH's own derivative, `−f'·SECH(f)·TANH(f)`, carries the
higher orders. Where neither underflows, sech² and 1/cosh² agree.

- **f' first** (review 1): an outside factor meets f' before the square, as the quotient form was read, so
  `1E-307*TANH(y*x)` keeps its value where the product of the first two would be subnormal.
- **A scaled square printed as two factors** (review 1): the engine flushes a subnormal SECH(f)^2 to 0 before the scale
  restores it, so `a*SECH(f)^2` is printed `a*SECH(f)*SECH(f)` (symbolic-print.ts), which Excel reads left to right.
  `TANH(355+1E300*x)` at 0 keeps the old value, and at 400 answers where the old text was `#NUM!`. A bare `SECH(f)^2` and
  the higher powers of SECH at higher orders are printed as powers; the old text was `#NUM!` wherever those underflow.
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

## Review round 2: evaluation order (the owner's choice)

Excel reads the text left to right, so no fixed order of factors is safe for every input. At the owner's choice
the cases found are fixed and the rest documented: a SECH square on the left of a product or quotient is written after
the other factor (`y*SECH(x)*SECH(x)`, `SECH(x)/y*SECH(x)`), and SECH's rule puts TANH(f) before f', so a repeated slope
meets TANH first. A product with other scales near the edge of the doubles can still underflow or overflow where the
old text answered. Text over the longest cell text with SECH written twice is written with the compact power instead.
An enclosing LET or LAMBDA that binds SECH captures the text where it is read, as one binding COSH captures the old text.
