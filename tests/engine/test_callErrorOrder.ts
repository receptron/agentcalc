// A call that answers a table-shaped value (LET, LAMBDA, MAP, REDUCE, SCAN, BYROW, MAKEARRAY, INDEX,
// XLOOKUP, …) is evaluated as an array operand; an error it answers takes its place as an error
// written there does, so an error to its left still comes first, as Excel reads left to right.
// The generated check: a formula answers as the same formula with each such call written as the
// one value it answers. Rerun with CALL_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("an error a call answers, with an error to its left", () => {
  it("comes second, for every kind of call that is read as an array operand", () => {
    [
      "LET(x,1,NA())",
      "LET(x,NA(),x)",
      "LET(f,LAMBDA(x,NA()),f(1))",
      "MAP(1,LAMBDA(x,NA()))",
      "REDUCE(0,{1},LAMBDA(a,b,NA()))",
      "SCAN(0,{1},LAMBDA(a,b,NA()))",
      "BYROW({1},LAMBDA(r,NA()))",
      "MAKEARRAY(1,1,LAMBDA(r,c,NA()))",
      "INDEX({1,2},NA())",
      "XLOOKUP(9,{1},{2})",
    ].forEach((call) => {
      assert.equal(formulaValue(`=1/0+${call}`), "#DIV/0!", call);
      assert.equal(formulaValue(`=1/0&${call}`), "#DIV/0!", call);
      assert.equal(formulaValue(`=(1/0)+${call}`), "#DIV/0!", call);
    });
  });

  it("comes first when it is on the left, and text on the left of arithmetic fails first", () => {
    assert.equal(formulaValue("=LET(x,1,NA())+1/0"), "#N/A");
    assert.equal(formulaValue("=NA()+LET(x,1,1/0)"), "#N/A");
    assert.equal(formulaValue('="a"-LET(x,1,NA())'), "#VALUE!");
  });

  it("is still each element's own answer over an array", () => {
    assert.deepEqual(spilledBeside("={1,#N/A}*2", [[""]]), [[2, "#N/A"]]);
    assert.deepEqual(spilledBeside("=1/0+{1,#N/A}", [[""]]), [["#DIV/0!", "#DIV/0!"]]);
    assert.deepEqual(spilledBeside("={1,#N/A}+SQRT(-1)", [[""]]), [["#NUM!", "#N/A"]]);
    assert.deepEqual(spilledBeside("=IFERROR({1,#N/A}*2,0)", [[""]]), [[2, 0]]);
  });
});

const baseSeed = Number(process.env["CALL_ORDER_SEED"] ?? Date.now() % 1_000_000);
// Each call and the one value it answers, written as a formula writes it.
const CALLS: [string, string][] = [
  ["LET(x,1,NA())", "#N/A"],
  ["LET(x,2,x)", "(2)"],
  ["LET(x,1,x/0)", "#DIV/0!"],
  ["MAP(1,LAMBDA(v,v+1))", "(2)"],
  ["INDEX({1,2},2)", "(2)"],
  ["INDEX({1,2},NA())", "#N/A"],
  ["XLOOKUP(9,{1},{2})", "#N/A"],
  ["XLOOKUP(1,{1},{5})", "(5)"],
];
const OTHERS = ["1/0", "NA()", "2", '"a"', '"3"', "A1", "A2", "B1", "SQRT(-1)", "IFERROR(NA(),4)", "(1/0)"];
const OPERATORS = ["+", "-", "*", "/", "&", "=", "<", "^"];
const ROWS: (string | number)[][] = [
  ["=NA()", "x"],
  [3, ""],
];

describe(`calls in operator chains, generated (seed ${baseSeed})`, () => {
  it("answer as the same chain with each call written as its value", () => {
    const random = seededRandom(baseSeed);
    const pickIndex = (length: number): number => Math.floor(random() * length);
    Array.from({ length: 300 }).forEach(() => {
      const operands = Array.from({ length: 2 + pickIndex(2) }, (): [string, string] => {
        if (random() < 0.5) return CALLS[pickIndex(CALLS.length)] ?? ["1", "1"];
        const other = OTHERS[pickIndex(OTHERS.length)] ?? "1";
        return [other, other];
      });
      const operators = operands.map(() => OPERATORS[pickIndex(OPERATORS.length)] ?? "+");
      const chain = (side: 0 | 1): string => operands.map((pair, index) => `${index > 0 ? operators[index] : ""}${pair[side]}`).join("");
      const [asCalls, asValues] = [chain(0), chain(1)];
      assert.equal(valueBelow(ROWS, `=${asCalls}`), valueBelow(ROWS, `=${asValues}`), `seed ${baseSeed}: ${asCalls} vs ${asValues}`);
    });
  });
});
