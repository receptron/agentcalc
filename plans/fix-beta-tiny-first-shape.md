# fix: BETA.DIST above 1 for a first shape near the smallest doubles (#154)

## Problem

`=BETA.DIST(1E-300,1E-300,2,TRUE)` answers a little above 1. Below the turning point the shared incomplete beta
`regularizedBetaFromLogs` answers by the continued fraction, whose front is `exp(a·ln x + b·ln(1 − x) − ln B(a, b)) / a`.
For a tiny a, ln B(a, b) is about −ln a; its rounding, carried through exp and divided back out by a, costs about
−ln a ulps, and where the answer rounds to 1 that pushes it past 1.

The issue suspected the tiny-shape expansion. That expansion covers a tiny _second_ shape only and never answered
here: the continued fraction did.

## Scope

- The rule lives in `regularizedBetaFromLogs`, so the fix goes there and reaches every caller whose first shape is
  tiny, BETA.DIST among them.
- Above the turning point, and for a first shape past the expansion's reach, nothing changes.

## Fix

By symmetry, I_x(a, b) = 1 − I_(1−x)(b, a), whose _second_ shape is the tiny one, so the existing expansion
`tinyShapeTail` answers it. Below the turning point the route now asks it first, at the wide reach it already uses where
the usual evaluation loses digits. 1 − (a small number) does not cancel.

## Verification

- Reference values from mpmath at 50 digits, through `tests/tools/generate_tiny_first_shape_beta_reference.py`; the
  test in `tests/engine/test_tinyShapeBeta.ts` holds every case within a few ulps and never above 1, and fails on the
  old code.
- Old and new side by side against mpmath over generated shapes and x, across all shapes and in the band the wide
  reach adds: no answer outside [0, 1] remains, every answer that moved beyond rounding moved toward mpmath, and a few
  in the added band move by a rounding step.
- The issue's formula answers 1.
