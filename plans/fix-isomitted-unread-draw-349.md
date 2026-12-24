# fix: a reference call inside ISOMITTED draws nothing (part of #349)

## Problem

`resolveReferenceCalls` resolves every OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY and range-ending INDEX ahead in a
formula naming no choosing call. ISOMITTED reads only its argument's text, so a draw resolved inside it is taken for
nothing and shifts every later draw.

## Fix

- `pieceByPieceCalls.ts`: the one-pass bracket scan behind `heldBackPositions` takes which arguments a call holds as a
  parameter; `isOmittedArgumentPositions` is the same scan holding ISOMITTED's argument alone.
- `referenceCalls.ts` `heldForItsPiece`: a formula naming no choosing call now holds the positions inside ISOMITTED,
  for both the range-ending INDEX pass and the OFFSET/INDIRECT pass. A formula naming one already held them.

## Scope

Part of #349 only. XLOOKUP's if_not_found and FILTER's if_empty need the consumer to resolve a used fallback once in its
own turn, kept across the evaluator's retries; the design consult on the issue records why holding them back alone
breaks used references.

## Verification

- Old and new compared over a list of ISOMITTED shapes (nested, ranges, sheets, LAMBDA, MAP, wrappers, beside calls):
  every answer identical, draws inside ISOMITTED gone, draws beside it kept.
- `tests/engine/test_isOmittedUnreadDraw.ts` (red on main), unit and generated checks of `isOmittedArgumentPositions`
  in `tests/engine/test_pieceByPieceCalls.ts`; the existing generated `heldBackPositions` check covers the refactored scan.
