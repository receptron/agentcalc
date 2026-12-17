// An interrupt handler that remembers whether it stopped a run: QuickJS's own error cannot tell, since a function
// may throw the same message itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { QuickJSRuntime } from "quickjs-emscripten-core";
import { recordingInterrupts } from "../../src/engine/interruptRecord.ts";

const NO_RUNTIME: QuickJSRuntime = Object.create(null);

describe("recordingInterrupts", () => {
  it("passes each answer on and records only a stop", () => {
    const answers = [false, undefined, true, false];
    const { handler, fired } = recordingInterrupts(() => answers.shift());
    assert.equal(handler(NO_RUNTIME), false);
    assert.equal(handler(NO_RUNTIME), false);
    assert.equal(fired(), false);
    assert.equal(handler(NO_RUNTIME), true);
    assert.equal(handler(NO_RUNTIME), false);
    assert.equal(fired(), true);
  });

  it("has not fired before it is asked", () => {
    assert.equal(recordingInterrupts(() => true).fired(), false);
  });
});
