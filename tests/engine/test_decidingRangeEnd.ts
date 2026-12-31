// Where a call ending a range stands as the whole first argument of choosing calls that are always read
// (decidingRangeEnd.ts): what the permit lets through, and the shapes it refuses.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { endsInDecidingArgument } from "../../src/engine/decidingRangeEnd.ts";
import { MAX_BRACKET_DEPTH } from "../../src/engine/drawingFallback.ts";

// The counts each choosing call takes here: IF two or three, IFS in pairs, CHOOSE and SWITCH from two and three, the
// catchers two.
const COUNTS: Record<string, (count: number) => boolean> = {
  IF: (count) => count === 2 || count === 3,
  IFS: (count) => count >= 2 && count % 2 === 0,
  CHOOSE: (count) => count >= 2,
  SWITCH: (count) => count >= 3,
  IFERROR: (count) => count === 2,
  IFNA: (count) => count === 2,
};
const takes = (name: string, count: number): boolean => COUNTS[name]?.(count) === true;

const CALL = "IFERROR(1/0,A1)";

/** Whether the first `CALL` written in `formula` ends a range the permit lets through. */
const permits = (formula: string): boolean => {
  const start = formula.indexOf(CALL);
  assert.notEqual(start, -1, formula);
  return endsInDecidingArgument(formula, start, start + CALL.length, takes);
};

describe("endsInDecidingArgument: what it permits", () => {
  it("permits the range as the whole first argument of each choosing call written as the whole formula", () => {
    [
      `=IFNA(${CALL}:A2,5)`,
      `=IFERROR(${CALL}:A2,5)`,
      `=IF(${CALL}:A2,"y","n")`,
      `=IFS(${CALL}:A2,"a")`,
      `=CHOOSE(${CALL}:A2,"a","b")`,
      `=SWITCH(${CALL}:A2,1,"a","b")`,
      `IFNA(${CALL}:A2,5)`,
      `=ifna(${CALL}:$A$2,5)`,
      `=IFNA(A2:${CALL},5)`,
      `=IFNA($A2:${CALL},5)`,
    ].forEach((formula) => assert.equal(permits(formula), true, formula));
  });

  it("permits choosing calls nested in each other's first argument", () => {
    [`=IFNA(IF(${CALL}:A2,1,2),5)`, `=CHOOSE(IFERROR(IFNA(${CALL}:A2,7),5),"a","b")`, `=IF(IF(IF(A2:${CALL},1),2),3)`].forEach((formula) =>
      assert.equal(permits(formula), true, formula),
    );
  });
});

describe("endsInDecidingArgument: the shapes it refuses", () => {
  it("refuses a call ending no range, or a range whose other end is no plain cell", () => {
    [
      `=IFNA(${CALL},5)`,
      `=IFNA(${CALL}:A2:A3,5)`,
      `=IFNA(${CALL}:A2B,5)`,
      `=IFNA(${CALL}:A2(,5)`,
      `=IFNA(${CALL}:Sheet2!A2,5)`,
      `=IFNA(Sheet2!A2:${CALL},5)`,
      `=IFNA(${CALL}:A:A,5)`,
      `=IFNA(${CALL}:B2:${CALL},5)`,
      `=IFNA(${CALL}:A2.5,5)`,
      `=IFNA(X.A2:${CALL},5)`,
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });

  it("refuses spaces, brackets and operations around the range", () => {
    [
      `=IFNA(${CALL} :A2,5)`,
      `=IFNA(${CALL}: A2,5)`,
      `=IFNA( ${CALL}:A2,5)`,
      `=IFNA(${CALL}:A2 ,5)`,
      `=IFNA((${CALL}:A2),5)`,
      `=IFNA(${CALL}:A2>1,5)`,
      `=IFNA(-${CALL}:A2,5)`,
      `=IFNA(${CALL}:A2 A1:A3,5)`,
      `=IFNA((${CALL}:A2,A1),5)`,
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });

  it("refuses a later argument, a spaced or unknown call, and a call held by anything but a first argument", () => {
    [
      `=IF(TRUE,${CALL}:A2)`,
      `=IFNA(5,${CALL}:A2)`,
      `=IFS(TRUE,1,${CALL}:A2,2)`,
      `=SWITCH(1,${CALL}:A2,"a")`,
      `=IFNA (${CALL}:A2,5)`,
      `=SUM(${CALL}:A2)`,
      `=SUM(IFNA(${CALL}:A2,5))`,
      `=IFNA(${CALL}:A2,5)+1`,
      `=1+IFNA(${CALL}:A2,5)`,
      `=(IFNA(${CALL}:A2,5))`,
      `=LET(x,1,IFNA(${CALL}:A2,5))`,
      `=IF(TRUE,IFNA(${CALL}:A2,5))`,
      `=IFNA(IF(1,2,${CALL}:A2),5)`,
      `=XIFNA(${CALL}:A2,5)`,
      `=_IFNA(${CALL}:A2,5)`,
      `=IFNA(${CALL}:A2,5`,
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });
});

describe("endsInDecidingArgument: argument counts and literals", () => {
  it("refuses any choosing call around the range given a count it does not take", () => {
    [
      `=IFNA(${CALL}:A2)`,
      `=IF(${CALL}:A2)`,
      `=IFERROR(${CALL}:A2,5,6)`,
      `=IFS(${CALL}:A2,1,2)`,
      `=IFNA(IF(${CALL}:A2),5)`,
      `=IFS(IFNA(${CALL}:A2,5),1,2)`,
      `=IFNA(IFS(${CALL}:A2,1,2),5)`,
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
    assert.equal(permits(`=IFS(${CALL}:A2,1,2,3)`), true);
  });

  it("walks at most the bracket bound of enclosing calls, however the brackets are hidden", () => {
    const nested = (depth: number, prefix = ""): string => `=${prefix}${"IFNA(".repeat(depth)}${CALL}:A2${",5)".repeat(depth)}`;
    assert.equal(permits(nested(MAX_BRACKET_DEPTH)), true);
    assert.equal(permits(nested(MAX_BRACKET_DEPTH + 1)), false);
    const hidden = `T[${")".repeat(MAX_BRACKET_DEPTH * MAX_BRACKET_DEPTH)}]+`;
    const counted: string[] = [];
    const counting = (name: string, count: number): boolean => counted.push(name) > 0 && takes(name, count);
    const formula = nested(MAX_BRACKET_DEPTH * MAX_BRACKET_DEPTH, hidden);
    const start = formula.indexOf(CALL);
    assert.equal(endsInDecidingArgument(formula, start, start + CALL.length, counting), false);
    assert.ok(counted.length <= MAX_BRACKET_DEPTH, String(counted.length));
  });

  it("reads the formula with its literals blanked", () => {
    assert.equal(permits(`=IFNA(${CALL}:A2,")")`), true);
    assert.equal(permits(`=IF("(",IFNA(${CALL}:A2,5))`), false);
  });
});
