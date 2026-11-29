// The aggregates that pick one value from a range work over a range of any size: spreading
// the values into Math.max / Math.min overflowed the call stack past about a hundred thousand.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";

const COUNT = 200_000;
const rows = Array.from({ length: COUNT }, (_, index) => [index - 7]);

describe("MAX and MIN over a large range", () => {
  it("answer the largest and smallest value", () => {
    assert.equal(valueBelow(rows, `=MAX(A1:A${COUNT})`), COUNT - 8);
    assert.equal(valueBelow(rows, `=MIN(A1:A${COUNT})`), -7);
  });

  it("as the related functions already do", () => {
    assert.equal(valueBelow(rows, `=MAXA(A1:A${COUNT})`), COUNT - 8);
    assert.equal(valueBelow(rows, `=MINA(A1:A${COUNT})`), -7);
    assert.equal(valueBelow(rows, `=MAXIFS(A1:A${COUNT},A1:A${COUNT},"<0")`), -1);
    assert.equal(valueBelow(rows, `=LARGE(A1:A${COUNT},1)`), COUNT - 8);
  });
});
