# Fix: QUADPROG cycles through two rows at one point and ends in #NUM! (#356)

## Problem

`=QUADPROG({1,0,0,0;0,1,0,0;0,0,1,0;0,0,0,1},{0,-5,0,0},{4,4,2,-4;-2,0,0,-2},{0;0},{1,-1,-4,1},0,{-2,2;-2,0;-2,2;-2,2})`
is `#NUM!`; its minimum is x = 0, objective 0.

## Cause

At x = 0 the search holds the equality, y ≤ 0 and both inequalities. Both inequalities' multipliers are exactly 0 and
are solved as tiny negatives, so the search releases one, takes a zero-length step, releases the other, and the
zero-length steps re-add them in turn: the working set repeats at an unchanged x until the move budget runs out.

#305's certificate (`isRoundingRelease` + `isExactKktVertex`) catches a release only when the very next step is
blocked by the row just released. Here the row that blocks is the one released a move earlier.

## Change

- `SearchState.released` is the list of rows released since x last moved, not the last one only; `stepTo` empties it
  whenever a step changes x.
- `isRoundingRelease(released, blocking, ray)` asks whether the blocking row is any of them.
- `stepAfterRelease` tries the certificate with the blocking row held again. The certificate itself is unchanged:
  exact feasibility, full rank and exact multiplier signs, only for QUADPROG's own exact program.

The class: a cycle through any number of rows released at one point is caught the first time a zero-length step
brings one of them back to a vertex that is an exact KKT point. Where the certificate fails, the search continues as
before, so every answer either stays the same or becomes x where an exact certificate holds.

## Scope

QUADPROG only, as #305: MINIMIZE's subproblems and the feasibility phase never set `isExactProgram`.

## Verification

- `test_roundingRelease.ts`: the list form both ways (an earlier release blocks; a row never released does not; an
  empty list).
- `test_quadraticProgramMultipliers.ts`: the issue's formula answers 0.
- Old (origin/main) against new over generated QUADPROG programs (`quadraticProgramGenerator.ts`, with
  `certifyRoundingRelease`): counts in the PR.

## Review follow-ups

- The list holds each row once: only membership is read.
- A search asks whether the program is exact at most once and, after a no, tries no further certificate, so a cycle in
  a program that fails that check costs no more than main's.
- Tests pin that a move, by a share or by snapping to a bound, empties the list, and that the question is asked once.
