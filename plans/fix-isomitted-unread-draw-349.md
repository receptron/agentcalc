# fix: a reference call inside ISOMITTED draws nothing (part of #349)

## Problem

`resolveReferenceCalls` resolves every OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY and range-ending INDEX ahead in a
formula naming no choosing call. ISOMITTED reads only its argument's text, so a draw resolved inside it is taken for
nothing and shifts every later draw.

## Fix

- `pieceByPieceCalls.ts` `isOmittedArgumentPositions`: one pass over the brackets, holding every position inside the
  argument of an ISOMITTED call written as one (its name starting a name, its bracket right after it). The scanner
  behind `heldBackPositions` is left as it is.
- `referenceCalls.ts` `heldForItsPiece`: a formula naming no choosing call now holds those positions, for both the
  range-ending INDEX pass and the OFFSET/INDIRECT pass. A formula naming one already held them.
- `choiceRanges.ts` `resolvedAt`: a choosing call ending a range inside ISOMITTED is not chosen ahead.
- `answeredReferences.ts`: ISOMITTED's arguments are not read as references ahead (`READS_ARGUMENTS_WHEN_NEEDED`),
  so a missing sheet or a handed draw inside it is not reached.

ISOMITTED's argument is then text alone everywhere: a range ending in an INDEX or an OFFSET that reads the formula's
own cell answers FALSE, as `ISOMITTED(A13)` in A13 already did, where main's ahead reading made it a circular `#REF!`.

## Scope

Part of #349 only. XLOOKUP's if_not_found and FILTER's if_empty need the consumer to resolve a used fallback once in its
own turn, kept across the evaluator's retries; the design consult on the issue records why holding them back alone
breaks used references.

## Verification

- Old and new compared over a list of ISOMITTED shapes (nested, ranges, sheets, LAMBDA, MAP, wrappers, beside calls,
  handed draws, choosing range ends, missing sheets, names ending in ISOMITTED): every answer identical but the two
  self-reading ones above; draws inside ISOMITTED gone, draws beside it and in non-calls kept.
- `tests/engine/test_isOmittedUnreadDraw.ts` (red on main), unit and generated checks of `isOmittedArgumentPositions`
  in `tests/engine/test_pieceByPieceCalls.ts`.
