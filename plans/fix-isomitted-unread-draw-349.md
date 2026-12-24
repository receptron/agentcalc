# fix: nothing inside ISOMITTED is calculated ahead (part of #349)

## Problem

ISOMITTED reads only its argument's text, yet the evaluator's passes that read a formula ahead (reference calls,
choosing calls at a range end, unions spread through a choice, arguments read as references, array operands) reached
inside it. A draw there was taken for nothing and shifted every later draw.

## Fix

Holding the argument back in each pass was tried first; review found one more pass reaching it each round, and a held
choice changed how the passes read the rest of the formula. Writing the whole call as FALSE was tried next; review
found that changed how its parent reads it (a literal FALSE is not a calculated one to COUNT, AVERAGE, OR) and that
bindings and the evaluator's own rewrites can still make an argument the omitted parameter. So the rule is stated as
what is permitted (`src/engine/isOmittedAnswered.ts`, first step of `evaluateNamed`):

- An ISOMITTED written as a call (its name starting a name, ASCII case, not after `$`, its bracket right after it) and
  given one argument whose every name is a reference or a call of a built-in that binds no name (not LET or LAMBDA),
  and that does not hold the omitted parameter, has that argument replaced by `0`. A built-in handed by its name alone
  is permitted only where the formula has no LET or LAMBDA call.
- A formula where a name spelled ISOMITTED is not called (a LET name, a LAMBDA parameter) is left as it is.
- The call stays, so it answers FALSE, as before, to whatever reads it.

Every other call (a bare name, a local function, an empty or extra argument, a non-call) is left to the evaluator as on
main.

One answer changes: an argument that reads the formula's own cell is FALSE (main's ahead reading made it a circular
`#REF!`, though `ISOMITTED(A13)` in A13 was already FALSE).

## Scope

Part of #349 only. XLOOKUP's if_not_found and FILTER's if_empty need the consumer to resolve a used fallback once in its
own turn, kept across the evaluator's retries; the design consult on the issue records why holding them back alone
breaks used references.

## Verification

- Old and new over generated formulas (ISOMITTED spellings, names, the omitted parameter, references, unions, choices,
  reference calls, arrays, errors, empty and extra arguments, local functions, bindings of the name ISOMITTED, inside
  wrappers that coerce, count or join, LAMBDA, MAP and LET) and written lists: no draw differs where nothing is inside
  ISOMITTED, and answers differ only in the self-read case above.
- `tests/engine/test_isOmittedUnreadDraw.ts` (red on main) and `tests/engine/test_isOmittedAnswered.ts` (both
  directions, and generated formulas checked against the exact text expected).
