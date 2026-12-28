// MATCH over an array of lookup values reads a match type held by a LET name, or calculated from a callback's
// parameter, as it reads the same match type written in place: one past -1 and 1 by its sign (#830).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer, spilledAnswer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const MATCH_TYPES = ["2", "-2", "3", "1.5", "-1.5", "0.5", '"2"', "TRUE", '"x"', "NA()", "A1"];
const LOOKUPS: readonly [string, string][] = [
  ["{25}", "{10;20;30}"],
  ["{25;15}", "{10;20;30}"],
  ["{25}", "{30;20;10}"],
  ["{25,5}", "{30;20;10}"],
];
const SPILL = 2;

/** The block a formula spills from A13, enough for the lookups above. */
const spilled = (formula: string) => spilledAnswer(formula, SPILL, SPILL);

/** `MATCH(lookup,array,m)` with `m` held, calculated or handed in each way the issue names. */
const heldForms = (lookup: string, array: string, matchType: string): string[] => [
  `=LET(m,${matchType},MATCH(${lookup},${array},m))`,
  `=LET(m,${matchType},MATCH(${lookup},${array},(m)))`,
  `=LET(m,${matchType},n,m,MATCH(${lookup},${array},n))`,
  `=LAMBDA(m,MATCH(${lookup},${array},m))(${matchType})`,
];

describe("MATCH over an array of lookup values with a held match type", () => {
  it("answers the issue's rows as written inline", () => {
    assert.equal(answer("=LET(m,2,MATCH({25},{10;20;30},m))"), 2);
    assert.equal(answer("=LET(m,-2,MATCH({25},{30;20;10},m))"), 1);
    assert.equal(answer("=LET(m,2,MATCH({25},{10;20;30},m+0))"), 2);
    assert.equal(answer("=MAP({1},LAMBDA(z,MATCH({25},{10;20;30},2*z)))"), 2);
    assert.equal(answer("=LET(m,2,MATCH({25;15},{10;20;30},ABS(m)))"), 2);
  });

  it("answers as the match type written in place, for every held form", () => {
    LOOKUPS.forEach(([lookup, array]) =>
      MATCH_TYPES.forEach((matchType) => {
        const inline = spilled(`=MATCH(${lookup},${array},${matchType})`);
        heldForms(lookup, array, matchType).forEach((formula) => assert.deepEqual(spilled(formula), inline, formula));
      }),
    );
  });

  it("reads a match type calculated from a parameter as that calculation written in place", () => {
    // MAP's callback answers one value per element, so the lookup is a one-element array.
    [2, -2, 3, 1.5].forEach((value) =>
      ["{10;20;30}", "{30;20;10}"].forEach((array) =>
        assert.equal(answer(`=MAP({1},LAMBDA(z,MATCH({25},${array},${value}*z)))`), answer(`=MATCH({25},${array},${value})`), `${value} ${array}`),
      ),
    );
  });

  it("reads a callback's row, a table, as that table written in place", () => {
    assert.equal(answer("=BYROW({1},LAMBDA(r,MATCH({25},{10;20;30},2*r)))"), answer("=MATCH({25},{10;20;30},2*{1})"));
    assert.equal(answer("=LET(m,{2},MATCH({25},{10;20;30},m))"), answer("=MATCH({25},{10;20;30},{2})"));
  });

  it("keeps a lookup value held as one value a scalar lookup, as written in place", () => {
    assert.equal(answer("=LET(k,25,m,2,MATCH(k,{10;20;30},m))"), "#N/A");
    assert.equal(answer("=MAP({25},LAMBDA(z,MATCH(z,{10;20;30},z/10)))"), "#N/A");
    assert.equal(answer("=LET(k,{25},m,2,MATCH(k,{10;20;30},m))"), 2);
  });

  it("draws an element's drawing match type once, an error it picks included", () => {
    const pair = (formula: string) => withScriptedDraws([0.6, 0.9], () => answer(formula));
    assert.deepEqual(pair("=MAP({1},LAMBDA(z,MATCH({25},{10;20;30},IF(RAND()<0.7,1/0,z))))"), { answer: "#DIV/0!", draws: 1 });
    assert.deepEqual(pair("=MAP({1},LAMBDA(z,SUM(MATCH({25;15},{10;20;30},z*4*RAND()))))"), pair("=SUM(MATCH({25;15},{10;20;30},1*4*RAND()))"));
  });
});

describe("a callback element read as one value", () => {
  it("keeps a bare blank cell handed to a callback as written in place", () => {
    [
      ["=MAP(A11,LAMBDA(z,MATCH({25},{10;20;30},IF(ISBLANK(z),0,2))))", "=MATCH({25},{10;20;30},IF(ISBLANK(A11),0,2))"],
      ["=MAP(A11,LAMBDA(z,SUM(ISNUMBER(z))))", "=SUM(ISNUMBER(A11))"],
      ["=SCAN(0,A11,LAMBDA(a,z,SUM(ISNUMBER(z))))", "=SUM(ISNUMBER(A11))"],
      ["=REDUCE(0,A11,LAMBDA(a,z,SUM(ISNUMBER(z))))", "=SUM(ISNUMBER(A11))"],
      ["=MAP(A11,LAMBDA(x,MAP(x,LAMBDA(z,SUM(ISNUMBER(z))))))", "=SUM(ISNUMBER(A11))"],
      ["=MAP(A11,LAMBDA(x,SCAN(0,x,LAMBDA(a,z,MATCH({25},{10;20;30},IF(ISBLANK(z),0,2))))))", "=MATCH({25},{10;20;30},IF(ISBLANK(A11),0,2))"],
      ["=MAP(A11,LAMBDA(x,REDUCE(0,x,LAMBDA(a,z,SUM(ISNUMBER(z))))))", "=SUM(ISNUMBER(A11))"],
    ].forEach(([element, written]) => assert.equal(answer(element ?? ""), answer(written ?? ""), element));
  });

  it("reads a written table's element as one value under every callback", () => {
    [
      "=SCAN(0,{1},LAMBDA(a,z,MATCH({25},{10;20;30},2*z)))",
      "=REDUCE(0,{1},LAMBDA(a,z,MATCH({25},{10;20;30},2*z)))",
      "=MAP({1},LAMBDA(x,MAP(x,LAMBDA(z,MATCH({25},{10;20;30},2*z)))))",
    ].forEach((formula) => assert.equal(answer(formula), answer("=MATCH({25},{10;20;30},2*1)"), formula));
  });

  it("reads a written table's element as one value whatever text stands beside it", () => {
    assert.deepEqual(answer('=MAP({1,"LET.VALUE("},LAMBDA(z,MATCH({25},{10;20;30},2*z)))'), answer('=MAP({1,"abc"},LAMBDA(z,MATCH({25},{10;20;30},2*z)))'));
    assert.deepEqual(answer('=REDUCE(0,{"LET.VALUE(",1},LAMBDA(a,z,SUM(z>0)))'), answer("=SUM(1>0)"));
  });

  it("reads a held error as its written error literal", () => {
    const triple = (formula: string) => withScriptedDraws([0.6, 0.1, 0.9], () => answer(formula));
    assert.deepEqual(
      triple("=LET(z,NA(),IFERROR(SUM(MATCH({25;15},{10;20;30},z+RAND())),RAND()))"),
      triple("=IFERROR(SUM(MATCH({25;15},{10;20;30},#N/A+RAND())),RAND())"),
    );
  });

  it("reads an element as one value wherever a one-value hold is read, as written in place", () => {
    [
      ["=MAP({0},LAMBDA(z,ROWS(IF(z,{1;2;3},{1;2}))))", "=ROWS(IF(0,{1;2;3},{1;2}))"],
      ["=MAP({0},LAMBDA(z,ROWS(CHOOSE(z+1,{1;2},{1;2;3}))))", "=ROWS(CHOOSE(0+1,{1;2},{1;2;3}))"],
      ["=MAP({0},LAMBDA(z,ROWS(IFERROR(z,{1;2}))))", "=ROWS(IFERROR(0,{1;2}))"],
      ["=MAP({1},LAMBDA(z,SUM(z>0)))", "=SUM(1>0)"],
    ].forEach(([element, written]) => assert.equal(answer(element ?? ""), answer(written ?? ""), element));
  });

  it("draws a held drawing match type once", () => {
    const drawn = withScriptedDraws([0.6], () => answer("=LET(m,4*RAND(),MATCH({25},{10;20;30},m+0))"));
    assert.deepEqual(drawn, { answer: 2, draws: 1 });
  });
});
