// Evaluating ahead of a formula's own evaluation (speculativeReads.ts): refused once a cell it may not read is reached,
// even where the throw is swallowed; any other throw passed on; under way only while it runs.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { newSpeculation, refuseSpeculativeRead, speculating, speculatively, SpeculativeReadRefused } from "../../src/engine/speculativeReads.ts";

describe("speculatively", () => {
  it("answers what the evaluation answers, and is under way only while it runs", () => {
    const speculation = newSpeculation();
    assert.deepEqual(
      speculatively(speculation, () => speculating(speculation)),
      { answer: true, refused: false },
    );
    assert.equal(speculating(speculation), false);
  });

  it("leaves nothing behind once refused, so the next evaluation starts afresh", () => {
    const speculation = newSpeculation();
    speculatively(speculation, () => refuseSpeculativeRead(speculation));
    assert.deepEqual(speculation, newSpeculation());
  });

  it("is refused when a read is refused, whether the throw escapes or is swallowed", () => {
    const speculation = newSpeculation();
    assert.deepEqual(
      speculatively(speculation, () => refuseSpeculativeRead(speculation)),
      { answer: undefined, refused: true },
    );
    const swallowed = (): number => {
      try {
        return refuseSpeculativeRead(speculation);
      } catch {
        return 1;
      }
    };
    assert.deepEqual(speculatively(speculation, swallowed), { answer: undefined, refused: true });
    assert.deepEqual(
      speculatively(speculation, () => 2),
      { answer: 2, refused: false },
    );
  });

  it("passes any other throw on, leaving nothing under way", () => {
    const speculation = newSpeculation();
    assert.throws(
      () =>
        speculatively(speculation, () => {
          throw new RangeError("boom");
        }),
      RangeError,
    );
    assert.equal(speculating(speculation), false);
  });

  it("refuses an outer evaluation when an inner one is refused", () => {
    const speculation = newSpeculation();
    const outer = speculatively(speculation, () => speculatively(speculation, () => refuseSpeculativeRead(speculation)).refused);
    assert.deepEqual(outer, { answer: undefined, refused: true });
    assert.deepEqual(speculation, newSpeculation());
  });

  it("names its refusal", () => {
    assert.equal(new SpeculativeReadRefused().name, "SpeculativeReadRefused");
  });
});
