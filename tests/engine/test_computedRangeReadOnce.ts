// Each computed argument at a lookup's table place is calculated once per call, and every range place answers as
// it did before (answers recorded on main).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import { rangeArgumentPlaces } from "../../src/engine/rangeArguments.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

describe("computed lookup tables", () => {
  [
    ["VLOOKUP", "1,", ",1"],
    ["HLOOKUP", "1,", ",1"],
    ["MATCH", "1,", ",1"],
    ["COUNTIF", "", ",1"],
    ["ROWS", "", ""],
  ].forEach(([lookup, before, after]) =>
    ['CONCAT("a","b")', "SORT({2;1})", "SEQUENCE(2)", "(SEQUENCE(2)+0)"].forEach((table) => {
      const formula = `=${lookup}(${before}${table}${after})`;
      it(`calculates ${table} once in ${formula}`, () => {
        const counted = table.replace(/^\(/, "").split("(")[0] ?? "";
        const definition = functionRegistry.get(counted);
        assert.ok(definition);
        const calls: string[] = [];
        functionRegistry.register({
          ...definition,
          handler: (args, context) => {
            calls.push(counted);
            return definition.handler(args, context);
          },
        });
        try {
          formulaValue(formula);
          assert.deepEqual(calls, [counted]);
        } finally {
          functionRegistry.register(definition);
        }
      });
    }),
  );
});

const pairs = "A1:A3,1,B1:B3,2";
const summed = `B1:B3,${pairs}`;
const calls: Record<string, string> = {
  COUNTIF: "A1:A3,0",
  SUMIF: "A1:A3,1,B1:B3",
  AVERAGEIF: "A1:A3,1,B1:B3",
  COUNTIFS: pairs,
  SUMIFS: summed,
  AVERAGEIFS: summed,
  MAXIFS: summed,
  MINIFS: summed,
  VLOOKUP: "1,A1:B3,1,0",
  HLOOKUP: "1,A1:B3,1,0",
  MATCH: "1,A1:A3,0",
  XMATCH: "1,A1:A3",
  HAS: "A1:A3,0",
  HASANY: "A1:A3,0",
  HASALL: "A1:A3,0",
  XLOOKUP: "1,A1:A3,B1:B3",
  LOOKUP: "1,A1:A3,B1:B3",
  INDEX: "A1:B3,1,1",
  OFFSET: "A1,0,0",
  TRIMRANGE: "A1:B3",
  ANCHORARRAY: "A1",
  ROWS: "A1:B3",
  COLUMNS: "A1:B3",
  ROW: "A1:B3",
  COLUMN: "A1:B3",
  COUNTBLANK: "A1:A3",
};

const inputs = ['CONCAT("a","b")', "SORT(A1:A3)", "SEQUENCE(1)", "SEQUENCE(3,2)", "EXPAND({1;2},3,1,)", "IF(TRUE,B1:B3)", "NA()", "1/0"];

function formulas(name: string, written: string): string[] {
  const args = written.split(",");
  return rangeArgumentPlaces(name, args.length).flatMap((place) => {
    const cases = inputs.map((input) => args.with(place, input));
    if (place > 0) cases.push(args.with(0, "1/0").with(place, "NA()"));
    return cases.map((values) => `=${name}(${values.join(",")})`);
  });
}

function answer(formula: string) {
  const rows = spilledBeside(formula, [
    [1, 2],
    ["", 4],
    [3, 6],
  ]);
  return rows.length === 1 && rows[0]?.length === 1 ? rows[0][0] : rows;
}

// Recorded with the same formulas on origin/main (d90f713c), in place order and then input order.
const err = "#VALUE!";
const div = "#DIV/0!";
const na = "#N/A";
const expected: Record<string, unknown[]> = {
  COUNTIF: [0, 0, 0, 0, 0, 0, na, div],
  SUMIF: [0, 2, 2, 2, 2, 0, na, div, 0, 1, 1, 1, 1, 2, na, div, div],
  AVERAGEIF: [div, 2, 2, 2, 2, div, na, div, div, 1, 1, 1, 1, 2, na, div, div],
  COUNTIFS: [err, 1, err, err, 1, 0, na, div, err, 0, err, err, 0, 1, na, div, div],
  SUMIFS: [err, 1, err, err, 1, 2, na, div, err, 2, err, err, 2, 0, na, div, div, err, 0, err, err, 0, 2, na, div, div],
  AVERAGEIFS: [err, 1, err, err, 1, 2, na, div, err, 2, err, err, 2, div, na, div, div, err, div, err, err, div, 2, na, div, div],
  MAXIFS: [err, 1, err, err, 1, 2, na, div, err, 2, err, err, 2, 0, na, div, div, err, 0, err, err, 0, 2, na, div, div],
  MINIFS: [err, 1, err, err, 1, 2, na, div, err, 2, err, err, 2, 0, na, div, div, err, 0, err, err, 0, 2, na, div, div],
  VLOOKUP: [err, 1, 1, 1, 1, na, na, div, div],
  HLOOKUP: [err, 1, 1, 1, 1, na, na, div, div],
  MATCH: [err, 1, 1, 1, 1, na, na, div, div],
  XMATCH: [na, 1, 1, 1, 1, na, na, div, div],
  HAS: [false, false, false, false, false, false, na, div],
  HASANY: [false, false, false, false, false, false, na, div],
  HASALL: [false, false, false, false, false, false, na, div],
  XLOOKUP: [na, 2, 2, err, 2, na, na, div, div, err, 1, err, [[1, 2]], 1, 2, na, div, div],
  LOOKUP: [na, 2, 2, 2, 2, na, na, div, div, "ab", 1, 1, 1, 1, 2, na, div, div],
  INDEX: ["ab", 1, 1, 1, 1, 2, na, div],
  OFFSET: [err, err, err, err, err, [[2], [4], [6]], na, div],
  TRIMRANGE: [
    "ab",
    [[1], [3], [0]],
    1,
    [
      [1, 2],
      [3, 4],
      [5, 6],
    ],
    [[1], [2], [0]],
    [[2], [4], [6]],
    na,
    div,
  ],
  ANCHORARRAY: [err, err, err, err, err, "#REF!", na, div],
  ROWS: [1, 3, 1, 3, 3, 3, na, div],
  COLUMNS: [1, 1, 1, 2, 1, 1, na, div],
  ROW: [
    err,
    [[err], [err], [err]],
    err,
    [
      [err, err],
      [err, err],
      [err, err],
    ],
    [[err], [err], [err]],
    [[1], [2], [3]],
    na,
    div,
  ],
  COLUMN: [
    err,
    [[err], [err], [err]],
    err,
    [
      [err, err],
      [err, err],
      [err, err],
    ],
    [[err], [err], [err]],
    2,
    na,
    div,
  ],
  COUNTBLANK: [0, 0, 0, 0, 0, 0, na, div],
};

describe("a computed range that draws a chart", () => {
  it("draws it again in the call, so the cell shows the chart it showed before", () => {
    [
      '=VLOOKUP(SPARKLINE({1,2}),HSTACK(SPARKLINE({3,4}),""),2,0)',
      '=HLOOKUP(SPARKLINE({1,2}),VSTACK(SPARKLINE({3,4}),""),2,0)',
      "=LOOKUP((1+LEN(SPARKLINE({1,2}))),1,SPARKLINE({3,4}))",
      "=LOOKUP((1+LEN(SPARKLINE({1,2}))),1,BYROW({3,4},SPARKLINE))",
    ].forEach((formula) => {
      const { sparklines } = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: formula }]] });
      assert.deepEqual(sparklines?.[0]?.chart.values, [3, 4], formula);
    });
  });
});

// Answers recorded on main: a SAMPLE without a seed draws, and so does a criteria cell holding RAND.
const MAIN_SAMPLE = [4, "4|0.537845424143597"];
const MAIN_DCOUNT = 0;

describe("a computed range that passes a function by name", () => {
  // Answers recorded on main.
  it("reads it again in the call, so draws and answers stay as before", () => {
    assert.deepEqual(["=INDEX(MAP({1;1},{100;100},RANDBETWEEN),1)", '=INDEX(MAP({1;1},{100;100},RANDBETWEEN),1)&"|"&RAND()'].map(formulaValue), [
      54,
      "54|0.732648844597861",
    ]);
  });

  it("reads a calculation that drew again, so draws and answers stay as before", () => {
    assert.deepEqual(["=INDEX(SAMPLE({1;2;3;4;5},2),1)", '=INDEX(SAMPLE({1;2;3;4;5},2),1)&"|"&RAND()'].map(formulaValue), MAIN_SAMPLE);
    const data = [
      [{ v: "k" }, { v: "x" }, { v: "" }, { v: "=INDEX(DCOUNT(A1:A3,1,B1:B2),1)" }],
      [{ v: 1 }, { v: "=RAND()>0.5" }],
      [{ v: 2 }, { v: "" }],
    ];
    assert.equal(new SpreadsheetEngine().calculate({ name: "S", data }).data[0]?.[3], MAIN_DCOUNT);
  });

  it("reads database criteria again, so a chart they draw stays the one drawn last", () => {
    const data = [
      [{ v: "k" }, { v: "x" }, { v: "" }, { v: '=VLOOKUP(SPARKLINE({1,2}),HSTACK(IF(DCOUNT(A1:A3,1,B1:B2)>=0,""),""),2,0)' }],
      [{ v: 1 }, { v: "=LEN(SPARKLINE({3,4}))>=0" }],
      [{ v: 2 }, { v: "" }],
    ];
    const { sparklines } = new SpreadsheetEngine().calculate({ name: "S", data });
    assert.deepEqual(sparklines?.[0]?.chart.values, [3, 4]);
  });

  it("keeps a value whose quoted text only looks like a call", () => {
    const definition = functionRegistry.get("CONCAT");
    assert.ok(definition);
    const calls: string[] = [];
    functionRegistry.register({ ...definition, handler: (args, context) => (calls.push("CONCAT"), definition.handler(args, context)) });
    try {
      formulaValue('=ROWS(CONCAT("SPARKLINE(","x"))');
      assert.deepEqual(calls, ["CONCAT"]);
    } finally {
      functionRegistry.register(definition);
    }
  });
});

describe("computed range answers on main", () => {
  it("covers every function with range places", () => {
    const names = functionRegistry
      .getAllFunctions()
      .map(({ name }) => name)
      .filter((name) => [4, 5].some((count) => rangeArgumentPlaces(name, count).length > 0));
    assert.deepEqual(Object.keys(calls).sort(), names.sort());
  });

  Object.entries(calls).forEach(([name, written]) => {
    it(name, () => {
      const cases = formulas(name, written);
      assert.equal(cases.length, expected[name]?.length);
      cases.forEach((formula, index) => assert.deepEqual(answer(formula), expected[name]?.[index], formula));
    });
  });
});
