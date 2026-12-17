# fix: DERIV.TEXT writes TANH's derivative through SECH (#220)

## Problem

`DERIV.TEXT(LAMBDA(x,TANH(x)))` wrote `1/COSH(x)^2`. Evaluated where COSH overflows, the text answered `#NUM!`, where
TANH's derivative is 0 to double precision. Every higher order inherited the same COSH, so they failed alike.

## Fix

The derivative rule writes `SECH(f)^2` (symbolic-derivative.ts). SECH falls to 0 where COSH overflows, so the text stays
finite wherever a double reaches. A rule for SECH's own derivative, `−SECH(f)·TANH(f)`, carries the higher orders. SECH
is an Excel function, so the text still evaluates in Excel. Where COSH is finite the value is unchanged: sech² and
1/cosh² agree.

## Scope

- Only TANH's rule changes. `DERIV.TEXT(LAMBDA(x,SECH(x)))` stays `#VALUE!`: the parser does not accept SECH as a body,
  and widening the accepted functions is a separate change.
- TAN's `1/COS(x)^2` cannot overflow (|COS| ≤ 1 and SIN/COS refuse large arguments), so it is left.

## Tests

`tests/engine/test_derivTanhFinite.ts`: the text of the first derivative, its value past COSH's overflow and where
finite, and a generated property: TANH bodies at drawn x on both sides of the overflow and several orders answer a
finite number. All three fail on main. The sympy reference suite (`test_symbolicCalculus.ts`) still agrees at every point.
