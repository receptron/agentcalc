# fix: an OFFSET or INDIRECT a choosing call answers beside `:` is its reference (#277)

The rest of #277 after #308: a choosing call beside the range operator whose chosen argument is an OFFSET or INDIRECT
call (`=SUM(B2:CHOOSE(1,OFFSET(A11,0,0),B1))`, `=SUM(B2:IF(TRUE,INDIRECT("A11"),B1))`).

## Cause

`chosenCell` (choiceRanges.ts) takes the argument a choosing call answers and keeps it only when it is a plain
reference, an INDEX call resolved, or an error. An OFFSET or INDIRECT call was neither, so the rewrite declined and the
range was read from values: a blank cell became the time `12:00` beside B2, any other cell #VALUE!.

## Change

- referenceCalls.ts: `referenceCallAnswer(text, context)` reads a whole OFFSET or INDIRECT call to the reference it
  names, or its error code, through the same `resolvedCall` the resolver ahead of evaluation uses; null for any other
  text.
- choiceRanges.ts: `chosenCell` resolves the chosen argument through it after INDEX, so the range ends at the reference.
  An OFFSET may move from a call's reference (`calledReferenceOf`, as the resolver after it reads one). Where the call
  names no reference (an error, a sheet the workbook does not have) or draws, the rewrite declines and the call is
  evaluated in its turn, as on main: its errors and its draws' order stay main's.

## Verification

- Main against the fix over generated formulas (outer functions around `B2:<chooser>(<argument>)`, both sides of `:`,
  choosers IF, CHOOSE, IFS, SWITCH, IFERROR, LET and nested IF, arguments OFFSET and INDIRECT on blank, filled,
  off-grid and other-sheet cells, plain references and values): every changed answer has an OFFSET or INDIRECT chosen,
  and is the answer of the reference written in its place.
- Tests: the issue's forms and their siblings, errors and other-sheet references, draws taken once, and
  `referenceCallAnswer` both ways.

## Left as it is

- IFERROR, IFNA and LET around an OFFSET or INDIRECT keep #308's permitted forms (plain references only).
- An OFFSET or INDIRECT whose arguments draw (`OFFSET(A1,INT(RAND()*2)+9,0)`) keeps main's answer: reading it ahead
  would take its draw out of the formula's written order.
  The same holds for one handing a draw to a helper by name (`REDUCE(1,{9},RANDBETWEEN)`).
- A choosing call with an argument count its function refuses (`IF(TRUE,OFFSET(A2,0,0),B1,B2)`) is read as one with a
  written reference already is on main (`A1:IF(TRUE,A2,B1,B2)` sums A1:A2); refusing such calls is a change for every
  chosen argument, not only reference calls.
- Text whose other reference calls draw or compute an OFFSET's reference keeps main's answer: taking its only
  choosing call would let the resolver read those calls ahead, out of turn, as it reads a formula naming none.
- A choosing call that draws, in its condition or in a branch left unused, keeps main's answer: taking it would move
  the draws of the calls beside it.
  This is decided on the text being evaluated: a nested piece the engine evaluates on its own (`SUM(A1:IF(TRUE,
OFFSET(A2,0,0)))` in `…+RAND()`) is decided alone, as a written reference there already is.
- A choosing call in an argument read only when needed (XLOOKUP's if_not_found, FILTER's if_empty, ISOMITTED) has no
  reference call read ahead, nor does one beside another reference call or INDEX held so: the argument may never be
  read, and reading it could read the formula's own cell.
