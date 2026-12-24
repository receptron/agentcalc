// TRIMRANGE of an array calculates its range once: the reading ahead for the range's error is the value the call
// answers. An erroring range still answers as main did, where the call is rewritten to its error.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue, FormulaValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

/** How many times `counted`'s handler runs while `formula` is calculated alone in A1, and its answer. */
function callsWhile(counted: string, formula: string): { calls: number; answer: CellValue } {
  const definition = functionRegistry.get(counted);
  assert.ok(definition);
  const calls = { count: 0 };
  functionRegistry.register({
    ...definition,
    handler: (args, context) => {
      calls.count += 1;
      return definition.handler(args, context);
    },
  });
  try {
    const answer = formulaValue(formula);
    return { calls: calls.count, answer };
  } finally {
    functionRegistry.register(definition);
  }
}

describe("TRIMRANGE of a computed array, in a cell", () => {
  const ranges = ["SEQUENCE(3)", "(SEQUENCE(3))", "SEQUENCE(3)+0", "SEQUENCE(2,2)", "SORT(SEQUENCE(3),,-1)"];
  const modes = ["", ",1", ",2,0", ",3,3", ",0,"];
  ranges.forEach((range) =>
    modes.forEach((mode) => {
      const formula = `=TRIMRANGE(${range}${mode})`;
      it(`calculates SEQUENCE once in ${formula}`, () => {
        const { calls, answer } = callsWhile("SEQUENCE", formula);
        assert.equal(calls, 1);
        assert.equal(answer, formulaValue(`=${range}`));
      });
    }),
  );

  it("still refuses a trim mode outside 0 to 3, after one calculation", () => {
    assert.deepEqual(callsWhile("SEQUENCE", "=TRIMRANGE(SEQUENCE(3),5)"), { calls: 1, answer: "#VALUE!" });
  });

  it("draws RANDARRAY once and answers that draw", () => {
    const { calls, answer } = callsWhile("RANDARRAY", "=TRIMRANGE(RANDARRAY(3))");
    assert.equal(calls, 1);
    assert.equal(answer, formulaValue("=RANDARRAY(3)"));
  });

  it("draws each of two identical RANDARRAY ranges", () => {
    const { calls, answer } = callsWhile("RANDARRAY", "=INDEX(TRIMRANGE(RANDARRAY(1,1)),1,1)-INDEX(TRIMRANGE(RANDARRAY(1,1)),1,1)");
    assert.equal(calls, 2);
    assert.notEqual(answer, 0);
  });
});

describe("a TRIMRANGE whose computed range fails answers as main did", () => {
  const cases: readonly (readonly [string, CellValue])[] = [
    ["=TRIMRANGE(1/0)", "#DIV/0!"],
    ["=COUNT(TRIMRANGE(1/0))", 0],
    ["=COUNT(TRIMRANGE(NA()))", 0],
    ["=OFFSET(TRIMRANGE(1/0),0,0)", "#DIV/0!"],
    ["=OFFSET(TRIMRANGE(1/0)+0,0,0)", "#DIV/0!"],
    ["=OFFSET(IF(TRUE,TRIMRANGE(1/0)),0,0)", "#DIV/0!"],
    ["=TRIMRANGE(TRIMRANGE(1/0),4)", "#DIV/0!"],
    ["=VLOOKUP(1,TRIMRANGE(TRIMRANGE(1/0)),1,0)", "#DIV/0!"],
    ["=COUNTIF(TRIMRANGE(TRIMRANGE(1/0)),1)", "#DIV/0!"],
    ["=TRIMRANGE(SEQUENCE(0))", "#CALC!"],
    ["=OFFSET(TRIMRANGE({1;2}),0,0)", "#VALUE!"],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.equal(formulaValue(formula), expected));
  });
});

/** A cell's answer, its spill's first column, the charts drawn and the errors reported, `formula` alone in A1 or
 *  beside `rows` (the column after them). */
function calculated(formula: string, rows: readonly (readonly StoredCellValue[])[] = []): unknown {
  const data = rows.length === 0 ? [[{ v: formula }]] : rows.map((row, r) => [...row, ...(r === 0 ? [formula] : [])].map((v) => ({ v })));
  const { data: cells, sparklines, errors } = new SpreadsheetEngine().calculate({ name: "S", data });
  const column = rows.length === 0 ? 0 : (rows[0]?.length ?? 0);
  return {
    answers: cells.map((row) => row[column]).filter((cell) => cell !== undefined),
    charts: sparklines?.map(({ chart }) => chart.values),
    errors: errors.map(({ error }) => error),
  };
}

// Recorded on main (2916334b): a range whose reading draws, hands a function by name, draws a chart, reads database
// criteria, or fails beyond a formula error is read again by the call, as before. The MAP answers are recorded where a
// draw handed by name stopped being decided ahead (#539); the call still reads that range again (#228).
describe("a range the call reads again, as on main", () => {
  const cases: readonly (readonly [string, readonly (readonly StoredCellValue[])[], unknown])[] = [
    ["=TRIMRANGE(SAMPLE({1;2;3;4;5},2))", [], { answers: [5, 2], charts: undefined, errors: [] }],
    ['=INDEX(TRIMRANGE(SAMPLE({1;2;3;4;5},2)),2)&"|"&RAND()', [], { answers: ["1|0.49131939932704"], charts: undefined, errors: [] }],
    ["=TRIMRANGE(MAP({1;1},{100;100},RANDBETWEEN))", [], { answers: [74, 11], charts: undefined, errors: [] }],
    ['=INDEX(TRIMRANGE(MAP({1;1},{100;100},RANDBETWEEN)),2)&"|"&RAND()', [], { answers: ["50|0.703946511261165"], charts: undefined, errors: [] }],
    ["=TRIMRANGE(SPARKLINE({1,2}),LEN(SPARKLINE({3,4})))", [], { answers: [""], charts: [[1, 2]], errors: [] }],
    ["=TRIMRANGE(ABS(1,2))", [], { answers: ["#ERROR!"], charts: undefined, errors: ["ABS accepts at most 1 argument"] }],
    [
      "=TRIMRANGE(DCOUNT(A1:A3,1,B1:B2))",
      [
        ["k", "x", ""],
        [1, "=RAND()>0.5", ""],
        [2, "", ""],
      ],
      { answers: [0], charts: undefined, errors: [] },
    ],
  ];
  cases.forEach(([formula, rows, expected]) => {
    it(formula, () => assert.deepEqual(calculated(formula, rows), expected));
  });
});

/** One TRIMRANGE call through its handler with `range`, and every text the context calculated. */
function handlerReads(range: string, value: FormulaValue, tables: boolean): { answer: FormulaValue | undefined; reads: string[] } {
  const reads: string[] = [];
  const read = (formula: string): FormulaValue => {
    reads.push(formula);
    return formula === range ? value : 0;
  };
  const scalar = (formula: string): CellValue => {
    const answer = read(formula);
    return Array.isArray(answer) ? (answer[0]?.[0] ?? 0) : answer;
  };
  const context: FunctionContext = { functionName: "TRIMRANGE", getCellValue: () => 0, getRangeValues: () => [], evaluateFormula: scalar };
  const reading = tables ? { ...context, evaluateValue: read } : context;
  return { answer: functionRegistry.get("TRIMRANGE")?.handler([range], reading), reads };
}

describe("TRIMRANGE's handler reads a computed range once", () => {
  const cases: readonly (readonly [string, FormulaValue])[] = [
    ["1+1", 2],
    ['CONCAT("a","b")', "ab"],
    ["SEQUENCE(2)", [[1], [2]]],
  ];
  [true, false].forEach((tables) =>
    cases.forEach(([range, value]) => {
      it(`${range}, ${tables ? "a table" : "one value"} read`, () => {
        const { answer, reads } = handlerReads(range, value, tables);
        assert.deepEqual(reads, [range]);
        assert.deepEqual(answer, tables || !Array.isArray(value) ? value : 1);
      });
    }),
  );
});
