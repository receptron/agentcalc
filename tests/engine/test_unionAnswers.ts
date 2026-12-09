// A union of references where it is not read area by area answers as Excel does, and a union a call
// answers (LET, IF, CHOOSE) is read area by area like one written out.
// The generated check: a reader given IF(c, union, other) answers as given the branch c picks.
// Rerun with UNION_ANSWER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { chosenAnswer, unionAnsweredBy } from "../../src/engine/unionCalls.ts";
import { spreadUnionArguments } from "../../src/engine/unionArguments.ts";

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

const table = (): boolean[][] => [[true], [false]];

describe("a call that may answer a union", () => {
  it("is written as the argument it chose, so its condition is evaluated once", () => {
    const asked: string[] = [];
    const evaluate = (text: string): boolean => {
      asked.push(text);
      return false;
    };
    const answer = (call: string): string | null => chosenAnswer(call, evaluate);
    assert.equal(spreadUnionArguments("SUM(IF(RAND()<0.2,(A1,B1),A2))", answer), "SUM(A2)");
    assert.deepEqual(asked, ["RAND()<0.2"]);
  });

  it("is left to itself when an array decides it, a branch is left out or written empty, or the condition fails", () => {
    assert.equal(chosenAnswer("IF(A1:A2>0,(A1,B1),A3)", table), null);
    assert.equal(
      chosenAnswer("IF(c,(A1,B1))", () => false),
      null,
    );
    assert.equal(
      chosenAnswer("IF(c,,(A1,B1))", () => true),
      null,
    );
    assert.equal(
      chosenAnswer("CHOOSE(0,(A1,B1))", () => 0),
      null,
    );
  });

  it("goes through LET only to a union, as a LET name stands for a value computed once", () => {
    assert.equal(
      chosenAnswer("LET(x,(A1,B1),x)", () => true),
      "((A1,B1))",
    );
    assert.equal(
      chosenAnswer("LET(x,RAND(),IF(TRUE,(x+x),(A1,B1)))", () => true),
      null,
    );
  });
});

describe("a union a call answers, given to a function that does not read its areas", () => {
  it("is read as that function reads a union written out", () => {
    assert.equal(valueBelow(ROWS, "=COLUMNS(IF(TRUE,(A1,B1),A2))"), "#REF!");
    assert.equal(valueBelow(ROWS, "=ROWS(LET(x,(A1,B1),x))"), "#REF!");
    assert.equal(valueBelow(ROWS, "=ROWS(IF(FALSE,(A1,B1),A2))"), 1);
    assert.equal(valueBelow(ROWS, "=AREAS(IF(TRUE,(A1,B1),A2))"), 2);
    assert.equal(valueBelow(ROWS, "=INDEX(IF(TRUE,(A1:A3,B1:B3)),1,1,2)"), 10);
    assert.equal(valueBelow(ROWS, "=LEN(IF(TRUE,(A1,B1)))"), "#VALUE!");
  });
});

describe("a union a call answers", () => {
  it("is read area by area by a reader, as one written out", () => {
    assert.equal(valueBelow(ROWS, "=COUNT(LET(x,(A1,B1),x))"), 2);
    assert.equal(valueBelow(ROWS, "=SUM(IF(TRUE,(A1,B1)))"), 11);
    assert.equal(valueBelow(ROWS, "=SUM(IF(A1>5,(A1,B1),(A2,B2)))"), 22);
    assert.equal(valueBelow(ROWS, "=SUM(CHOOSE(2,A1,(A1,B1)))"), 11);
    assert.equal(valueBelow(ROWS, '=SUM(CHOOSE("2",A1,(A1,B1)))'), 11);
    assert.equal(valueBelow(ROWS, "=SUM(CHOOSE(TRUE,(A1,B1)))"), 11);
    assert.equal(valueBelow(ROWS, '=COUNT(CHOOSE(A2&"",(A1,B1),(A2,B2)))'), 2);
  });

  it("through a LET name bound to text, as with the text written in place", () => {
    assert.equal(valueBelow(ROWS, '=SUM(LET(i,"1",CHOOSE(i,(A1,B1),A2)))'), 11);
    assert.equal(valueBelow(ROWS, '=SUM(LET(i,"a",SWITCH(i,"a",(A1,B1),A2)))'), 11);
    assert.equal(valueBelow(ROWS, '=SUM(LET(i,"a""b",SWITCH(i,"a""b",(A1,B1),A2)))'), 11);
    assert.equal(valueBelow(ROWS, '=SUM(LET(i,"a,b",IF(i="a,b",(A1,B1),A2)))'), 11);
    assert.equal(valueBelow(ROWS, '=SUM(LET(i,"x\\y",IF(i="x\\y",(A1,B1),A2)))'), 11);
    assert.equal(valueBelow(ROWS, '=SUM(LET(i,"a"&CHAR(10)&"b",IF(LEN(i)=3,(A1,B1),A2)))'), 11);
    assert.equal(valueBelow(ROWS, '=SUM(LET(i,"i",IF(i="i",(A1,B1),A2)))'), 11);
    assert.equal(valueBelow(ROWS, "=SUM(LET(x,(A1,B1),y,(A2,B2),IF(A1=1,y,x)))"), 22);
    assert.equal(valueBelow(ROWS, "=SUM(IFS(FALSE,(A1,B1),TRUE,(A2,B2)))"), 22);
    assert.equal(valueBelow(ROWS, "=SUM(SWITCH(2,1,(A1,B1),2,(A2,B2)))"), 22);
    assert.equal(valueBelow(ROWS, "=SUM(SWITCH(9,1,(A1,B1),(A3,B3)))"), 33);
    assert.equal(valueBelow(ROWS, "=SUM(LET(f,LAMBDA(x,x),f((A1,B1))))"), 11);
    assert.equal(valueBelow(ROWS, "=SUM((IF(TRUE,(A1,B1),A2)))"), 11);
    assert.equal(valueBelow(ROWS, "=SUM(LET(x,RAND(),IF(x=x,(A1,B1),A2)))"), 11);
    ["IF(TRUE,(A1,B1),A2)", "CHOOSE(1,(A1,B1),A2)", "IFS(TRUE,(A1,B1))", "SWITCH(1,1,(A1,B1),2,A2)"].forEach((call) => {
      assert.equal(valueBelow(ROWS, `=SUM(LET(x,${call},x))`), 11, call);
      assert.equal(valueBelow(ROWS, `=LET(x,${call},SUM(x))`), 11, call);
    });
    assert.equal(valueBelow(ROWS, "=LET(x,IF(FALSE,(A1,B1),A2),SUM(x))"), 2);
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

const baseSeed = Number(process.env["UNION_ANSWER_SEED"] ?? Date.now() % 1_000_000);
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

describe(`formulas without a union, generated (seed ${baseSeed})`, () => {
  it("are left exactly as written, and no call in them is asked", () => {
    const random = seededRandom(baseSeed);
    const pick = (items: string[]): string => items[Math.floor(random() * items.length)] ?? "";
    const leaf = (): string => pick(["A1", "(A1+1)", "(B1:B3)", "A1:A3", "{1,2}", '"(A1,B1)"', "(A1:A3>1)"]);
    const call = (depth: number): string =>
      depth > 2 || random() < 0.35
        ? leaf()
        : `${pick(["IF", "IFS", "CHOOSE", "SWITCH", "LET"])}(${pick(["A2", "TRUE", "v"])},${call(depth + 1)},${call(depth + 1)})`;
    const askedFor: string[] = [];
    const answer = (asked: string): string | null => {
      askedFor.push(asked);
      return null;
    };
    Array.from({ length: 300 }).forEach(() => {
      const formula = `${pick(["SUM", "COUNT", "MAX", "ROWS", "INDEX", "ROUND", "LEN"])}(${call(0)},${call(0)})`;
      assert.equal(spreadUnionArguments(formula, answer), formula, `seed ${baseSeed}: ${formula}`);
    });
    assert.deepEqual(askedFor, []);
  });
});
