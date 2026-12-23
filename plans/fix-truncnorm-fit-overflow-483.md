# fix: DIST.FIT on a sample whose spread overflows (#483)

## Problem

`=DIST.FIT(A1:A7, "truncnorm")` on -1e308, 0, 0, 0, 0, 0, 1e308 answered `#NUM!`, although mpmath's reference has a
peak at a finite scale there. The shaped searches standardise the data by numpy's mean and std; the squared deviations
overflow, the std is infinite, and every standardised value collapses.

## Change

- `src/engine/functions/sampleStandardised.ts` (new, pure): numpy's standardisation as before wherever the plain std is
  a double; where it is not and every value is finite, the same on the data scaled by the power of two of their
  largest magnitude, the centre and spread scaled back. Null for no spread, as before.
- `src/engine/functions/shaped-fits.ts`: uses it in place of its inline `standardised`.
- Tests: the pure function both ways (numpy's arithmetic bit for bit where the std is a double; a power-of-two shift
  equivariance where it overflows; null cases), the issue's sample through `DIST.FIT`, and the reference fit test no
  longer skips samples whose range is no double.

## Decision

The issue offered a numeric fit or a documented `#NUM!`. A numeric fit is taken: the peak exists, its loc, scale and
cut are doubles, and the engine's own finite-peak check already agrees.
