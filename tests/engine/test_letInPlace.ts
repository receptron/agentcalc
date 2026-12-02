// A LET call reads as its calculation written in its place (#460): an empty cell it answers is empty
// where emptiness is read, and an aggregate reads a value it answers as one written there.
// The generated check: a LET over e answers as its calculation with e written in. Rerun with
// LET_IN_PLACE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

// A1 holds a number, B1 nothing, C1 text; A2:C2 numbers. Each formula is written in A3.
const ROWS = [
  [5, "", "t"],
  [10, 20, 30],
];
const below = (formula: string) => valueBelow(ROWS, formula);

describe("an empty cell a LET answers", () => {
  it("joins and compares as empty", () => {
    assert.equal(below('=LET(x,B1,x)&"!"'), "!");
    assert.equal(below('=LET(x,B1,x)=""'), true);
    assert.equal(below('=LET(x,B1,y,x,y)&"!"'), "!");
    assert.equal(below('=LET(x,B1,IF(TRUE,x))&"!"'), "!");
    assert.equal(below('=LET(x,IF(TRUE,B1),x)&"!"'), "!");
  });

  it("through a LAMBDA bound to a name", () => {
    assert.equal(below('=LET(f,LAMBDA(y,y),f(B1))&"!"'), "!");
  });

  it("is read as empty by the functions that tell empty from 0", () => {
    assert.equal(below("=LEN(LET(x,B1,x))"), 0);
    assert.equal(below("=ISBLANK(LET(x,B1,x))"), true);
    assert.equal(below("=ISBLANK(IF(TRUE,LET(x,B1,x)))"), true);
  });

  it("in a range it answers, element by element", () => {
    assert.deepEqual(spilledBeside('=LET(x,A1:C1,x)&"!"', ROWS), spilledBeside('=A1:C1&"!"', ROWS));
    assert.deepEqual(spilledBeside("=ISBLANK(LET(x,A1:C1,LET(z,x,z)))", ROWS), [[false, true, false]]);
  });

  it("still shows 0 as a cell's whole formula, as in Excel", () => {
    assert.equal(below("=LET(x,B1,x)"), 0);
  });
});

describe("an aggregate over a LET", () => {
  it("reads a value it answers as written there", () => {
    assert.equal(below("=SUM(LET(x,TRUE,x))"), 1);
    assert.equal(below("=SUM(LET(x,CHOOSE(2,A2:C2,TRUE),x))"), 1);
    assert.equal(below("=SUM(LET(f,LAMBDA(y,y),f(TRUE)))"), 1);
    assert.equal(below("=AND(LET(x,FALSE,x),TRUE)"), false);
    assert.equal(below('=SUM(LET(x,"x",x))'), below('=SUM("x")'));
    assert.equal(below('=SUM(LET(x,IFERROR(1/0,"x"),x))'), below('=SUM(IFERROR(1/0,"x"))'));
    assert.equal(below('=AND(LET(x,IFERROR(1/0,"x"),x),TRUE)'), below('=AND(IFERROR(1/0,"x"),TRUE)'));
  });

  it("reads a reference it answers as the reference", () => {
    assert.equal(below("=SUM(LET(x,A2:C2,x))"), 60);
    assert.equal(below("=COUNT(LET(x,B1,x),7)"), 1);
    assert.equal(below("=COUNT(LET(x,IF(TRUE,C1),x),7)"), 1);
  });

  it("reads a table it calculates as a range", () => {
    assert.equal(below("=SUM(LET(x,A2:C2,x*2))"), 120);
    assert.equal(below('=COUNT(LET(x,{1,"2",TRUE},x))'), 1);
    assert.equal(below("=SUM(LET(x,{TRUE},x))"), 0);
    assert.equal(below("=SUM(LET(x,{TRUE},y,x,y))"), 0);
  });
});

describe("left as before", () => {
  it("a LET holding a call that may answer anew", () => {
    assert.equal(below('=LET(n,RAND(),x,B1,x)&"!"'), "0!");
    assert.equal(below("=SUM(LET(n,RAND(),x,TRUE,x))"), 0);
  });

  it("a malformed LET answers its error", () => {
    assert.equal(below('=LET(x,B1)&"!"'), below("=LET(x,B1)"));
    assert.equal(below('=LET(LET.VALUE,B1,LET.VALUE)&"!"'), below("=LET(LET.VALUE,B1,LET.VALUE)"));
  });
});

const baseSeed = Number(process.env["LET_IN_PLACE_SEED"] ?? Date.now() % 1_000_000);
const CELL_VALUES = [5, 0, "", "t", "3", "=TRUE", "=1/0", '=""'];
const EXPRESSIONS = [
  "A1",
  "B1",
  "C1",
  "$B$1",
  "A1:C1",
  "A2:C2",
  "TRUE",
  "FALSE",
  "4",
  "IF(TRUE,B1)",
  "IF(FALSE,A2:C2,C1)",
  "CHOOSE(2,A2:C2,TRUE)",
  "SWITCH(1,1,B1,0)",
  "{TRUE}",
  '{"3",4}',
];
// Each LET form, and its calculation written in place.
const LETS = [
  { form: "LET(x,#,x)", inPlace: "#" },
  { form: "LET(x,#,y,x,y)", inPlace: "#" },
  { form: "LET(u,5,x,#,x)", inPlace: "#" },
  { form: "LET(f,LAMBDA(y,y),f(#))", inPlace: "#" },
  { form: "LET(x,#,LET(z,x,z))", inPlace: "#" },
  { form: "LET(x,#,IF(TRUE,x))", inPlace: "IF(TRUE,#)" },
];
const READERS = ["SUM(#)", "COUNT(#)", "AVERAGE(#,1)", "MAX(#,-9)", "PRODUCT(#,2)", "AND(#,TRUE)", "OR(#,FALSE)", '#&"!"', "LEN(#)", "ISBLANK(#)", '#=""'];

describe(`a LET answers as its calculation written in its place (seed ${baseSeed})`, () => {
  it("for generated cells, expressions and readers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const rows = [
        [pick(random, CELL_VALUES), pick(random, CELL_VALUES), pick(random, CELL_VALUES)],
        [10, 20, 30],
      ];
      const [expression, { form, inPlace }, reader] = [pick(random, EXPRESSIONS), pick(random, LETS), pick(random, READERS)];
      const throughLet = `=${reader.replace("#", form.replace("#", expression))}`;
      const written = `=${reader.replace("#", inPlace.replace("#", expression))}`;
      assert.deepEqual(valueBelow(rows, throughLet), valueBelow(rows, written), `seed ${baseSeed}: ${throughLet} over ${JSON.stringify(rows)}`);
    });
  });
});
