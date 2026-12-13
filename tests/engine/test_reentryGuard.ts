// The guard that answers an evaluation reaching itself again without evaluating it again: first
// entries run, a re-entry for the same key does not, other keys nest freely, and a key is taken back
// however the evaluation ends.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { unlessReentered } from "../../src/engine/functions/reentryGuard.ts";

const REENTERED = "re-entered";

/** An evaluation of `key` that, `depth` times, evaluates `next(level)` inside itself first. */
function chain(active: Set<string>, keys: (level: number) => string, depth: number, level = 0): string {
  return unlessReentered(
    active,
    keys(level),
    () => (level < depth ? `${keys(level)}(${chain(active, keys, depth, level + 1)})` : keys(level)),
    () => REENTERED,
  );
}

describe("unlessReentered", () => {
  it("runs a first entry and answers what it evaluates", () => {
    assert.equal(
      unlessReentered(
        new Set(),
        "A1",
        () => 7,
        () => 0,
      ),
      7,
    );
  });

  it("answers a re-entry for the same key without evaluating it", () => {
    const evaluated: string[] = [];
    const active = new Set<string>();
    const answer = unlessReentered(
      active,
      "A1",
      () => {
        evaluated.push("outer");
        return unlessReentered(
          active,
          "A1",
          () => {
            evaluated.push("inner");
            return 1;
          },
          () => -1,
        );
      },
      () => -2,
    );
    assert.equal(answer, -1);
    assert.deepEqual(evaluated, ["outer"]);
  });

  it("nests different keys and stops at the first key seen again", () => {
    const keys = ["A1", "B1", "C1", "B1", "D1"];
    assert.equal(
      chain(new Set(), (level) => keys[level] ?? "", keys.length - 1),
      `A1(B1(C1(${REENTERED})))`,
    );
  });

  it("never stops a chain of distinct keys, however deep", () => {
    const depth = 50;
    const answer = chain(new Set(), (level) => `K${level}`, depth);
    assert.equal(answer.includes(REENTERED), false);
    assert.equal(answer.split("(").length - 1, depth);
  });
});

describe("unlessReentered", () => {
  it("takes the key back after the evaluation, so a later entry runs again", () => {
    const active = new Set<string>();
    unlessReentered(
      active,
      "A1",
      () => 1,
      () => 0,
    );
    assert.equal(active.size, 0);
    assert.equal(
      unlessReentered(
        active,
        "A1",
        () => 2,
        () => 0,
      ),
      2,
    );
  });

  it("takes the key back when the evaluation throws, and lets the throw through", () => {
    const active = new Set<string>();
    assert.throws(
      () =>
        unlessReentered(
          active,
          "A1",
          () => {
            throw new RangeError("deep");
          },
          () => 0,
        ),
      RangeError,
    );
    assert.equal(active.has("A1"), false);
  });
});

describe("unlessReentered", () => {
  it("leaves keys it did not add in place, the empty key included", () => {
    const active = new Set(["B1"]);
    assert.equal(
      unlessReentered(
        active,
        "",
        () => "ran",
        () => REENTERED,
      ),
      "ran",
    );
    assert.equal(
      unlessReentered(
        active,
        "B1",
        () => "ran",
        () => REENTERED,
      ),
      REENTERED,
    );
    assert.deepEqual([...active], ["B1"]);
  });
});
