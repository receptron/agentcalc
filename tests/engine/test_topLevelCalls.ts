import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { topLevelCalls } from "../../src/engine/topLevelCalls.ts";

const named = (formula: string): string[] => topLevelCalls(formula).map(({ name, args }) => `${name}:${args.join("|")}`);

describe("topLevelCalls", () => {
  it("finds the calls written at the top of a formula, once each", () => {
    assert.deepEqual(named("=COUNTIF(LET(x,RAND(),x),1)"), ["COUNTIF:LET(x,RAND(),x)|1"]);
    assert.deepEqual(named("=countif(A1,1)&RAND()"), ["COUNTIF:A1|1", "RAND:"]);
    assert.deepEqual(named(' = SUM(1,")(")+ABS(-1) '), ['SUM:1|")("', "ABS:-1"]);
    assert.deepEqual(named("=X.Y_1(2)"), ["X.Y_1:2"]);
  });

  it("finds none inside another call or bracket, written twice, or not a call", () => {
    ["=(COUNTIF(A1,1))", "=COUNTIF(A1,1)+COUNTIF(A1,1)", "=S!A1", "=A1:B2", "=$A1(1)", "=COUNTIF(A1,1", '="COUNTIF(A1,1)"', ""].forEach((formula) =>
      assert.deepEqual(named(formula), [], formula),
    );
    assert.deepEqual(named("=AGGREGATE(9,6,COUNTIF(A1,1))"), ["AGGREGATE:9|6|COUNTIF(A1,1)"]);
    assert.deepEqual(named("=COUNTIF(A1,1)&AGGREGATE(9,6,COUNTIF(A1,1))"), ["AGGREGATE:9|6|COUNTIF(A1,1)"]);
  });
});
