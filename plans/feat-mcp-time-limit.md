# feat: a time limit on one agentcalc-mcp calculation

Issue: #8

## Goal

A tool call cannot hold the server for as long as the engine takes. Before this, `evaluate_formula` and `calculate_sheet` calculated in the server's only thread: a heavy formula blocked every other call, and one that ran out of memory killed the server.

## Design

- `CalculationPool` (`mcp/src/calculationPool.ts`) runs each `evaluate_formula` / `calculate_sheet` call in a `worker_threads` worker (`calculationWorker.ts`). `list_functions` and `describe_function` stay in the main thread; they only read the function list.
- The worker runs the same pure handlers through `runCalculation` (`calculation.ts`), which answers `answer`, `refused` (a `ToolInputError`'s message) or `failure` (a bug). The server answers `refused` as a tool error and throws on `failure`, as before.
- Limits, named in `limits.ts`:
  - `CALCULATION_TIMEOUT_MS`: past it the worker is terminated and the call is refused with a message saying what to change. It counts from the worker's `started` notice, so a cold worker's module load is not charged to the call.
  - `WORKER_START_TIMEOUT_MS`: a worker that never takes the request.
  - `WORKER_HEAP_LIMIT_MB` (`resourceLimits.maxOldGenerationSizeMb`): an out-of-memory worker (`ERR_WORKER_OUT_OF_MEMORY`) is a refused call, not a dead server.
  - `MAX_IDLE_WORKERS`: warm workers kept between calls. One is started with the pool; a stopped worker is replaced at once; calls made at once each get a worker, and extras end when they finish.
- Idle workers are `unref`ed, so the process still ends when the client goes away; `close()` ends them.
- The worker file is found beside the pool's own module: `.ts` from source (tests, Node's type stripping), `.js` once built.

## Tests

- `runCalculation` and the message guards as pure functions.
- The pool with the real worker: answers and refusals as the handlers give them; `=SEQUENCE(1024,1024)` under the default limit; a slow formula (`=SUM(SEQUENCE(1000,1000)^2)`) stopped at an injected short limit, near the limit, and the next call still answered; a small injected heap stopped as memory; a slow call not holding up quick ones made at the same time.
- `replyResult`; the stdio end-to-end suite runs the built server, so the built worker path too.
- Latency of a normal call compared with the published 0.1.0 over stdio, in the PR.

## Version

`agentcalc-mcp` 0.2.0.
