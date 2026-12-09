// IFS reads each condition as IF does: an error there is IFS's answer, text that is no logical value is
// #VALUE!, and the conditions after the first that holds are not read.
// The generated check: IFS(c1, v1, c2, v2, …) answers as IF(c1, v1, IF(c2, v2, …NA())).
// Rerun with IFS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("an IFS condition", () => {
  it("that is an error is IFS's answer, as in IF", () => {
    assert.equal(formulaValue("=IFS(NA(),1)"), "#N/A");
    assert.equal(formulaValue("=IFS(FALSE,1,1/0,2)"), "#DIV/0!");
    assert.equal(valueBelow([["=NA()"], [1]], "=IFS(A1,1,A2,2)"), "#N/A");
  });

  it("is not read after one that holds", () => {
    assert.equal(formulaValue("=IFS(TRUE,1,NA(),2)"), 1);
  });

  it("that is text is #VALUE!; a number or logical value reads as IF reads it", () => {
    assert.equal(formulaValue('=IFS("x",1)'), "#VALUE!");
    assert.equal(formulaValue('=IFS(0,"a",2,"b")'), "b");
    assert.equal(formulaValue('=IFS("TRUE","t")'), "t");
  });

  it("can be any formula IF reads", () => {
    assert.equal(valueBelow([[1], [2]], '=IFS(AND(A1>0,A2>0),"both")'), "both");
    assert.equal(formulaValue("=IFS(FALSE,1)"), "#N/A");
  });
});

describe("IFS answering a table, as IF does", () => {
  const COLUMNS: (string | number)[][] = [
    [1, 10],
    [0, 20],
    [3, 30],
  ];

  it("answers a chosen table whole, which spills", () => {
    assert.deepEqual(spilledBeside("=IFS(TRUE,A1:A2)", COLUMNS), [[1], [0]]);
    assert.deepEqual(spilledBeside("=IFS(TRUE,SORT(A1:A3))", COLUMNS), [[0], [1], [3]]);
    assert.equal(valueBelow(COLUMNS, "=SUM(IFS(TRUE,A1:A3))"), 4);
  });

  it("goes element by element over an array first condition, as IF does", () => {
    assert.deepEqual(spilledBeside("=IFS(A1:A3>0,B1:B3)", COLUMNS), [[10], ["#N/A"], [30]]);
    assert.deepEqual(spilledBeside('=IFS(A1:A3>0,"p",TRUE,"n")', COLUMNS), [["p"], ["n"], ["p"]]);
  });
});

const baseSeed = Number(process.env["IFS_SEED"] ?? Date.now() % 1_000_000);
const CONDITIONS = ["A1>1", "A1=1", 'B1="x"', "TRUE", "FALSE", "1", "0", "A1", "A3", "NA()", "1/0", '"x"', "AND(A1>0,A2>0)", "ISNUMBER(B1)", "C1"];
const VALUES = ["1", '"y"', "A2", "SUM(A1:A2)", "B1", "A1*2"];
const ROWS: (string | number)[][] = [
  [1, "x", ""],
  [2, "B2", ""],
  [0, "", ""],
];

describe(`IFS as nested IF, generated (seed ${baseSeed})`, () => {
  it("answers as IF(c1, v1, IF(c2, v2, … NA()))", () => {
    const random = seededRandom(baseSeed);
    const pick = (items: string[]): string => items[Math.floor(random() * items.length)] ?? "";
    Array.from({ length: 300 }).forEach(() => {
      const pairs = Array.from({ length: 1 + Math.floor(random() * 3) }, () => [pick(CONDITIONS), pick(VALUES)]);
      const ifs = `=IFS(${pairs.map(([condition, value]) => `${condition},${value}`).join(",")})`;
      const nested = pairs.reduceRight((inner, [condition, value]) => `IF(${condition},${value},${inner})`, "NA()");
      assert.equal(valueBelow(ROWS, ifs), valueBelow(ROWS, `=${nested}`), `seed ${baseSeed}: ${ifs}`);
    });
  });
});
