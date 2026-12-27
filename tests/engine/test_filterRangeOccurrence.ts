// A FILTER's if_empty held unread (heldReferenceText.ts) may be a whole OFFSET or INDIRECT, or a range whose ends are
// cells and drawing OFFSET, INDIRECT or INDEX calls: it draws nothing where FILTER keeps a row, and where it is read
// its ends are resolved once, in the order written.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];
const measured = (formula: string): [unknown, number] => {
  const { answer: value, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [value, draws];
};

const [KEPT, EMPTY] = [">0", ">99"];
const rows = (include: string, fallback: string): string => `ROWS(FILTER(A1:A2,A1:A2${include},${fallback}))`;
const ENDING_THIRD_ROW = [
  "A1:OFFSET(A1,RANDBETWEEN(2,2),0)",
  'A1:INDIRECT("A"&RANDBETWEEN(3,3))',
  "A1:INDEX(A1:A12,RANDBETWEEN(3,3))",
  "OFFSET(A1:A3,RANDBETWEEN(0,0),0)",
  'INDIRECT("A1:A"&RANDBETWEEN(3,3))',
];

describe("a range fallback FILTER does not read", () => {
  it("draws nothing", () => {
    ENDING_THIRD_ROW.forEach((fallback) => assert.deepEqual(measured(rows(KEPT, fallback)), [2, 0], fallback));
  });

  it("is not held beside a later draw or operand, which a range's error read ahead stops", () => {
    assert.deepEqual(measured(`${rows(KEPT, "A1:OFFSET(A1,RAND()*2,0)")}&"|"&RAND()`), ["2|0.8", 2]);
    assert.deepEqual(measured(`FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND()-2,0):A3)&"|"&RAND()`), ["#REF!", 1]);
    const kept = "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))";
    assert.deepEqual(measured(`POWER(${kept},FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND()-2,0):A3))`), ["#VALUE!", 2]);
  });
});

describe("a range fallback FILTER reads", () => {
  it("answers the range its ends name, drawing once", () => {
    ENDING_THIRD_ROW.forEach((fallback) => assert.deepEqual(measured(rows(EMPTY, fallback)), [3, 1], fallback));
    assert.deepEqual(measured(rows(EMPTY, "A1:OFFSET(A1,IF(TRUE,RAND()*0+2),0)")), [3, 1]);
  });

  it("resolves its ends in the order written", () => {
    assert.deepEqual(measured(rows(EMPTY, "OFFSET(A1,RAND()*2,0):OFFSET(A1,RAND()*3,0)")), [3, 2]);
  });

  it("answers the error its first end resolves to, drawing no later end", () => {
    assert.deepEqual(measured(rows(EMPTY, "OFFSET(A1,RAND()-2,0):OFFSET(A1,RAND(),0)")), ["#REF!", 1]);
  });
});

describe("a range fallback outside the permitted writing", () => {
  it("reads as before", () => {
    assert.deepEqual(measured(rows(EMPTY, "Sheet2!A1:OFFSET(Sheet2!A1,RANDBETWEEN(1,1),0)")), [2, 1]);
    assert.deepEqual(measured(rows(KEPT, "Sheet2!A1:OFFSET(Sheet2!A1,RANDBETWEEN(1,1),0)")), [2, 1]);
  });
});
