import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { afterSteps } from "../../src/engine/stepBudget.ts";

const checksUntilStopped = (shouldInterrupt: () => boolean, most: number): number => {
  const answers = Array.from({ length: most }, () => shouldInterrupt());
  const first = answers.indexOf(true);
  return first === -1 ? most : first + 1;
};

describe("afterSteps", () => {
  it("lets exactly `limit` checks pass, then stops at every later one", () => {
    const LIMIT = 5;
    const shouldInterrupt = afterSteps(LIMIT);
    const answers = Array.from({ length: LIMIT + 3 }, () => shouldInterrupt());
    assert.deepEqual(answers, [false, false, false, false, false, true, true, true]);
  });

  it("stops at the first check when the limit is 0", () => {
    assert.equal(afterSteps(0)(), true);
  });

  it("counts each handler on its own", () => {
    const one = afterSteps(2);
    const two = afterSteps(2);
    one();
    one();
    assert.equal(two(), false);
    assert.equal(one(), true);
  });

  it("does not read the clock", () => {
    const realNow = Date.now;
    Date.now = () => {
      throw new Error("the clock was read");
    };
    try {
      assert.equal(checksUntilStopped(afterSteps(3), 10), 4);
    } finally {
      Date.now = realNow;
    }
  });
});
