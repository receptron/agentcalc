# fix: TAYLOR of LN whose recurrence loses digits below the normal doubles (#632)

## Finding

`=TAYLOR(LAMBDA(x,LN(1E-100+1E-250*x)),0,2)` answered 0 at x² where the coefficient is −5E−301. LN's recurrence
l_k = (a_k − (1/k) Σ j·l_j·a_{k−j}) / a₀ formed l₁·a₁ = 1E−400, which underflowed to 0, and the division by a₀ cannot
restore it. #618 guards `+`, `−`, `·`, `/` and whole powers at the node level; a function's own recurrence was left out.

## Fix

- `lnSeries` finds the first step that lost digits below the normal doubles: a product j·l_j·a_{k−j}, the quotient of
  the step's sum by k, or the quotient by a₀. From there, `lossKeptRecurrence` (rangeKeptRecurrence.ts) works the
  bounded series and, per coefficient: keeps a plain value where every value its bound allows is within 2^−40 of it,
  plus one grid step below the normal doubles (`boundHoldsPlain`; a smaller one must also pass #618's
  `boundKeepsPlain`, moved verbatim from taylor-rational-bounds.ts so both share it), else takes the bounded value where it is within 2^−40 of itself and a normal double or 0, else
  NaN (`#NUM!`). No step lost anything: the plain recurrence, bit for bit.
- The loss search stops at the first coefficient that left the doubles, since a later step reads it. Where a series
  that will show `#NUM!` has an earlier coefficient the bound does not agree with, it stays plain, as
  `rangeKeptRecurrence` does.
- As the whole LAMBDA at 0 of an exact polynomial, LN joins `RECOVERED_AS_ANSWER`: only where the series still has a
  NaN, `scaledLnSeries` takes it whole from the bounded series if that vouches for every coefficient, a subnormal one
  within 2^−40 of itself plus one step of the grid (`LN(1E-100+1E-256*x)` to order 2 is …, −5E−313).

## Not covered

A coefficient below the doubles that the plain recurrence keeps as 0 enters a later step as 0, which a large factor
does not lift (`1E300*LN(1E-100+1E-250*x)` to order 3 is 0 at x³, about 3.3E−151). That is any function's, not LN's
recurrence (`1E300*EXP(-800+x)` and `1E300*SIN(1E-200*x)` alike), filed as #737.

## Checked

- `generate_taylor_ln_underflow_reference.py` (mpmath): the issue's formulas and drawn shrinking series with decimal
  literals; every case within 2^−40 (one subnormal step below the normal doubles). Main fails a share of them.
- `test_taylorLnUnderflow.ts`'s generated check compares `lnSeries` with the exact rational coefficients; two pinned
  series lose digits only in a quotient.
- A throwaway differential of main's `lnSeries` against the new one over generated series: every difference was a
  series where main's answer was off against mpmath, and the new one within tolerance.
