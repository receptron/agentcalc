// A union of references where it is not read area by area answers as Excel does, and a union a call
// answers (LET, IF, CHOOSE) is read area by area like one written out.
// The generated check: a reader given IF(c, union, other) answers as given the branch c picks.
// Rerun with UNION_ANSWER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { unionAnsweredBy } from "../../src/engine/unionCalls.ts";

const ROWS = [
  [1, 10],
  [2, 20],
  [3, 30],
];

describe("a union where nothing reads its areas", () => {
  it("has no one size: ROWS and COLUMNS are #REF!", () => {
    assert.equal(valueBelow(ROWS, "=ROWS((A1:A2,B1))"), "#REF!");
    assert.equal(valueBelow(ROWS, "=COLUMNS((A1:A2,B1))"), "#REF!");
    assert.equal(valueBelow(ROWS, "=ROWS(A1:A3)"), 3);
  });

  it("is #VALUE! as a value: a cell's whole formula, SUMPRODUCT, a text function", () => {
    assert.equal(valueBelow(ROWS, "=(A1,B1)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=((A1:A2,B1))"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=LET(x,(A1,B1),x)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=SUMPRODUCT((A1:A2,B1))"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=LEN((A1,B1))"), "#VALUE!");
  });

  it("leaves what does read a union as it was", () => {
    assert.equal(valueBelow(ROWS, "=SUM((A1,B1))"), 11);
    assert.equal(valueBelow(ROWS, "=AREAS((A1,B1))"), 2);
    assert.equal(valueBelow(ROWS, "=INDEX((A1,B1),1,1,2)"), 10);
  });
});

describe("a union a call answers", () => {
  it("is read area by area by a reader, as one written out", () => {
    assert.equal(valueBelow(ROWS, "=COUNT(LET(x,(A1,B1),x))"), 2);
    assert.equal(valueBelow(ROWS, "=SUM(IF(TRUE,(A1,B1)))"), 11);
    assert.equal(valueBelow(ROWS, "=SUM(IF(A1>5,(A1,B1),(A2,B2)))"), 22);
    assert.equal(valueBelow(ROWS, "=SUM(CHOOSE(2,A1,(A1,B1)))"), 11);
    assert.equal(valueBelow(ROWS, "=SUM(LET(x,(A1,B1),y,(A2,B2),IF(A1=1,y,x)))"), 22);
    assert.equal(valueBelow(ROWS, "=SUM(IFS(FALSE,(A1,B1),TRUE,(A2,B2)))"), 22);
    assert.equal(valueBelow(ROWS, "=SUM(SWITCH(2,1,(A1,B1),2,(A2,B2)))"), 22);
    assert.equal(valueBelow(ROWS, "=SUM(SWITCH(9,1,(A1,B1),(A3,B3)))"), 33);
    assert.equal(valueBelow(ROWS, "=SUM(LET(f,LAMBDA(x,x),f((A1,B1))))"), 11);
    assert.equal(valueBelow(ROWS, "=SUM((IF(TRUE,(A1,B1),A2)))"), 11);
  });

  it("is not read when the call answers something else, fails, or is part of an expression", () => {
    assert.equal(valueBelow(ROWS, "=SUM(IF(FALSE,(A1,B1),A3))"), 3);
    assert.equal(valueBelow(ROWS, "=SUM(IF(NA(),(A1,B1)))"), "#N/A");
    assert.equal(valueBelow(ROWS, "=SUM(IF(TRUE,(A1,B1))+1)"), "#VALUE!");
  });

  it("is found through the call without evaluating anything but its condition or index", () => {
    const asked: string[] = [];
    const evaluate = (text: string): boolean => {
      asked.push(text);
      return true;
    };
    assert.equal(unionAnsweredBy("IF(A9>0,(A1,B1),C1)", evaluate), "(A1,B1)");
    assert.deepEqual(asked, ["A9>0"]);
    assert.equal(unionAnsweredBy("LET(x,(A1,B1),x)", evaluate), "((A1,B1))");
    assert.equal(unionAnsweredBy("IF(TRUE,A1)", evaluate), null);
    assert.equal(unionAnsweredBy("SUM((A1,B1))", evaluate), null);
  });

  it("evaluates IFS conditions and SWITCH cases only up to the one that decides", () => {
    const asked: string[] = [];
    const evaluate = (text: string): boolean | number => {
      asked.push(text);
      return text === "c2" ? true : text === "k" ? 2 : text.startsWith("c") ? false : Number(text);
    };
    assert.equal(unionAnsweredBy("IFS(c1,A1,c2,(A1,B1),c3,A2)", evaluate), "(A1,B1)");
    assert.equal(unionAnsweredBy("SWITCH(k,1,A1,2,(A1,B1),3,A2)", evaluate), "(A1,B1)");
    assert.deepEqual(asked, ["c1", "c2", "k", "1", "2"]);
  });
});

const baseSeed = Number(process.env.UNION_ANSWER_SEED ?? Date.now() % 1_000_000);
const READERS = ["SUM", "COUNT", "MAX", "MIN", "PRODUCT"];
const AREAS = ["A1", "B2", "A1:A3", "B1:B2", "A2:B3"];

describe(`unions answered by IF, generated (seed ${baseSeed})`, () => {
  it("a reader over IF answers as over the branch the condition picks", () => {
    const random = seededRandom(baseSeed);
    const pick = (items: string[]): string => items[Math.floor(random() * items.length)] ?? "";
    Array.from({ length: 40 }).forEach(() => {
      const [union, other] = [`(${pick(AREAS)},${pick(AREAS)})`, `(${pick(AREAS)},${pick(AREAS)})`];
      const [reader, condition] = [pick(READERS), random() < 0.5];
      const formula = `=${reader}(IF(${condition ? "A1=1" : "A1=2"},${union},${other}))`;
      const expected = valueBelow(ROWS, `=${reader}(${(condition ? union : other).slice(1, -1)})`);
      assert.equal(valueBelow(ROWS, formula), expected, `seed ${baseSeed}: ${formula}`);
    });
  });
});
