// A function that takes one value in each argument, given an array there (#291): evaluated element by
// element, as Excel does, where it was #VALUE! or answered only its first element.
// The generated check: each element of `F(range)` is `F(that cell)`. Rerun with ELEMENTWISE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { argumentArrayOperands } from "../../src/engine/arrayExpression.ts";
import { answersChosenArgument, CALL_NAMES, functionRegistry, isElementwise } from "../../src/engine/registry.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** Column B of the rows after `formula`, written in B1 beside `rows` in column A, spills: one value a row. */
function spilledColumn(formula: string, rows: CellValue[][]): CellValue[] {
  const data = rows.map((row, index) => [{ v: row[0] ?? "" }, { v: index === 0 ? formula : "" }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return rows.map((_, index) => sheet?.data[index]?.[1] ?? "");
}

const ROWS = [
  [1, 10, "a"],
  [0, 20, "Bc"],
  [2, 30, ""],
];

describe("argumentArrayOperands", () => {
  it("finds ranges, array constants and table answers in a call's arguments, at their places", () => {
    const call = 'IF(A1:A3>0,{1,2},"x,y")';
    const found = argumentArrayOperands(call, CALL_NAMES).map(({ kind, start, end }) => [kind, call.slice(start, end)]);
    assert.deepEqual(found, [
      ["range", "A1:A3"],
      ["constant", "{1,2}"],
    ]);
  });

  it("leaves a range a nested call reads itself, and a string that looks like one", () => {
    assert.deepEqual(argumentArrayOperands('IF(SUM(A1:A3)>0,"A1:A3",1)', CALL_NAMES), []);
    assert.deepEqual(argumentArrayOperands("ABS(1)", CALL_NAMES), []);
  });
});

describe("element by element", () => {
  it("IF over a condition, its values, and a left-out value_if_false", () => {
    assert.deepEqual(spilledBeside('=IF(A1:A3>0,"Y","N")', ROWS), [["Y"], ["N"], ["Y"]]);
    assert.deepEqual(spilledBeside("=IF(A1:A3>0,B1:B3,0)", ROWS), [[10], [0], [30]]);
    assert.deepEqual(spilledBeside('=IF(A1:A3>0,"Y")', ROWS), [["Y"], [false], ["Y"]]);
    assert.deepEqual(spilledBeside('=IF({TRUE,FALSE},"Y","N")', [[""]]), [["Y", "N"]]);
  });

  it("IFS over an array condition in any pair (#444)", () => {
    assert.deepEqual(spilledBeside("=IFS(FALSE,1,A1:A3>0,2)", ROWS), [[2], ["#N/A"], [2]]);
    assert.deepEqual(spilledBeside('=IFS(A1:A3>1,"big",A1:A3>0,"pos")', ROWS), [["pos"], ["#N/A"], ["big"]]);
    assert.deepEqual(spilledBeside("=IFS(TRUE,1,A1:A3>0,2)", ROWS), [[1], [1], [1]]);
    assert.deepEqual(spilledBeside("=IFS(FALSE,1,{TRUE,FALSE},2)", [[""]]), [[2, "#N/A"]]);
    assert.equal(valueBelow(ROWS, "=SUM(IFS(A1:A3=0,0,TRUE,B1:B3))"), 40);
    assert.deepEqual(spilledBeside("=IFS(FALSE,1,IFS(A1:A3>0,TRUE,TRUE,FALSE),2)", ROWS), [[2], ["#N/A"], [2]]);
  });

  it("IFS answers an error element only where a pair reaches it", () => {
    assert.deepEqual(spilledBeside("=IFS(FALSE,1,A1:A3>0,{1;#N/A;3})", ROWS), [[1], ["#N/A"], [3]]);
    assert.deepEqual(spilledBeside("=IFS(FALSE,1,{TRUE;#N/A;FALSE},2)", [[""]]), [[2], ["#N/A"], ["#N/A"]]);
  });

  it("CHOOSE over an array index, and the left lookup it builds (#450)", () => {
    assert.deepEqual(spilledBeside('=CHOOSE(A1:A3+1,"a","b","c")', ROWS), [["b"], ["a"], ["c"]]);
    assert.deepEqual(spilledBeside('=CHOOSE({1,2},"a","b")', [[""]]), [["a", "b"]]);
    assert.deepEqual(spilledBeside("=CHOOSE({1,2},B1:B3,A1:A3)", ROWS), [
      [10, 1],
      [20, 0],
      [30, 2],
    ]);
    assert.equal(valueBelow(ROWS, "=VLOOKUP(20,CHOOSE({1,2},B1:B3,C1:C3),2,FALSE)"), "Bc");
    assert.deepEqual(spilledBeside('=CHOOSE(A1:A3,"p","q")', ROWS), [["p"], ["#VALUE!"], ["q"]]);
  });

  it("SWITCH over an array expression or case value, never over its default (#450)", () => {
    assert.deepEqual(spilledBeside('=SWITCH(A1:A3,1,"one","x")', ROWS), [["one"], ["x"], ["x"]]);
    assert.deepEqual(spilledBeside('=SWITCH(1,A1:A3,"m","x")', ROWS), [["m"], ["x"], ["x"]]);
    assert.deepEqual(spilledBeside('=SWITCH(C1:C3,"bc",B1:B3,"none")', ROWS), [["none"], [20], ["none"]]);
    assert.deepEqual(spilledBeside('=SWITCH(1,1,"a",B1:B3)', ROWS), [["a"]]);
  });

  it("CHOOSE and SWITCH answer a chosen table whole when they decide by one value (#450)", () => {
    assert.deepEqual(spilledBeside("=CHOOSE(2,1,B1:B3)", ROWS), [[10], [20], [30]]);
    assert.deepEqual(spilledBeside('=SWITCH(5,1,"a",B1:B3)', ROWS), [[10], [20], [30]]);
    assert.equal(valueBelow(ROWS, "=SUM(CHOOSE(2,1,B1:B3))"), 60);
    assert.equal(valueBelow(ROWS, "=SUM(CHOOSE(2,A1,(A1,B1)))"), 11);
    assert.equal(valueBelow(ROWS, '=CHOOSE(1,"x",1/0)'), "x");
  });

  it("CHOOSE answers an error element only where its index picks it", () => {
    assert.deepEqual(spilledBeside('=CHOOSE(A1:A3+1,"z",{1;#N/A;3},"n")', ROWS), [[1], ["z"], ["n"]]);
    assert.deepEqual(spilledBeside('=CHOOSE(A1:A3+1,{1;#N/A;3},"m","n")', ROWS), [["m"], ["#N/A"], ["n"]]);
    assert.deepEqual(spilledBeside("=CHOOSE({2,2},NA(),5)", [[""]]), [[5, 5]]);
  });

  it("math, text and date functions", () => {
    assert.deepEqual(spilledBeside("=ABS(A1:A3-1)", ROWS), [[0], [1], [1]]);
    assert.deepEqual(spilledBeside("=ROUND(A1:A3/3,1)", ROWS), [[0.3], [0], [0.7]]);
    assert.deepEqual(spilledBeside("=LEN(C1:C3)", ROWS), [[1], [2], [0]]);
    assert.deepEqual(spilledBeside('=UPPER(C1:C2)&"!"', ROWS), [["A!"], ["BC!"]]);
    assert.deepEqual(spilledBeside("=YEAR(DATE(2020+A1:A3,1,1))", ROWS), [[2021], [2020], [2022]]);
  });

  it("a row against a column, and #N/A past a shorter array", () => {
    assert.deepEqual(spilledBeside("=POWER({1;2},{1,2})", [[""]]), [
      [1, 1],
      [2, 4],
    ]);
    assert.deepEqual(spilledBeside("=MOD({5,6,7},{2,4})", [[""]]), [[1, 2, "#N/A"]]);
  });

  it("inside a function that reads a table", () => {
    assert.equal(valueBelow(ROWS, "=SUM(IF(A1:A3>0,B1:B3))"), 40);
    assert.equal(valueBelow(ROWS, "=SUMPRODUCT(LEN(C1:C3))"), 3);
    assert.equal(valueBelow(ROWS, "=SUM(IF(A1:A3>0,1,0)*B1:B3)"), 40);
  });
});

describe("errors", () => {
  const WITH_ERRORS = [["=1/0"], ["=NA()"], [5]];

  it("reach a function that answers about them", () => {
    assert.deepEqual(spilledBeside('=IFERROR(A1:A3,"x")', WITH_ERRORS), [["x"], ["x"], [5]]);
    assert.deepEqual(spilledBeside('=IFNA(A1:A3,"na")', WITH_ERRORS), [["#DIV/0!"], ["na"], [5]]);
    assert.deepEqual(spilledBeside("=ISERROR(A1:A3)", WITH_ERRORS), [[true], [true], [false]]);
    assert.deepEqual(spilledBeside('=IFERROR(1/{1,0,2},"x")', [[""]]), [[1, "x", 0.5]]);
  });

  it("are the element's answer for any other function", () => {
    assert.deepEqual(spilledBeside("=ABS(A1:A3)", WITH_ERRORS), [["#DIV/0!"], ["#N/A"], [5]]);
  });
});

describe("a single value", () => {
  it("is read as it always was, a table answer of one cell included", () => {
    assert.equal(valueBelow([[1], [0], [2]], '=IFERROR(INDEX(A1:A3,2),"z")'), 0);
    assert.equal(valueBelow([["=1/0"]], '=IFERROR(INDEX(A1:A1,1),"z")'), "z");
    assert.equal(formulaValue("=ABS(-3)"), 3);
  });
});

describe("the list", () => {
  it("names only functions that take one value in each argument", () => {
    ["ABS", "LEN", "ISNUMBER", "abs"].forEach((name) => assert.equal(isElementwise(name), true, name));
    // IF, IFERROR and IFNA choose an argument, and are lifted only over an array that decides (#324).
    ["IF", "IFERROR", "IFNA", "IFS", "CHOOSE", "SWITCH", "if"].forEach((name) => assert.equal(answersChosenArgument(name), true, name));
    ["SUM", "INDEX", "VLOOKUP", "COUNTIF", "TEXTJOIN", "CONCAT"].forEach((name) => assert.equal(isElementwise(name), false, name));
  });

  it("leaves out the statistical functions that read a sample", () => {
    ["T.TEST", "F.TEST", "CHISQ.TEST", "Z.TEST", "TRIMMEAN", "FORECAST.LINEAR"].forEach((name) => assert.equal(isElementwise(name), false, name));
  });

  it("treats a compatibility name as the function it stands for", () => {
    const sameAs = /^Same as ([A-Z0-9.]+)/;
    functionRegistry.getAllFunctions().forEach(({ name, description }) => {
      const target = sameAs.exec(description)?.[1];
      if (target !== undefined) assert.equal(isElementwise(name), isElementwise(target), `${name} / ${target}`);
    });
  });
});

describe("distributions and counting functions (#338)", () => {
  const NUMBERS = [[1], [2], [3]];

  it("answer element by element over a range", () => {
    assert.deepEqual(spilledBeside("=FACT(A1:A3)", NUMBERS), [[1], [2], [6]]);
    assert.deepEqual(spilledBeside("=PERMUT(A1:A3,1)", NUMBERS), [[1], [2], [3]]);
    assert.deepEqual(spilledBeside("=COMBIN(3,A1:A3)", NUMBERS), [[3], [3], [1]]);
    assert.deepEqual(spilledBeside("=CRITBINOM(10,0.5,A1:A3/4)", NUMBERS), [[4], [5], [6]]);
    assert.equal(valueBelow(NUMBERS, "=SUM(FACT(A1:A3))"), 9);
  });

  it("over a flag as well as a number, and under a compatibility name", () => {
    const both = spilledBeside("=NORM.S.DIST(0,{TRUE,FALSE})", [[""]]);
    assert.deepEqual(both, [[0.5, 1 / Math.sqrt(2 * Math.PI)]]);
    assert.deepEqual(spilledBeside("=NORMSDIST(A1:A3)", NUMBERS), spilledBeside("=NORM.S.DIST(A1:A3,TRUE)", NUMBERS));
  });
});

const baseSeed = Number(process.env.ELEMENTWISE_SEED ?? Date.now() % 1_000_000);
const CALLS = [
  "ABS(#)",
  "ROUND(#/3,1)",
  "INT(#)",
  "SIGN(#)",
  "LEN(#)",
  "UPPER(#)",
  'TEXT(#,"0.0")',
  "ISNUMBER(#)",
  'IF(#>0,"p","n")',
  'IFERROR(1/#,"z")',
  "MOD(#,3)",
  "NOT(#)",
  'IFS(#>5,"a",#>0,"b",TRUE,"c")',
  "IFS(FALSE,1,#>0,#)",
  'CHOOSE(#,"a",#,"c")',
  'SWITCH(#,2,"two",0,#,"other")',
  'SWITCH(7,#,"seven",-3,"minus",#)',
];
const VALUES = [-3, -1.5, 0, 0.25, 2, 7, "ab", "", "=1/0", "=NA()", true];

const DISTRIBUTION_CALLS = [
  "NORM.S.DIST(#,TRUE)",
  "NORM.DIST(#,1,2,FALSE)",
  "NORM.S.INV(#/10)",
  "T.DIST(#,3,TRUE)",
  "T.INV.2T(#/10,4)",
  "CHISQ.DIST(#,2,TRUE)",
  "F.DIST.RT(#,2,3)",
  "BINOM.DIST(#,6,0.3,FALSE)",
  "BINOM.DIST.RANGE(6,0.3,#)",
  "POISSON.DIST(#,2,TRUE)",
  "HYPGEOM.DIST(#,4,8,20,FALSE)",
  "NEGBINOM.DIST(#,3,0.4,TRUE)",
  "EXPON.DIST(#,2,TRUE)",
  "GAMMA.DIST(#,2,1,FALSE)",
  "BETA.DIST(#/10,2,3,TRUE)",
  "LOGNORM.DIST(#,0,1,TRUE)",
  "WEIBULL.DIST(#,2,1,FALSE)",
  "CONFIDENCE.T(0.05,#,10)",
  "STANDARDIZE(#,1,2)",
  "PHI(#)",
  "GAUSS(#)",
  "FISHER(#/10)",
  "FISHERINV(#)",
  "GAMMA(#)",
  "GAMMALN(#)",
  "FACT(#)",
  "FACTDOUBLE(#)",
  "COMBIN(8,#)",
  "PERMUT(8,#)",
  "PERMUTATIONA(3,#)",
  "TDIST(#,5,2)",
  "NEGBINOMDIST(#,2,0.5)",
];
const NUMBER_VALUES = [-2, -0.5, 0, 0.5, 1, 2, 3.7, 6, 9, "x", "", "=1/0", true];

describe(`a distribution's element is the call on that cell (seed ${baseSeed})`, () => {
  it("for generated columns", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: 200 }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * 4) }, () => [NUMBER_VALUES[Math.floor(random() * NUMBER_VALUES.length)] ?? 0]);
      const call = DISTRIBUTION_CALLS[Math.floor(random() * DISTRIBUTION_CALLS.length)] ?? "FACT(#)";
      const lifted = spilledColumn(`=${call.replaceAll("#", `A1:A${rows.length}`)}`, rows);
      const single = rows.map((_, index) => valueBelow(rows, `=${call.replaceAll("#", `A${index + 1}`)}`));
      assert.deepEqual(lifted, single, `seed ${baseSeed}: ${call} over ${JSON.stringify(rows)}`);
    });
  });
});

describe(`each element is the call on that cell (seed ${baseSeed})`, () => {
  it("for generated columns", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * 4) }, () => [VALUES[Math.floor(random() * VALUES.length)] ?? 0]);
      const call = CALLS[Math.floor(random() * CALLS.length)] ?? "ABS(#)";
      const lifted = spilledColumn(`=${call.replaceAll("#", `A1:A${rows.length}`)}`, rows);
      const single = rows.map((_, index) => valueBelow(rows, `=${call.replaceAll("#", `A${index + 1}`)}`));
      assert.deepEqual(lifted, single, `seed ${baseSeed}: ${call} over ${JSON.stringify(rows)}`);
    });
  });
});

// With one value deciding, CHOOSE and SWITCH answer what the argument they choose answers written alone,
// a table included (#450). An empty cell is left out: a lone reference to one answers "" where a call answers 0.
const ARGUMENTS = ["A1", '"t"', "5", "1/0", "B1:B3", "SUM(B1:B3)", "TRUE", "{1,2}", "A1:A3>0", "NA()", "SORT(A1:A3)", "IF(A1,B1:B3)", "B2", "A1:B2"];
const AROUND = [(f: string) => f, (f: string) => `${f}&"!"`, (f: string) => `ISERROR(${f})`, (f: string) => `IFERROR(${f},"z")`, (f: string) => `-${f}`];

/** A CHOOSE or SWITCH call over `values` that picks the one at `picked`. */
const choosingCall = (values: string[], picked: number, useSwitch: boolean): string =>
  useSwitch ? `SWITCH(${picked + 1},${values.map((value, at) => `${at + 1},${value}`).join(",")})` : `CHOOSE(${picked + 1},${values.join(",")})`;

describe(`a chosen argument is answered as written alone (seed ${baseSeed})`, () => {
  it("for generated calls", () => {
    const random = seededRandom(baseSeed + 2);
    const pick = <T>(items: T[]): T | undefined => items[Math.floor(random() * items.length)];
    Array.from({ length: 150 }).forEach(() => {
      const values = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(ARGUMENTS) ?? "5");
      const picked = Math.floor(random() * values.length);
      const around = pick(AROUND) ?? ((f: string) => f);
      const call = around(choosingCall(values, picked, random() < 0.5));
      const alone = around(`(${values[picked] ?? ""})`);
      assert.deepEqual(spilledBeside(`=${call}`, ROWS), spilledBeside(`=${alone}`, ROWS), `seed ${baseSeed}: ${call}`);
    });
  });
});
