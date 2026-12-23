# fix: DIST.FIT on a sample whose spread overflows (#483)

## Problem

`=DIST.FIT(A1:A7, "truncnorm")` on -1e308, 0, 0, 0, 0, 0, 1e308 answers `#NUM!`, although mpmath's reference has a
peak at a finite scale there. The searched families standardise the data by numpy's mean and std; the squared
deviations overflow and the std is infinite, as they do for any sample whose deviations pass about 1e154.

## Decision

The issue offered a numeric fit or a documented `#NUM!`. A first attempt standardised such samples on the data scaled
by a power of two; review found that this only moves the overflow downstream, into genpareto's support check, t's
normal-limit comparison, genextreme's end chart and truncnorm's cut and density, and that genpareto then returned a
wrong fit where it had answered `#NUM!`. Main answers `#NUM!` for every such sample in the four searched families, and
so does scipy, whose std overflows too. So the documented `#NUM!` is taken.

## Change

- `src/engine/functions/shaped-fits.ts`: `standardised` returns none for a spread that is not a finite double, so the
  `#NUM!` comes from an explicit check rather than from searches over collapsed data.
- `tests/engine/test_distFitOverflowingSpread.ts`: the issue's sample and generated overflowing samples answer `#NUM!`
  in each searched family, free and with loc held; the same sample scaled into range still fits.
- `docs/functions.md`, `docs/ChangeLog.md`.

## Verification

A throwaway comparison of main and this branch over generated overflowing samples, each of the four families free,
held at a value and held at 0, gave identical answers (all `#NUM!`).
