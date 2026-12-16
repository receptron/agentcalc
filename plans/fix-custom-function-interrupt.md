# Fix: tell a custom function's time-out by the interrupt, not by the message (#56)

## Problem

`callInVm` answered `#NUM!` when the thrown error's `message` was `interrupted`, the text QuickJS's interrupt
throws. A function whose own code throws `new Error("interrupted")` therefore read as a time-out. Loading had the
same rule: a body that threw that message while loading was reported as code that does not finish.

## Rule

QuickJS's interrupt is uncatchable: no `catch` in guest code holds it, while every error the function throws itself
can be caught. So the guest code that runs a function catches whatever it throws, and only the interrupt's stop
escapes. Whether a run timed out is decided by that boundary and by whether our handler answered "stop", never by
the message.

Two earlier attempts in the review show why neither half works alone:

- the message alone is the bug;
- the handler's stop alone is not enough either: a stop inside a Promise executor or an async function is caught
  there, and the function goes on to throw its own error.

## Change

- `CALLER_SOURCE` wraps the call and the encoding of its result in `try`; a throw comes back as `[thrown]`.
- `caughtSource` wraps the loading expression the same way: `[true, fn]` or `[false, thrown]`.
- `src/engine/interruptRecord.ts`: `recordingInterrupts` wraps an interrupt handler and remembers whether it ever
  answered "stop"; `underInterrupt` hands `work` an `interrupted()` reader.
- A call: an error escaping the caller is `#NUM!` when the handler stopped the run, otherwise `#VALUE!`; a caught
  throw is `#VALUE!`. A load: an escaping error is "it runs code that does not finish while loading" when stopped,
  otherwise its message; a caught throw reports its message.
- What a function threw is still read (its `message`, under the call's deadline) as on main, so a getter on a
  thrown object runs exactly as it did.
- The catch boundary adds no frame and no per-call allocation: at load it is a top-level `try` statement, and the
  caller checks the encoding once, after the `try`, so stack depth and heap left to a function match main.
- The caller answers an object only from its catch: an encoding that is not a string (a replaced `JSON.stringify`)
  answers `undefined`, so nothing is read from it.
- `docs/engine.md`: the parenthesis saying `interrupted` reads as a time-out is gone.

## Outside the parity rule

- The load step budget: the catch boundary costs a few instructions, so a body whose escaped code runs to within
  that margin of the limit now reaches it. The budget bounds the work done; it never promised a particular count.
- Stack text a function can read (`new Error().stack`): positions and frames differ because of the wrapping.

## Tests

- `test_customFunctions.ts`: for calls, a function throwing `interrupted` directly, after a stop its Promise or async
  function caught, and from a message getter that is stopped is `#VALUE!`, beside a spinning one that is `#NUM!`;
  loading reports what each of those bodies threw.
- `test_interruptRecord.ts`: the recorder passes each answer through and records only a stop.
- Removing the call-side catch, the load-side catch, or the read of what was thrown turns the tests red.
