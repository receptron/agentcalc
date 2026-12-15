# Fix: tell a custom function's time-out by the interrupt, not by the message alone (#56)

## Problem

`callInVm` answered `#NUM!` when the thrown error's `message` was `interrupted`, the text QuickJS's interrupt
throws. A function whose own code throws `new Error("interrupted")` therefore read as a time-out. Loading had the
same rule: a body that threw that message while loading was reported as code that does not finish.

## Change

- `src/engine/interruptRecord.ts`: `recordingInterrupts` wraps an interrupt handler and remembers whether it ever
  answered "stop".
- `underInterrupt` installs the recording handler and hands `work` an `interrupted()` reader.
- `isTimeOut(message, interrupted)`: a run is a time-out only when the handler stopped it AND what escaped says
  `interrupted`. Neither fact alone is enough:
  - the message alone is the bug: a function can throw it itself;
  - the stop alone is wrong too: a stop inside a Promise's executor is caught by the Promise, and the function can go
    on to throw its own error.
- A call: `#NUM!` for a time-out, `#VALUE!` for any other throw. A load: "it runs code that does not finish while
  loading" for a time-out, otherwise the thrown message.
- What was thrown is still read as before (its `message`, under the call's deadline), so a getter on a thrown object
  runs exactly as it did.
- `docs/engine.md`: the parenthesis saying `interrupted` reads as a time-out is gone.

## Tests

- `test_customFunctions.ts`: a function throwing `interrupted` is `#VALUE!` beside a spinning one that is `#NUM!`,
  and one that throws its own error after a stop its Promise caught is `#VALUE!`; while loading, both report what
  they threw.
- `test_interruptRecord.ts`: the recorder passes each answer through and records only a stop.
