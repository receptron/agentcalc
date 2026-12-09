// MAKEARRAY's counts are one value each, so an array there answers element by element (recorded:
// `=INDEX(MAKEARRAY({2,2},,LAMBDA(r,c,r)),2)` is 1); and the array a LAMBDA helper hands its LAMBDA, written
// empty, is one blank element, as LET binds a name written empty. Rerun one seed with EMPTY_PLACES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptyValueText } from "../../src/engine/letEmptyValue.ts";
import { BLANK_ELEMENT_CALL } from "../../src/engine/blankElement.ts";
import { answerBeside, formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("emptyValueText", () => {
  it("is the blank element for an argument written empty", () => {
    assert.equal(emptyValueText(""), BLANK_ELEMENT_CALL);
    assert.equal(emptyValueText("   "), BLANK_ELEMENT_CALL);
  });

  it("is null for an argument written, empty text included", () => {
    assert.equal(emptyValueText('""'), null);
    assert.equal(emptyValueText("0"), null);
    assert.equal(emptyValueText("A1"), null);
  });
});

describe("MAKEARRAY with an array count", () => {
  it("answers element by element, each element its table's first cell, as Excel recorded", () => {
    assert.equal(formulaValue("=INDEX(MAKEARRAY({2,2},,LAMBDA(r,c,r)),2)"), 1);
    assert.deepEqual(spilledBeside("=MAKEARRAY({2,3},2,LAMBDA(r,c,r*10+c))", [[0]]), [[11, 11]]);
    assert.deepEqual(spilledBeside("=MAKEARRAY(2,{1;2},LAMBDA(r,c,c))", [[0]]), [[1], [1]]);
  });

  it("answers an element's error where that count is refused", () => {
    assert.deepEqual(spilledBeside("=MAKEARRAY({2,0},1,LAMBDA(r,c,r))", [[0]]), [[1, "#VALUE!"]]);
    assert.deepEqual(spilledBeside('=MAKEARRAY({2,"a"},1,LAMBDA(r,c,r))', [[0]]), [[1, "#VALUE!"]]);
  });

  it("still builds the whole table for counts that are one value", () => {
    assert.deepEqual(spilledBeside("=MAKEARRAY(2,2,LAMBDA(r,c,r*c))", [[0]]), [
      [1, 2],
      [2, 4],
    ]);
    assert.equal(answerBeside([0], "=MAKEARRAY(A2,,LAMBDA(r,c,r))"), "#VALUE!");
  });
});

describe("a LAMBDA helper's array written empty", () => {
  it("hands its LAMBDA one blank element, as LET binds a name written empty", () => {
    assert.equal(formulaValue("=MAP(,LAMBDA(x,x+1))"), 1);
    assert.equal(formulaValue("=MAP(,LAMBDA(x,x))"), 0);
    assert.equal(formulaValue("=MAP(,LAMBDA(x,ISBLANK(x)))"), true);
    assert.equal(formulaValue("=BYROW(,LAMBDA(x,SUM(x)+1))"), 1);
    assert.equal(formulaValue("=BYCOL(,LAMBDA(x,ROWS(x)))"), 1);
    assert.equal(formulaValue("=REDUCE(1,,LAMBDA(a,b,a+b))"), 1);
    assert.equal(formulaValue("=SCAN(1,,LAMBDA(a,b,a&b))"), "1");
    assert.deepEqual(spilledBeside("=MAP({1,2},,LAMBDA(x,y,x+y))", [[0]]), [[1, 2]]);
  });

  it("still reads empty text written there as text", () => {
    assert.equal(formulaValue('=MAP("",LAMBDA(x,x+1))'), "#VALUE!");
    assert.equal(formulaValue('=MAP("",LAMBDA(x,ISBLANK(x)))'), false);
  });

  it("leaves a LAMBDA or table place written empty refused", () => {
    assert.equal(formulaValue("=BYROW(1,)"), "#VALUE!");
    assert.equal(formulaValue("=MAP(1,)"), "#VALUE!");
    assert.equal(formulaValue("=MMULT(1,)"), "#VALUE!");
  });

  it("leaves a wrong count of paired places refused, as written in full", () => {
    assert.equal(formulaValue("=SUMIFS(1,,1,1)"), "#ERROR!");
    assert.equal(formulaValue("=SUMIFS(1,0,1,1)"), "#ERROR!");
  });
});

const baseSeed = Number(process.env["EMPTY_PLACES_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 120;
const BODIES = ["x", "x+1", "x*2", "ISBLANK(x)", "ISNUMBER(x)", 'x&"a"', "LEN(x)", "IF(x,1,2)", "N(x)", "TYPE(x)"];
const MAX_COUNT = 3;

describe(`generated (seed ${baseSeed})`, () => {
  it("reads MAP's array written empty as LET reads a name bound empty", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const body = pick(random, BODIES);
      assert.deepEqual(formulaValue(`=MAP(,LAMBDA(x,${body}))`), formulaValue(`=LET(x,,${body})`), `seed ${baseSeed}: ${body}`);
    });
  });

  it("answers each element of an array count as MAKEARRAY with that count answers in its first cell", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const counts = [0, 1].map(() => Math.floor(random() * (MAX_COUNT + 1)));
      const other = 1 + Math.floor(random() * MAX_COUNT);
      const body = pick(random, ["r", "c", "r*10+c"]);
      const lifted = spilledBeside(`=MAKEARRAY({${counts.join(",")}},${other},LAMBDA(r,c,${body}))`, [[0]]);
      const each = counts.map((count) => formulaValue(`=INDEX(MAKEARRAY(${count},${other},LAMBDA(r,c,${body})),1,1)`));
      assert.deepEqual(lifted, [each], `seed ${baseSeed}: {${counts.join(",")}},${other},${body}`);
    });
  });
});
