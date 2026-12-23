# fix: truncnorm's quantile at a subnormal q (#439)

## Problem

`DIST("truncnorm", q, {a, b}, "ppf")` with a subnormal q compared the CDF against q where the CDF near the root is
itself subnormal. It moves in steps of the smallest double there, so the search stopped on a rounded plateau, and the
answer depended on which end the search came from.

## Approach

- Below the smallest normal double, q is solved in logs: ln CDF(y) = ln q.
- ln CDF is formed by route, never by taking the log of a rounded CDF:
  - a narrow interval or part: its width's log, the width scaled up exactly first so a subnormal step keeps its half;
  - a ≥ 0: the share from a, as the CDF's own route;
  - below 0: the mirror's upper SF, the exponential's exponent kept as a pair rather than formed;
  - across 0, y ≤ 0: the lower tail over the two halves' masses.
- The measure halfway between adjacent doubles has the same log routes and is held between the logs at the two.
- Where the CDF is a normal double the log routes are not taken; a normal q keeps the CDF equation, which carries
  more digits than its log.

## Tests

- mpmath references in `tests/tools/generate_truncnorm_narrow_reference.py`: quantiles at subnormal q across 0,
  below 0, beside a vast lower end, symmetric about 0, beside a tiny positive end, with a negative subnormal lower end,
  and normal q just above the subnormals; ln CDF rows where the CDF is subnormal.
- Mutations each turn the suite red: no log route, a log route from 2^-960, logs of unscaled subnormal widths, the
  SF from a ratio.
