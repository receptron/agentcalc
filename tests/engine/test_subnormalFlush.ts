// Excel's `*`, `/` and `%` turn a result below the smallest normal number into 0; `+`, `-` and EXP
// keep one. Checked on the pure rule, on formulas, and against Excel's recorded answers
// (tests/engine/fixtures/subnormal-flush-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { flushedSubnormal } from "../../src/engine/subnormalFlush.ts";
import { arithmeticOutcome } from "../../src/engine/arithmeticOrder.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const SMALLEST_SUBNORMAL = Number.MIN_VALUE;

describe("flushedSubnormal", () => {
  it("is 0 for every subnormal, either sign", () => {
    [SMALLEST_SUBNORMAL, -SMALLEST_SUBNORMAL, SMALLEST_NORMAL / 2, -SMALLEST_NORMAL / 2, SMALLEST_NORMAL - SMALLEST_SUBNORMAL, Math.exp(-720)].forEach(
      (value) => assert.ok(Object.is(flushedSubnormal(value), 0), String(value)),
    );
  });

  it("keeps the smallest normal number and everything above it", () => {
    [SMALLEST_NORMAL, -SMALLEST_NORMAL, 1e-300, -1, 1, Number.MAX_VALUE].forEach((value) => assert.equal(flushedSubnormal(value), value));
  });

  it("reads zero, -0 included, as 0 and lets NaN and the infinities through", () => {
    assert.ok(Object.is(flushedSubnormal(-0), 0));
    assert.equal(flushedSubnormal(0), 0);
    assert.ok(Number.isNaN(flushedSubnormal(Number.NaN)));
    assert.equal(flushedSubnormal(Infinity), Infinity);
    assert.equal(flushedSubnormal(-Infinity), -Infinity);
  });
});

describe("arithmeticOutcome", () => {
  it("flushes a product or quotient, not a sum or difference", () => {
    assert.equal(arithmeticOutcome("1e-300*1e-10"), 0);
    assert.equal(arithmeticOutcome("1e-300/1e10"), 0);
    assert.equal(arithmeticOutcome("2e-310+2e-310"), 4e-310);
    assert.equal(arithmeticOutcome("2.5e-308-2.4e-308"), 2.5e-308 - 2.4e-308);
    assert.equal(arithmeticOutcome("-(2e-308)"), -2e-308);
    assert.equal(arithmeticOutcome("-(2e-310)"), 2e-310);
  });

  it("flushes each step, so a later operator sees 0", () => {
    assert.equal(arithmeticOutcome("1e-300*1e-10*1e100"), 0);
    assert.equal(arithmeticOutcome("1e-300*(1e-10*1e100)"), 1e-300 * 1e90);
  });

  it("is null for an expression it does not read", () => {
    ["", "1*", "a*1", '"x"*1'].forEach((expr) => assert.equal(arithmeticOutcome(expr), null, expr));
  });
});

describe("a formula", () => {
  it("is 0 where a multiply, divide or percent result is subnormal", () => {
    assert.ok(Object.is(formulaValue("=1E-308/1E10"), 0));
    assert.ok(Object.is(formulaValue("=EXP(-720)*1"), 0));
    assert.ok(Object.is(formulaValue("=-EXP(-720)*1"), 0));
    assert.ok(Object.is(formulaValue("=(1E-307)%"), 0));
    assert.equal(formulaValue("=1/(EXP(-720)*1)"), "#DIV/0!");
  });

  it("keeps a subnormal that no multiply or divide made", () => {
    assert.equal(formulaValue("=EXP(-744)"), Math.exp(-744));
    assert.equal(formulaValue("=EXP(-720)+EXP(-720)"), 2 * Math.exp(-720));
    assert.equal(formulaValue("=SUM(EXP(-720),EXP(-720))"), 2 * Math.exp(-720));
  });

  it("keeps a product that comes back normal", () => {
    assert.equal(formulaValue("=EXP(-720)*2^60"), Math.exp(-720) * 2 ** 60);
    assert.equal(formulaValue("=1E-300*1E-7"), 1e-300 * 1e-7);
  });
});

describe("subnormal products, quotients and percents, against Excel's recorded answers", () => {
  recordedCases("subnormal-flush-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
