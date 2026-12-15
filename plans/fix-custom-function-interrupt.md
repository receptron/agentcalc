# Fix: tell a custom function's time-out by the interrupt, not by the message (#56)

## Problem

`callInVm` answered `#NUM!` when the thrown error's `message` was `interrupted`, the text QuickJS's interrupt
throws. A function whose own code throws `new Error("interrupted")` therefore read as a time-out. Loading had the
same rule: a body that threw that message while loading was reported as code that does not finish.

## Change

- `src/engine/interruptRecord.ts`: `recordingInterrupts` wraps an interrupt handler and remembers whether it ever
  answered "stop".
- `underInterrupt` installs the recording handler and hands `work` an `interrupted()` reader.
- A call: `#NUM!` when the handler stopped it, `#VALUE!` for any other throw. The thrown value is disposed unread:
  its message no longer decides anything, and reading it could run a getter.
- Loading: when the handler stopped it, "it runs code that does not finish while loading"; otherwise the thrown
  message, as before.
- `docs/engine.md`: the parenthesis saying `interrupted` reads as a time-out is gone.

## Behaviour that changes beyond the issue

A call no longer reads the `message` of what it threw, so a getter on a thrown object never runs. Before, it ran
under the call's deadline and its result was used only for the comparison above. The test that pinned the getter
running to the deadline now pins that it does not run, and a separate `SPIN` case keeps pinning the call deadline.

## Tests

- `test_customFunctions.ts`: a function throwing `interrupted` is `#VALUE!` beside a spinning one that is `#NUM!`;
  a body throwing it while loading reports `interrupted`; the getter case and the deadline case above.
- `test_interruptRecord.ts`: the recorder passes each answer through and records only a stop.
