# fix: a range whose ends are catchers, one drawing, passes each fallback cell (#689)

## Problem

With A1 = 1 and A2:A3 blank, `=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2))` and
`=SUM(IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A2))` answered `#VALUE!`, where the same range drawing nothing
(`=SUM(IFERROR(1/0,A1):IFERROR(1/0,A2))`) answers 1, as does the mirror `=SUM(IFERROR(1/0,A1):IFERROR(RAND()/0,A2))`.

`resolveChoiceRanges` (choiceRanges.ts) replaces each choosing call ending a range by its cell, last first. A catcher
whose first argument answers anew (#715), or answers a value alike (#712), is read ahead only where the rest of the
formula answers alike (`readsCallAhead`), so its draw keeps its written turn. With two catchers as the ends of one
range and one of them drawing, each saw the other in the rest of the formula and refused, and the range was read as
values. The same held for a drawn choice (`IF(RAND()<2,A1,A2)`) left of a drawing catcher, and for chains with plain
cells between catchers (`IFERROR(…,A1):A3:IFERROR(…,A4)`).

## Change

Stated as what is permitted (catcherRangePartner.ts `isCatcherChainFormula`, pure); any other formula is read as before.

- The cell's whole formula is one plain reader (SUM, COUNT, COUNTA, ROWS, COLUMNS, AVERAGE, MIN, MAX) of one argument,
  and that argument is one chain of ranges: every end a plain cell of this sheet or an IFERROR or IFNA call, its
  bracket touching its name, at least two of them.
- Each catcher has two arguments: the second a plain cell, the first answering a value by its grammar (valueGrammar.ts)
  and written only of cells, numbers, operators and calls to RAND, RANDBETWEEN (of two numbers), NOW, TODAY and NA (the others of no argument),
  read as tokens, with no space inside it (two operands side by side are no value). So no first argument may answer a reference, read a reference call, lift over a table or hand a
  function on.
- Before a first argument's last draw or clock read (NOW and TODAY answer anew as a draw does) stand only earlier RAND() calls, signs, brackets and one finite number with its
  operator. Anything that may fail there (NA, a cell, a division) ends the expression before the draw is taken, so the
  next catcher would take that draw or clock read and the order would no longer be the written one.
- The box spanning the cells the chain writes is small, does not hold the formula's own cell, holds no formula, and
  no table above and to the left of its far corner could ever spill into it (resolveChoiceRanges `holdsOnlyValues`,
  through `writtenValuesOnly.ts`, which reads the sheet as written and calculates nothing): a formula or spill there
  could read the formula's own cell, and a catcher reaching it would then read in a loop. Checking calculates nothing,
  so a formula refused here draws as on main.

In such a formula, `readsCallAhead` checks a catcher with the catchers after it in the chain held as well, and once a
catcher is replaced by its cell, `withRightCatcherRead` reads the next one ahead on that text, as a piece of the cell's
formula, one catcher after another in a loop. So each end is decided in written order, left first, and each draw is taken once. A catcher replaced by an
error code leads to no follow-up read; the ends after it are read as the evaluator reads them.

Codex round 1 found the first form of this rule (any catcher ending a range at another, any choosing call followed by
one) reaching formulas whose other arguments, unread arguments, repeated readers or nested choices made it answer or
draw unlike both main and the formula drawing nothing; the rule was narrowed to the shape above. Round 2 added the
unfailing lead before a draw, token-based reading of numbers such as `1E5`, and iterative walks of the chain.
Round 3 refused spaces inside a first argument and an empty end, and made the follow-up reads a loop. Round 4
widened the own-cell check to any formula or spill in the box; round 5 made that check calculate nothing. Round 9 placed
clock reads with the draws.

## Left out (filed separately)

The rest of #689's list answers as the same catcher drawing nothing already; what differs there is not about a draw.

- A catcher lifted over a table (`RANDARRAY(1)/0`, `SEQUENCE(1)*RAND()/0`, a fold through a LAMBDA): as a range end it
  answers `#VALUE!`, as `IFERROR(SEQUENCE(1)/0,A1):A3` does. It draws a drawing table call twice even alone
  (`=IFERROR(RANDARRAY(1)/0,A1)`): #956.
- A fallback of several cells (`IFERROR(1/0,A1:A2):A3`) answers `#VALUE!` drawing or not: #957.
- A LET name bound to a drawing catcher (#915) is read by LET's binding (let-lambda.ts), not by this range reading.

## Verification

- `tests/engine/test_catcherRangeChain.ts`: the pure rule in both directions; the issue's forms and neighbours against
  the formula drawing nothing, with draw counts; draws in written order over two and three catchers; one clock read; a
  generated set of drawing left ends against alike and drawing right ends, each against its drawing-nothing form and
  taking each written draw once; and Codex round 1's formulas, and others outside the shape, at main's answers and draws.
- Old-against-new run over generated formulas of the permitted shape (several readers, two and three ends, catchers
  and cells) and over a wider generated set: every changed answer equals the formula with each draw written as its
  value in written order, and no changed formula draws more often than draws are written in it.
