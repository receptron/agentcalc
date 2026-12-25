// A draw handed by name to a helper that calls it (`REDUCE(1,{100},RANDBETWEEN)`) answers anew each time, as a draw
// written as a call does, so no reader takes it for text it may evaluate ahead and again.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluatesAlike } from "../../src/engine/answersAlike.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import "../../src/engine/functions/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
const SHEET = {
  name: "S",
  data: [
    [{ v: 1 }, { v: 4 }],
    [{ v: 2 }, { v: 2 }],
    [{ v: 4 }, { v: 1 }],
  ],
};
const answerOf = (formula: string): unknown => valuesOn([SHEET], [formula])[0];
const HANDED = "REDUCE(1,{100},RANDBETWEEN)";
const DIRECT = "RANDBETWEEN(1,100)";

describe("evaluatesAlike and a draw handed to a helper", () => {
  it("is false for a draw a helper calls by name", () => {
    [HANDED, "SCAN(0,{1,2},RANDBETWEEN)", "MAP({1;2},{3;4},RANDBETWEEN)", "1+BYROW({1},RAND)", `IF(${HANDED}>50,1,2)`].forEach((text) =>
      assert.equal(evaluatesAlike(text, isBuiltIn), false, text),
    );
  });

  it("is true for a draw's name read as a value, or text spelling one", () => {
    ["REDUCE(1,{100},SUM)", 'LEN("REDUCE(1,{100},RANDBETWEEN)")', "ISREF(RANDBETWEEN)", "SUM(1,2)"].forEach((text) =>
      assert.equal(evaluatesAlike(text, isBuiltIn), true, text),
    );
  });
});

describe("a choice deciding by a handed draw", () => {
  it("draws once, in written order, where a catcher around it fails", () => {
    const formula = `=IFERROR(INDEX(IF(TRUE,IF(${HANDED}/0,1,4),0),1),42)&"|"&RAND()`;
    assert.equal(answerOf(formula), answerOf(`=LET(d,${HANDED},IFERROR(INDEX(IF(TRUE,IF(d/0,1,4),0),1),42))&"|"&RAND()`));
  });

  it("reads as the same draw written as a call", () => {
    [`=SUM(RAND(),IF(%>50,S!A1,S!B1))`, `=SUM(%,IF(%>50,S!A1,S!B1))`, `=IFERROR(INDEX(IF(TRUE,IF(%/0,1,4),0),1),42)&"|"&RAND()`].forEach((shape) =>
      assert.equal(answerOf(shape.replaceAll("%", HANDED)), answerOf(shape.replaceAll("%", DIRECT)), shape),
    );
  });
});
