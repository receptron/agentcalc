# fix: nothing inside ISOMITTED is calculated ahead (part of #349)

## Problem

ISOMITTED reads only its argument's text, yet the evaluator's passes that read a formula ahead (reference calls,
choosing calls at a range end, unions spread through a choice, arguments read as references, array operands) reached
inside it. A draw there was taken for nothing and shifted every later draw.

## Fix

Holding ISOMITTED's argument back in each of those passes was tried first; review found one more pass reaching it each
round, and a held choice changed how the passes read the rest of the formula. So the rule is stated as what ISOMITTED
can answer instead (`src/engine/isOmittedAnswered.ts`, called first in `evaluateNamed`):

- ISOMITTED is TRUE only where its argument's text is an omitted LAMBDA parameter, which a binding writes only in
  place of a bare name. An argument that is one written expression and not a name (nor the omitted parameter itself)
  is FALSE whatever is bound, so the call is written as FALSE before any pass reads the formula.
- A name, the omitted parameter, an empty argument, another argument count, and a name not written as a call
  (`税ISOMITTED(`, `$ISOMITTED(`, `ISOMITTED (`) are left to the evaluator as before.

Answers that change: an argument that reads the formula's own cell is FALSE (main's ahead reading made it a circular
`#REF!`, though `ISOMITTED(A13)` in A13 was already FALSE); a choice naming an omitted parameter beside a union is FALSE
(main's union spread rewrote it to the parameter, TRUE); `AND("a"&ISOMITTED(1),TRUE)` is `#VALUE!` as with FALSE written
there (main answered TRUE).

## Scope

Part of #349 only. XLOOKUP's if_not_found and FILTER's if_empty need the consumer to resolve a used fallback once in its
own turn, kept across the evaluator's retries; the design consult on the issue records why holding them back alone
breaks used references.

## Verification

- Old and new over generated formulas (ISOMITTED in any case and spelling, given names, the omitted parameter,
  references, unions, choices, reference calls, arrays, errors, empty and extra arguments, inside wrappers, LAMBDA, MAP
  and LET) and a written list: no draw differs where nothing is inside ISOMITTED, and answers differ only in the three
  cases above.
- `tests/engine/test_isOmittedUnreadDraw.ts` (red on main) and `tests/engine/test_isOmittedAnswered.ts` (both
  directions, and a generated check that only whole calls are written as FALSE).
