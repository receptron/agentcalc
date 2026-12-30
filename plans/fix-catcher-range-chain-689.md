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

Stated as what is permitted (catcherRangePartner.ts, pure); anything else is read as before.

- A catcher (IFERROR or IFNA, its bracket touching its name) is checked with the catchers that end the chain of ranges
  after it also held, only plain cells of this sheet between them, up to the first catcher lifted over an operand
  that may answer a table (`liftedOnce`): that one is never read ahead (passedReference.ts), so it is evaluated in its
  turn and keeps holding back the ends before it, as on main.
- Once any choosing call ending a range is replaced by a cell, the next catcher in its chain is read ahead on that
  text, as a piece of the cell's formula (no `around`, so no settled value end and no LET written in place). So each
  end is decided in written order, left first, and each draw is taken once.
- A call replaced by an error code (its first argument not caught) leads to no follow-up read.

## Left out (filed separately)

The rest of #689's list answers as the same catcher drawing nothing already; what differs there is not about a draw.

- A catcher lifted over a table (`RANDARRAY(1)/0`, `SEQUENCE(1)*RAND()/0`, a fold through a LAMBDA): as a range end it
  answers `#VALUE!`, as `IFERROR(SEQUENCE(1)/0,A1):A3` does. It draws a drawing table call twice even alone
  (`=IFERROR(RANDARRAY(1)/0,A1)`): #956.
- A fallback of several cells (`IFERROR(1/0,A1:A2):A3`) answers `#VALUE!` drawing or not: #957.
- A LET name bound to a drawing catcher (#915) is read by LET's binding (let-lambda.ts), not by this range reading.

## Verification

- `tests/engine/test_catcherRangeChain.ts`: the pure finder in both directions; the issue's forms and neighbours against
  the same range written drawing nothing, with draw counts; draws taken left first; a generated set of drawing left
  ends against alike and drawing right ends, each against its drawing-nothing form; a lifted or spaced right end
  keeps main's answer and draws. The engine tests fail on main.
- Old-against-new run over generated chains of catchers, cells, drawn choices and INDEX ends under several readers:
  every changed answer equals the formula with each draw written as its value, and no formula draws more often than
  draws are written in it.
