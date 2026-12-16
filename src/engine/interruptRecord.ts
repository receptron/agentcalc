import type { InterruptHandler } from "quickjs-emscripten-core";

/** An interrupt handler that remembers whether it ever answered "stop" during the run it guards. */
export function recordingInterrupts(shouldInterrupt: InterruptHandler): { handler: InterruptHandler; fired: () => boolean } {
  const record = { fired: false };
  const handler: InterruptHandler = (runtime) => {
    const stop = shouldInterrupt(runtime) === true;
    if (stop) record.fired = true;
    return stop;
  };
  return { handler, fired: () => record.fired };
}
