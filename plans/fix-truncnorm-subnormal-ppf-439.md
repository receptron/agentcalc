# fix: truncnorm's quantile at a subnormal q (#439)

## Problem

`DIST("truncnorm", q, {a, b}, "ppf")` with a subnormal q compared the CDF against q where the CDF near the root is
itself subnormal. In a far lower tail the CDF falls exponentially, so a step of the smallest double in the CDF spans
many doubles in y: the search stopped on a rounded plateau, and the answer depended on which end the search came from.

## Approach

- For a < 0 far enough out (a ≤ -1) and q below the smallest normal double, the search solves ln CDF(y) = ln q.
  There a subnormal CDF lies at least one from 0, where it is exponential and its log keeps y's digits.
- The log search's answer is held at or below the CDF equation's answer at q = 2^-1022, so the quantile cannot fall
  where the two equations meet.
- With a higher lower end the root of a subnormal q lies where the CDF is nearly linear in y, and its log cannot place
  it (many adjacent y share one log). Those keep the CDF equation unchanged; it can be a few steps off there (#514).
- ln CDF is formed by route, never by taking the log of a rounded CDF:
  - below 0, b ≤ 0: the mirror's upper SF, the exponential's exponent kept as a pair rather than formed;
  - across 0: the lower tail over the two halves' masses;
  - no narrow form: adjacent doubles beside a ≤ -1 are at least 2^-53 apart, wider than the flat width.
- The measure halfway between adjacent doubles has the same log routes and is held between the logs at the two.
- Where the CDF is at least 2^-960 its own log is used. Below that, with a > -1, there is no route, and the log
  functions answer NaN; the quantile never asks for it.

## Tests

- mpmath references in `tests/tools/generate_truncnorm_narrow_reference.py`:
  - quantiles at subnormal q: across 0, below 0, beside a vast lower end, symmetric about 0;
  - the CDF path at a tiny lower end and a negative subnormal one, subnormal roots rounded to their grid in mpmath;
  - normal q just above the subnormals;
  - ln CDF rows where the CDF is subnormal.
- Monotone quantiles as q rises through the subnormals and across the smallest normal, on far-tail and near-zero
  intervals.
- ln CDF and its middle against the plain logs across the 2^-960 switch, each branch of each counted; no NaN at huge
  negative probes.
- Mutations each turn the suite red: no log route, the log route for every lower end, a log route from 2^-960, the SF
  from a ratio, no plain square past 2^500, no hold at the smallest normal q's answer, a routed middle at an end.
