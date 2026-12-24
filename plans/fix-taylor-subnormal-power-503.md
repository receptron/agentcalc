# fix: TAYLOR's constant power of a start whose power is subnormal (#503)

## Goal

`=TAYLOR(LAMBDA(x,(1E308+5E307*x^2)^(-1)*1E308),0,2)` answered 0 for x², where it is −0.5. The power's plain
recurrence divides by k·a_0, which overflows for a start near the largest double, and the exact route that answers such
a series was left to a start whose power a_0^r is normal. Here a_0^r = 1E-308 is subnormal, so the plain series, with
its lost coefficient, came back, and the later product scaled the lost value up to an ordinary size.

## Change

`powerFromNonzero` (taylor-series-math.ts) takes the exact route for any nonzero, finite a_0^r. The exact route works
in whole numbers times powers of two and rounds each coefficient once with `nearest`, which rounds into the subnormal
range correctly, so nothing in it needed the start's power to be normal. A series whose plain recurrence loses nothing
keeps its plain answer, as before.

The exact route carries a_0^r as a double-double for an exponent that is neither whole nor a whole number of halves,
which can round an exact tie the wrong way; that route now also forms a_0^r exactly where a_0 has an exact 2^m-th root
and 2^m·r is a whole power within the limit (`exactRootPower`), so such ties round to even.

## Tests

`tests/engine/test_taylorPowerOverflow.ts`: subnormal starts with whole and fractional powers, a negative start, a
control that keeps the plain series, and the issue's formula. References from
`tests/tools/generate_taylor_power_reference.py`, which now rounds a subnormal reference in whole steps of 2^-1074
(`float()` of an mpf rounds to 53 bits first).
