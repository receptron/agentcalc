# fix: a lifted call reads an operand its probe saw fail once (#893)

## Problem

A call the evaluator lifts element by element first probes its operands (`arrayEvaluation.ts`
`evaluateCallOverArrays`). Where an operand fails, or answers an error, the probe gives up and the call reads its
arguments again on its own. `operandKeeper` kept no error of an operand that draws nothing, so that second reading
calculated the operand again. In a nest of such calls (`=LET(d,1,INT(INT(…IF(ABS(d),A11,A1)&"!"…)))`) each level read
the level below twice, and the work doubled per level. The answer was right.

## Rule

Every lift decision stays as on main; only how often a probed operand is calculated changes.

- An operand whose probe **threw** a formula failure, drawing nothing, is kept as that failure (`KeptFailures`): every
  reader the call's own reading goes through (`withComputedRanges`, the early error checks included) throws the same
  failure again instead of calculating it again.
- An operand whose probe **answered** an error value, drawing nothing, is kept as that value, as a value that is no
  error already was.
- Both only where the probe's reading of that operand took no draw (`arrayEvaluation.ts` notes it per operand from
  `randomCallsMade`: a callback can take a draw by name, as `REDUCE(1,{100},RANDBETWEEN)` does, which the text does not
  show), its text names no clock or draw, called or bare, and every bare name in it is one a `LET` or `LAMBDA` in it binds,
  spelled as no function the workbook knows, built-in or its own (a function handed by name may keep state, and a
  binding's scope spans its whole `LET`, so a later binding of a function's name would hide an earlier use); and only where `operandKeeper` already keeps a value: a
  whole argument written once, no other argument that may hand a callback, a call `keptCall` permits, `keepsOperand`
  permitting the text. Anything else reads as on main: a drawing operand keeps its error value as before, and one whose
  probe drew is read again.

Such an operand answers alike when read again, so handing the call the probe's outcome changes no answer and no draw,
except where a second reading would see a later clock inside a built-in (`QUERY`'s `now()`, a yearless date read by
`DATEVALUE` or `VALUE` across New Year). Main already keeps a successful value of those same operands under the same
gate, so this applies main's existing policy to errors too; naming every clock-reading built-in is an open list.

## Verification

Differential over generated formulas, main against the branch, comparing the spilled block, the draws taken and the
handler runs (`rr893` harness in the PR comments): no answer or draw differs; some formulas run fewer handlers, none
more. Lifted calls nested over a held name, over failing and erring operands of many call shapes, beside arrays,
ranges and draws, and operands whose draw a callback takes by name or through a held `LAMBDA`.

## Tests

- `tests/engine/test_liftFailureReadOnce.ts`: each #893 row nested runs its wrapper's handler once a level, as the
  binding written in place does, and answers alike, the early error checks included; catchers and table readings
  around it answer as before; an operand whose probe took a draw through a callback is read again as on main; the
  keeper keeps a failure, an answered error, and a drawing operand's error as before, nothing where the probe drew or a
  clock is handed by name, and nothing where it kept nothing before; a kept failure is thrown again by every reader and leaves other text read anew.
- `tests/engine/test_liftedOperandReadOnce.ts`, `tests/engine/test_referenceCallReadOnce.ts`: pins of how often a
  failing operand was calculated move to one reading fewer; answers and error messages are unchanged.
