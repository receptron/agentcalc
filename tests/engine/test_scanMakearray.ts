// SCAN and MAKEARRAY: Microsoft's examples, the argument rules, and properties that hold for any
// data. Generated cases print their seed; rerun one with SCAN_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const COLUMN = [[1], [2], [3]];

describe("SCAN", () => {
  it("answers the accumulator after each element, in the array's shape", () => {
    assert.deepEqual(spilledBeside("=SCAN(0,A1:A3,LAMBDA(a,b,a+b))", COLUMN), [[1], [3], [6]]);
    assert.deepEqual(spilledBeside("=SCAN(0,{1,2;3,4},LAMBDA(a,b,a*10+b))", [[""]]), [
      [1, 12],
      [123, 1234],
    ]);
    assert.deepEqual(spilledBeside('=SCAN("",{"a","b","c"},LAMBDA(t,x,t&x))', [[""]]), [["a", "ab", "abc"]]);
  });

  it("starts from 0 when the initial value is left out, as REDUCE does", () => {
    assert.deepEqual(spilledBeside("=SCAN(,A1:A3,LAMBDA(a,b,a+b))", COLUMN), [[1], [3], [6]]);
  });

  it("gives #CALC! for a step that is a table, an error element's error, and #VALUE! for a wrong LAMBDA", () => {
    assert.deepEqual(spilledBeside("=SCAN(0,A1:A3,LAMBDA(a,b,{1,2}))", COLUMN), [["#CALC!"], ["#CALC!"], ["#CALC!"]]);
    assert.deepEqual(spilledBeside("=SCAN(0,A1:A3,LAMBDA(a,b,a+b))", [[1], ["x"], [3]]), [[1], ["#VALUE!"], ["#VALUE!"]]);
    assert.equal(valueBelow(COLUMN, "=SCAN(0,A1:A3,LAMBDA(a,a))"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=SCAN(0,A1:A3,5)"), "#VALUE!");
  });

  it("is read by a function that takes a table", () => {
    assert.equal(valueBelow(COLUMN, "=SUM(SCAN(0,A1:A3,LAMBDA(a,b,a+b)))"), 10);
  });
});

describe("MAKEARRAY", () => {
  it("answers the LAMBDA at each position, counted from 1", () => {
    assert.deepEqual(spilledBeside("=MAKEARRAY(2,3,LAMBDA(row,col,row*col))", [[""]]), [
      [1, 2, 3],
      [2, 4, 6],
    ]);
    assert.deepEqual(spilledBeside("=LET(f,LAMBDA(i,j,i-j),MAKEARRAY(2,2,f))", [[""]]), [
      [0, -1],
      [1, 0],
    ]);
    assert.equal(formulaValue("=SUM(MAKEARRAY(3,3,LAMBDA(i,j,i*j)))"), 36);
  });

  it("truncates its sizes, and refuses one below 1 or one that is not a number", () => {
    assert.deepEqual(spilledBeside("=MAKEARRAY(2.9,1.2,LAMBDA(i,j,i+j))", [[""]]), [[2], [3]]);
    ["=MAKEARRAY(0,3,LAMBDA(i,j,i))", "=MAKEARRAY(2,-1,LAMBDA(i,j,i))", '=MAKEARRAY("a",1,LAMBDA(i,j,i))', "=MAKEARRAY(2000000,1,LAMBDA(i,j,i))"].forEach(
      (formula) => assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
    assert.equal(formulaValue("=MAKEARRAY(1/0,1,LAMBDA(i,j,i))"), "#DIV/0!");
  });

  it("gives #CALC! for a cell whose answer is a table, and #VALUE! for a wrong LAMBDA", () => {
    assert.equal(formulaValue("=MAKEARRAY(1,1,LAMBDA(i,j,{1,2}))"), "#CALC!");
    assert.equal(formulaValue("=MAKEARRAY(2,2,LAMBDA(i,i))"), "#VALUE!");
  });
});

const baseSeed = Number(process.env["SCAN_SEED"] ?? Date.now() % 1_000_000);
const CASES = 40;

describe(`for generated data (seed ${baseSeed})`, () => {
  it("SCAN's steps are the running sums, and its last step is REDUCE's answer", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const values = Array.from({ length: 1 + Math.floor(random() * 5) }, () => Math.round(random() * 20) - 10);
      const rows: StoredCellValue[][] = values.map((value) => [value]);
      const range = `A1:A${values.length}`;
      const sums = values.map((_, index) => values.slice(0, index + 1).reduce((total, value) => total + value, 0));
      assert.deepEqual(
        spilledBeside(`=SCAN(0,${range},LAMBDA(a,b,a+b))`, rows),
        sums.map((sum) => [sum]),
        `seed ${baseSeed}: ${JSON.stringify(values)}`,
      );
      assert.equal(valueBelow(rows, `=INDEX(SCAN(0,${range},LAMBDA(a,b,a*2-b)),${values.length})`), valueBelow(rows, `=REDUCE(0,${range},LAMBDA(a,b,a*2-b))`));
    });
  });

  it("MAKEARRAY is the table its LAMBDA describes", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const [rows, columns] = [1 + Math.floor(random() * 4), 1 + Math.floor(random() * 4)];
      const expected = Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_cell, col) => (row + 1) * 10 + col + 1));
      assert.deepEqual(spilledBeside(`=MAKEARRAY(${rows},${columns},LAMBDA(i,j,i*10+j))`, [[""]]), expected, `seed ${baseSeed}: ${rows}x${columns}`);
    });
  });
});
