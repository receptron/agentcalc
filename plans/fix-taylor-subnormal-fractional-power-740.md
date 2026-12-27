# Fix: TAYLOR of a fractional power whose start power is subnormal (#740)

## Problem

`powerFromNonzero` (taylor-series-math.ts) left the plain series for a start whose power a₀^r is subnormal and not
formed exactly (`startPowerIsExact`), because the exact route then carries a₀^r as a pair, which can round a coefficient
near a tie the wrong way (#503). Two things went wrong there:

- a step whose product underflowed answered 0, and every later coefficient scaled that 0
  (`(4.13722994627155E-142-…)^2.25` answered 0 at x and x²);
- a subnormal p₀ keeps few digits, and every plain coefficient is a multiple of it, so even steps that lost nothing
  carried p₀'s rounding far past the series limit (`(0.75+x)^2500`).

## Approach

- `plainPower` reports its first lost step (`firstLost`) instead of whether one was lost: the first weight that loses
  precision before any step leaves the range, else that step, so a longer truncation keeps a shorter one's answer.
  Every other caller reads it as before (`firstLost < length` is the old `lost`).
- For such a start, `keptBeforeLoss` answers `keptOrExact` before the first lost step and the exact series from it on.
  A plain coefficient within the limit of the exact one still stands, so a near tie the plain series had right before
  the loss stays right; one that p₀'s rounding moved past the limit, or that a lost step made, takes the exact one.
  From the loss on, the pair-backed exact series answers within the limit, and can miss a near tie there (#503).

## Tests

`tests/engine/test_taylorPowerOverflow.ts`, values from `tests/tools/generate_taylor_power_underflow_reference.py`
(mpmath): the issue's formula; `(0.75+x)^2500`, which main answered off; a deep subnormal p₀ whose x² before the lost
x³ was off; the near tie the plain linear coefficient keeps, equal to the plain expression; a weight loss before a later range
loss, answered alike by two truncations; `(1E308+5E307*x^2)^-1.0000001`, whose x² main answered -0.
