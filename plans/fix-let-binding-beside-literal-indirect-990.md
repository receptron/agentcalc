# fix: a LET binding a drawn choice beside a literal INDIRECT binds the reference it picks (#990)

## Problem

A1:A4 = 1, 2, 3, 4, RAND scripted at 0.2: `=LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1"))` answers
`#VALUE!`, where the written form and the same LET with `INDEX(A1:A2,1)` in place of the INDIRECT answer 10.

## Cause

`calculator.ts` `cellForms` decides once per cell whether it may hold drawn decisions (`cellMayHoldDecisions`). Any
INDIRECT vetoes it (`sheetMentions.ts`: INDIRECT's text may name a missing sheet, which fails ahead of a draw). With the
veto, `let-lambda.ts` `bindingAfter` / `withDecisionHeld` neither bind a catcher's first argument in its own turn nor
hold a choice's decider, so the name binds the choice's value (2) rather than the reference it picks (A2), and `2:A4`
is `#VALUE!`. The same veto covers IF, IFS, CHOOSE, SWITCH and IFNA bindings.

## Rule (what is permitted)

`literalIndirectPermit.ts` `letHoldsBesideLiteralIndirects`, decided once on the cell's formula as written, where the
cell may not hold decisions otherwise:

- the formula writes no defined name or table (its text with names written in is the text as written);
- it is one LET call, brackets around it aside, its name touching its bracket (read with Excel's literals), so nothing
  outside the LET draws ahead of its bindings;
- it draws in at most one bound value; its other values and its calculation draw nothing: they answer alike each time
  they are read (`evaluatesAlike`) and hand no draw to a helper by name (`handedDrawStarts`, `REDUCE(…,RANDBETWEEN)`). The formula itself still holds INDIRECT, so the evaluator's pass over it keeps the veto and would
  no longer hold a decision in the calculation or a second value ahead of the LET as the written form does;
- the drawing value is a plain drawn choice (`plainDrawnChoice.ts`): one IF, IFS, CHOOSE, SWITCH, IFERROR or IFNA
  spelled in ASCII, whose first argument is a plain expression (cells on Excel's grid such as `A2`, `$A$2`, `LOG10`,
  numbers, text, errors, TRUE / FALSE, arithmetic and comparison operators, brackets, and calls of RAND, RANDBETWEEN
  and NA only) or, for IFERROR and IFNA, such a choice; every other argument is a plain expression that draws
  nothing. A draw anywhere else in it (a branch, a later IFS condition, a nested choice in the decider) runs later
  under the veto the formula keeps, so in another order than the written form; any other word (a LET name, a
  function named as a value, LAMBDA, INDIRECT, a sheet, a range, a whole row or column) is refused;
- every word folding to INDIRECT in it is `INDIRECT("ref")` spelled in ASCII, its name touching its bracket, with one
  text literal naming one cell in A1 style on Excel's grid, with no sheet. A range is refused: `INDIRECT("A1:A1")`
  reads otherwise than `A1:A1` in COUNTIF;
- each such call is the right operand of a binary `+`, `-`, `*` or `/` written against it, the left operand ending in
  a word, number, text, error or `)` written against the operator, and an operator, comma or `)` against the call's
  end: there the call and the reference it names read alike. This is a deliberately small shape: spaces around the
  operator, a left operand ending in `}` or `%`, and every other placement (beside `:`, a space or `@`, inside a call
  such as SUM or ISREF, bound alone) read as on main;
- it writes no LAMBDA and no RAND, RANDBETWEEN or RANDARRAY other than called directly: a drawing function handed on
  by name, through a LET name or a LAMBDA parameter (`LET(f,RANDBETWEEN,…REDUCE(…,f))`, `LET(NA,RAND,…NA()…)`),
  draws where no text calls it, so "draws nothing" cannot be read from the text;
- its brackets nest no deeper than the evaluator reads (`MAX_BRACKET_DEPTH`), checked after the linear INDIRECT
  rewrite and before the LET is walked, so a cell the permit refuses costs no walk of nested catchers;
- with each such call written as its reference, the cell may hold decisions (`cellMayHoldDecisions`).

Where it holds, the LET binding of a catcher (`bindingAfter`) and of a choice of references (`withDecisionHeld`) read as
in a cell that may hold decisions (`heldDecisionVeto.ts` `mayHoldLetDecisions`). A choice of unions or functions
(`drawnChoiceBinding`) keeps the veto: it binds a chosen function unread, where the written form draws. Every other reading in the cell,
and every other cell, reads as before.

Review round 1 found the first version (any whole LET) taking draws in another order where the calculation drew,
losing a reference where the drawing value wrote INDIRECT, admitting `ıNDIRECT`, and refusing a valid formula whose
literal ends in a backslash; the rule was narrowed to one drawing value rather than patched. Round 2 found a nested
LET or a chosen function in the drawing value, and INDIRECT calls in places where the call reads otherwise than the
reference (`:`, a space, `@`, ISREF); the rule was narrowed to plain drawing values and calls read by arithmetic.
Round 3 found a LET name standing for a function in the drawing value and a cell named like a function (`LOG10`);
the drawing value was narrowed to cells, logicals and built-in calls. Round 4 found draws deferred inside the
drawing value, a one-cell range named in text and lookalike spellings of built-ins; the drawing value was narrowed to
the fixed grammar above and the literal to one cell. Round 5 found a draw handed to a helper by name passing as
drawing nothing, and the walk of nested catchers running before the depth veto; both were closed. Round 6
found drawing functions passed by name through aliases; the formula now writes no LAMBDA and calls every draw.

## Left open (part of #990)

- A LET that is not the whole formula (`=LET(d,…,SUM(d:A4))+INDIRECT("A1")`): main draws such a LET ahead of a
  drawn choice written before it, so a bound reference there would answer in another order than the written form.
- A LET drawing in its calculation or in more than one bound value, and a drawing value outside the plain drawn
  choice grammar.
- A literal INDIRECT of a range, or anywhere but the arithmetic shape above (`SUM(INDIRECT("A1"))`,
  `INDIRECT("A1"):A4`, `ISREF(INDIRECT("A1"))`, `SUM(d:A4) + INDIRECT("A1")`, `1%+INDIRECT("A1")`).
- Any other INDIRECT (computed text, a cell, a sheet, `A1` style flag, a spaced name, a non-ASCII spelling) and a
  defined name.

## Verification

- The written-in-place form is the oracle, except for a formula reading its own text (`FORMULATEXT`), whose text the
  rewrite changes.
- Old vs new over generated formulas (drawn catchers and choices bound by LET, bodies using the name as a range end,
  as a reference and as a value, literal and refused INDIRECT forms, LETs within and beside other calls, draws before,
  after and around the binding; run `p990/gen.py` then `run.mts` in the scratchpad): every changed answer and draw count
  equals the formula with each literal INDIRECT written as its reference, and no formula outside the permit changed.
- `tests/engine/test_letBindingBesideIndirect.ts`: the issue's rows, the forms against their written-in-place form,
  formulas outside the permit pinned to main's answer, and a seeded generated check.
- `tests/engine/test_literalIndirectPermit.ts`: the permit in both directions. Dropping the LET-only scope, either LET
  gate, the whole-LET, one-drawing-value or calculation condition, any condition of the plain drawn choice grammar,
  the arithmetic placement, handed-draw, called-draw, LAMBDA, depth (including its order before the walk), ASCII, name, one-cell literal or veto re-check condition, or the cell
  scope's restore,
  each turns a test red on its own.
