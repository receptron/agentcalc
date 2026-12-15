import type { InterruptHandler } from "quickjs-emscripten-core";

/** An interrupt handler that remembers whether it stopped the run. A stopped run throws an error whose message a
 *  function's own code can also throw (`throw new Error("interrupted")`), so whether a run was stopped is read
 *  from here and never from what was thrown. */
export function recordingInterrupts(shouldInterrupt: InterruptHandler): { handler: InterruptHandler; fired: () => boolean } {
  const record = { fired: false };
  const handler: InterruptHandler = (runtime) => {
    const stop = shouldInterrupt(runtime) === true;
    if (stop) record.fired = true;
    return stop;
  };
  return { handler, fired: () => record.fired };
}
