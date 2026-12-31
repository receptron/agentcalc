# fix: an argument read only when needed is handed only once the call reads it (part of #998)

## Problem

A call's arguments are handed to its handler as the references they answer (answeredReferences.ts
`callArgumentsAsReferences` → `handedArgument` → `referenceAnsweredBy`). That probe evaluates what it needs to find
the reference: a choice's decider, a nested choice's decider, a LET's values. It ran on every argument, the ones a
call reads only when it needs them included (ISOMITTED's argument, XLOOKUP's if_not_found, FILTER's if_empty). An
unused fallback whose decider reads the formula's own cell then made the whole answer `#REF!`
(`=XLOOKUP(1,A1:A3,A1:A3,IF(SUM(A1:A3),IF(A4,1,2),A1))` in A4), and one naming a missing sheet made it `#REF!` too.
The pick XLOOKUP makes for a reader (`pickedArguments`) handed the same places the same way.

## Change

- `answeredReferences.ts` `handedWhenNeeded`: at a place the call reads only when needed (`readsArgumentWhenNeeded`), an
  argument that answers alike again (`answersAlikeAgain`), in a call where reading every other argument calculates
  nothing (`inertSibling.ts` `readsInertly`: left out, a plain literal, or a reference to a modest range written only as
  values or blank), is given to the handler and to XLOOKUP's pick as written. The rule names what is permitted: beside
  a computed or drawing argument, or a reference to a formula that may loop back to the formula's own cell, the
  evaluator's own reads of the call (kept tables, drawn keys, sibling draws or a loop closed before a failing probe)
  could meet the written text or its timing, so such a call is handed as before. Handing it is
  deferred, not dropped: `calledWhenNeeded` and `pickedWhenNeeded` hand it exactly as before (same key, same kept
  handing shared by pick and call) once the call reads it.
- `xlookup.ts` (if_not_found, in the handler and in the pick) and `array-functions.ts` (FILTER's if_empty) take the
  deferred handing through two new `FunctionContext` members, only on the branch that reads the fallback.
- ISOMITTED reads its argument's text alone; a handed argument is a sole reference or the text itself, so its answer
  does not depend on the handing and nothing is deferred for it.
- An argument that may draw, and any argument beside a sibling that `readsInertly` does not accept, is handed
  ahead as before (#349 covers the drawing side); XLOOKUP's pick hands inside its failure catch as before.

## Left out (on #998)

- A choice holding a union in such an argument is still decided ahead by union spreading (unionArguments.ts
  `argumentAt`), by another path: `=SUM(XLOOKUP(1,A1:A3,B1:B3,CHOOSE(A4,B1:B3,(A1,B1))))` in A4 stays `#REF!`.
- `=FILTER(A1:A3,A1:A3>0,IF(A1,IF(A4,1,2),A1))` and other calls with a computed sibling are handed as before.
- A fallback that is read is handed as before, so a probe there still evaluates parts of it the evaluation never reads
  (`=XLOOKUP(99,A1:A3,B1:B3,IFNA(A1,Nope!A1))` stays `#REF!`).

## Verification

- `tests/engine/test_whenNeededArgumentUnhanded.ts`: the issue's rows; an unused fallback reading A4 in XLOOKUP,
  under SUM, and in FILTER; the same fallbacks read still circular; a read fallback handed as before; a side-effecting
  call in an unused fallback made never, and in a read one as often as alone; generated unused fallbacks answering as
  the same call with an inert `0` (printed seed).
- `tests/engine/test_xlookupHandedArguments.ts`: an unused fallback on a hit is now handed by neither pick nor call.
- Differential against origin/main over generated formulas (XLOOKUP, FILTER, ISOMITTED, under LET and LAMBDA, many
  readers, drawing cells on the sheet): every difference is an unused fallback now answering as the inert call, or a
  nested XLOOKUP's unused fallback inside a read one; a read fallback otherwise answers as on main, draws included.
