// Evaluating ahead of a formula's own evaluation (speculativeReads.ts): refused once a cell not yet calculated is
// reached, even where the throw is swallowed; any other throw passed on; quiet reads counted while under way.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { newSpeculation, readsQuietly, refuseSpeculativeRead, speculating, speculatively, SpeculativeReadRefused } from "../../src/engine/speculativeReads.ts";

describe("speculatively", () => {
  it("answers what the evaluation answers, and is under way only while it runs", () => {
    const speculation = newSpeculation();
    const seen = speculatively(speculation, () => [speculating(speculation), readsQuietly(speculation)], true);
    assert.deepEqual(seen, { answer: [true, true], refused: false });
    assert.deepEqual([speculating(speculation), readsQuietly(speculation)], [false, false]);
    assert.deepEqual(
      speculatively(speculation, () => readsQuietly(speculation), false),
      { answer: false, refused: false },
    );
  });

  it("is refused when a read is refused, whether the throw escapes or is swallowed", () => {
    const speculation = newSpeculation();
    assert.deepEqual(
      speculatively(speculation, () => refuseSpeculativeRead(speculation), false),
      { answer: undefined, refused: true },
    );
    const swallowed = (): number => {
      try {
        return refuseSpeculativeRead(speculation);
      } catch {
        return 1;
      }
    };
    assert.deepEqual(speculatively(speculation, swallowed, false), { answer: undefined, refused: true });
    assert.deepEqual(
      speculatively(speculation, () => 2, false),
      { answer: 2, refused: false },
    );
  });

  it("passes any other throw on, leaving nothing under way", () => {
    const speculation = newSpeculation();
    assert.throws(
      () =>
        speculatively(
          speculation,
          () => {
            throw new RangeError("boom");
          },
          true,
        ),
      RangeError,
    );
    assert.deepEqual([speculating(speculation), readsQuietly(speculation)], [false, false]);
  });

  it("refuses an outer evaluation when an inner one is refused", () => {
    const speculation = newSpeculation();
    const outer = speculatively(speculation, () => speculatively(speculation, () => refuseSpeculativeRead(speculation), false).refused, false);
    assert.deepEqual(outer, { answer: undefined, refused: true });
  });

  it("names its refusal", () => {
    assert.equal(new SpeculativeReadRefused().name, "SpeculativeReadRefused");
  });
});
