# fix: a catcher whose first argument draws passes its fallback reference as a range end (part of #689)

## Problem

`=SUM(IFERROR(RANDBETWEEN(1,1)/0,A2):A3)` answered #VALUE! where `=LET(d,RANDBETWEEN(1,1),SUM(IFERROR(d/0,A2):A3))`
answers 0. `passedReference.ts` follows an IFERROR or IFNA beside `:` only when its first argument is a plain cell.
With a calculated first argument, the blank fallback was right only through `blankChosenBy`'s probe of the whole call,
which is refused when the argument draws. The call was then read as a value, and the range failed. IFNA, either side
of `:`, and a draw handed to a helper (`REDUCE(1,{1},RANDBETWEEN)`) were affected the same way.

## Change

`fallbackPassed` reads a third permitted form: IFERROR or IFNA of two arguments whose first may answer anew and whose
second is one plain cell. "Answers anew" is `answersAlikeReadAhead` failing: a draw, a clock read (`TODAY()/0`) or a
function the engine does not know (`BOGUS()`, caught as #NAME?), so those answer their fallback too. The first argument
is calculated once, ahead, as `resolveChoiceRanges` already decides a drawn IF or CHOOSE beside `:`. It is read ahead
only where `readsCallAhead` (choiceRanges.ts) permits, the check a chosen OFFSET or INDIRECT already passes apart from
its own draws: the call stands in no argument read only when needed (`heldBackPositions`, such as XLOOKUP's or FILTER's
fallback), no other reference call is held back, and the formula's other reference calls may be read ahead once it is
gone. Anywhere else it is left to its own reading, when the piece holding it is evaluated, so removing it keeps no
other reference call from its turn (Codex round 6). Where anything else in the formula draws, that check refuses, so
the catcher is decided when its piece is evaluated and its draw keeps its written turn
(`=RAND()+SUM(IFERROR(RAND()/0,A1):A3)` takes the left draw first, as LET binding the draws in written order does). A
catcher spaced from its bracket (`IFERROR (`) is no call and is never read ahead. Where an enclosing expression is lifted over a table (`ERROR.TYPE(IFNA(IF(RAND()<0.5,1,1/0),A1):A2+{1;2})`), the
catcher read ahead is drawn once for every element, as LET binding it is and as main's drawn IF beside `:` already is;
main drew it per element. A piece smaller than the formula is read ahead only where it passes the same check itself, so
two drawing catchers as the two ends of one range (`SUM(IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A2))`) each refuse the
other and still answer #VALUE! as on main. Removing a catcher read ahead can let
an alike reference call beside it resolve earlier: `=ROW(A1:INDEX(A1:A3,2))+ISERROR(SUM(IFERROR(TODAY(),A1):A2))` now
spills as the range `A1:A2` written in place does, where main answered #VALUE!. Where the
range is never read (inside a call refused before its arguments are read, or beside an operand that already decides
the range) both are still read ahead; that is filed as #719 for every choosing call.

- When the call catches its one value, the fallback is passed if its cells hold no error, as for a plain first cell;
  the fallback is read once for both decisions.
- Otherwise the error the range end answers is passed in place of the call: the call's own error, #NUM! for a number
  past the doubles, else #VALUE!.
  `chosenCell` already writes an error code there for INDEX. This keeps the draw from being taken again by the call's
  own reading.

A call lifted over an operand that may answer a table (`liftedOperands`: `RANDARRAY(1)/0`, `SEQUENCE(1)*RAND()/0`,
and a draw handed to a helper such as `REDUCE(1,{1},RANDBETWEEN)`, since REDUCE may answer a table) is also left to its
own reading, as on main. Its answer is then a table whose shape depends on the fallback's (`IFNA(RANDARRAY(1)/0,A1:A2)`
is two rows), which one value read ahead does not tell, and an error thrown by the first argument loses its table
shape. Those keep main's answers and draws; #689 stays open for them.

A fallback of several cells (`A1:A2`) is left to the call's own reading too, decided before anything is calculated. A
caught one holding an error may be lifted over by an enclosing call (`ISNA(IFERROR(…,A1:A2):A3)` spills two answers),
which one error code in its place would collapse; and deciding that only after the first argument was read would
discard that read, so each level of a nest would read the levels inside it again. With one cell, every answer the form
writes in place of the call is one value.

A first argument that answers alike is still left to the call's own reading. Reading it ahead too would multiply the
cost of a nest of catchers, which `test_passedReferenceReading.ts` pins (#277). That case, `SUM(IFERROR(1/0,A1):A3)`
answering #VALUE!, is filed as #712.

## Verification

- `tests/engine/test_catcherDrawnRangeEnd.ts`: the issue's rows answer as LET, with the same draws; a fallback holding
  a value passes on either side of `:`, and a nest draws once; in XLOOKUP's and FILTER's fallback it draws only where
  that fallback is read; a draw written to its left keeps its turn; an INDEX range end beside it answers as the range it
  names. In an expression lifted over a table it draws once, as LET does. Those six tests fail on main. Three more pass on main and guard its answers and draws: where no
  reference is passed, the call draws once and answers the range end's error (dropping the error handoff turns it red);
  a nest draws once at each depth, with a cell or a range fallback (a fallback range read ahead turns it red); and a
  fallback holding a number past the doubles (#NUM!). A second group pins what is left to the call's own reading, as
  on main: a catcher lifted over a table; a fallback of several cells, whose spill an enclosing call keeps and whose
  draw is taken once; a catcher spaced from its bracket (dropping the spacing check turns it red); and one whose
  removal would let an XLOOKUP fallback's OFFSET or an INDEX range right of a `RAND()` draw out of its turn.
- `test_passedReference.ts` also pins that nothing is passed where the call is held back or lifted over a table, and
  that the fallback is read once. Turning either back (the gate always open, a second read of the fallback) turns a test red.
- `test_passedReference.ts`: the new form's unit cases. `test_passedReferenceReading.ts` now permits a drawn first
  argument among the texts evaluated.
- Old-vs-new run over generated catchers beside `:` (first argument alike or drawing, fallback a cell, range, blank,
  error, other sheet or missing sheet, under several readers): every formula that changed has a first argument that
  may answer anew (a draw, or `TODAY()`), none has a first argument lifted over a table, and sampled changes answer as
  the same catcher with a plain first cell or as IF does. An unknown function was checked by hand:
  `SUM(A1:IFERROR(BOGUS(),A2))`, #VALUE! on main, answers 3.
