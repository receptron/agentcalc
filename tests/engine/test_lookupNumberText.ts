// An exact-match lookup never pairs a number with a text that reads as it (`MATCH(5,{"5"},0)` is #N/A), and
// MATCH given an array of lookup values reads a match type other than -1, 0 and 1 by its sign. The generated
// check: whatever cell an exact match finds holds the lookup value's kind. Rerun with LOOKUP_NUMBER_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrayLookupMatchType, matchCallOverArray, type LiftedCall } from "../../src/engine/arrayMatchType.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("an exact-match lookup of a number and a text", () => {
  it("does not pair a number with a text that reads as it", () => {
    [
      '=MATCH(5,{"5"},0)',
      '=MATCH("5",{5},0)',
      '=XMATCH(5,{"5"})',
      '=VLOOKUP(5,{"5",1},2,FALSE)',
      '=HLOOKUP(10,{" 10 ";1},2,FALSE)',
      '=XMATCH("1e1",{10})',
    ].forEach((formula) => assert.equal(formulaValue(formula), "#N/A", formula));
    assert.equal(formulaValue('=XLOOKUP(0,{""},{1},"none")'), "none");
  });

  it("still finds the same number, and the same text", () => {
    assert.equal(formulaValue('=MATCH(5,{"5",5},0)'), 2);
    assert.equal(formulaValue('=MATCH("5",{5,"5"},0)'), 2);
    assert.equal(formulaValue('=XLOOKUP("10",{10,"10"},{"n","t"})'), "t");
  });

  it("answers alike from a range of stored values (the index) and from formulas (the scan)", () => {
    const stored = [["abc"], [5], ["x"]];
    const computed = [['="5"'], ["=5"], ['="x"']];
    assert.equal(spilledBeside("=MATCH(5,A1:A3,0)", stored)[0]?.[0], 2);
    assert.equal(spilledBeside("=MATCH(5,A1:A3,0)", computed)[0]?.[0], 2);
    assert.equal(spilledBeside('=MATCH("5",A1:A3,0)', stored)[0]?.[0], "#N/A");
    assert.equal(spilledBeside('=MATCH("5",A1:A3,0)', computed)[0]?.[0], 1);
  });
});

describe("arrayLookupMatchType", () => {
  it("reads a match type past -1 and 1 by its sign", () => {
    assert.deepEqual([2, 5, 1.5, 1e9, -2, -7.9].map(arrayLookupMatchType), [1, 1, 1, 1, -1, -1]);
  });

  it("truncates and keeps -1, 0 and 1", () => {
    assert.deepEqual([1, 0, -1, 0.5, -0.9, 0.9999999].map(arrayLookupMatchType), [1, 0, -1, 0, -0, 0]);
  });

  it("leaves a number that is not finite as it truncates", () => {
    assert.ok(Number.isNaN(arrayLookupMatchType(Number.NaN)));
    assert.equal(arrayLookupMatchType(Infinity), Infinity);
  });
});

const call = (overrides: Partial<LiftedCall>): LiftedCall => ({
  name: "MATCH",
  args: ["A1:A2", "D1:D3", "2"],
  liftsAt: (place) => place === 0,
  liftsBeyondHeldValuesAt: (place) => place === 0,
  evaluate: (arg) => Number(arg),
  writableAsValue: () => true,
  onKnownSheets: () => true,
  isPublicBuiltIn: () => true,
  withinElements: false,
  ...overrides,
});

describe("matchCallOverArray", () => {
  it("writes the match type it reads over an array of lookup values", () => {
    assert.equal(matchCallOverArray(call({})), "MATCH(A1:A2,D1:D3,1)");
    assert.equal(matchCallOverArray(call({ name: "match", args: ["{1;2}", "D1:D3", "-3"] })), "match({1;2},D1:D3,-1)");
  });

  it("leaves a match type written as -1, 0 or 1 without calculating it", () => {
    const refused = (): number => assert.fail("calculated");
    [" 1", "0", "-1 "].forEach((matchType) =>
      assert.equal(matchCallOverArray(call({ args: ["A1:A2", "D1:D3", matchType], evaluate: refused })), null, matchType),
    );
  });

  it("writes any other match type as it reads, so it is calculated once", () => {
    [
      ["0.5", "0"],
      ["-0.5", "0"],
      ["1.4", "1"],
      ["2.2", "1"],
      ["-1.4", "-1"],
      ["-2.2", "-1"],
    ].forEach(([drawn, read]) => {
      const reads: string[] = [];
      const evaluate = (arg: string): number => (reads.push(arg), Number(drawn));
      assert.equal(matchCallOverArray(call({ args: ["A1:A2", "D1:D3", "2.4*RAND()"], evaluate })), `MATCH(A1:A2,D1:D3,${read})`, drawn);
      assert.deepEqual(reads, ["2.4*RAND()"], drawn);
    });
  });

  it("leaves a match type that is not finite to the call", () => {
    [Infinity, -Infinity, Number.NaN].forEach((drawn) => assert.equal(matchCallOverArray(call({ evaluate: () => drawn })), null, String(drawn)));
  });

  it("leaves a call with one lookup value, an array match type, or no match type", () => {
    assert.equal(matchCallOverArray(call({ liftsAt: () => false, liftsBeyondHeldValuesAt: () => false })), null);
    assert.equal(matchCallOverArray(call({ liftsAt: () => true, liftsBeyondHeldValuesAt: () => true })), null);
    assert.equal(matchCallOverArray(call({ args: ["A1:A2", "D1:D3"] })), null);
    assert.equal(matchCallOverArray(call({ args: ["A1:A2", "D1:D3", " "] })), null);
  });

  it("writes a text or logical match type as itself, for MATCH to read as it reads any", () => {
    assert.equal(matchCallOverArray(call({ evaluate: () => "2" })), 'MATCH(A1:A2,D1:D3,"2")');
    assert.equal(matchCallOverArray(call({ evaluate: () => true })), "MATCH(A1:A2,D1:D3,(true))");
  });

  it("writes an error match type as its literal, for MATCH to answer it", () => {
    assert.equal(matchCallOverArray(call({ evaluate: () => DIV_ZERO_ERROR })), "MATCH(A1:A2,D1:D3,#DIV/0!)");
  });

  it("leaves an error match type naming a missing sheet to the call", () => {
    assert.equal(matchCallOverArray(call({ evaluate: () => DIV_ZERO_ERROR, writableAsValue: () => false })), null);
  });

  it("leaves an error match type that may read it through a reference to the call, which answers #REF! for it", () => {
    ["F1", "(F1)", "IF(TRUE,F1)", "INDEX(F1:F2,1)", "F1#", "Sheet2!F1", "IF(RAND()<2,F1)", "IF(RAND()<2,NA(),F1)", "LET(x,F1,x)", "SINGLE(F1)", "@F1"].forEach(
      (matchType) => assert.equal(matchCallOverArray(call({ args: ["A1:A2", "D1:D3", matchType], evaluate: () => DIV_ZERO_ERROR })), null, matchType),
    );
  });
});

describe("MATCH's match type over an array of lookup values", () => {
  const table = [[10], [20], [30]];
  it("reads 2 as 1 and -2 as -1 for each element", () => {
    assert.deepEqual(spilledBeside("=MATCH({25;30},A1:A3,2)", table), [[2], [3]]);
    assert.deepEqual(spilledBeside("=MATCH({25;30},A1:A3,1)", table), [[2], [3]]);
    assert.deepEqual(spilledBeside("=MATCH({25},{30;20;10},-2)", table), [[1]]);
  });

  it("keeps #N/A for one lookup value", () => {
    assert.deepEqual(spilledBeside("=MATCH(25,A1:A3,2)", table), [["#N/A"]]);
  });

  // RAND draws the same numbers in the same cell, call by call, so `=RAND()&"|"&RAND()` shows the draws a
  // formula there gets; a match type drawn once leaves the second draw to the RAND after it.
  // MATCH(2,{1;3}) finds 1 with match type 1 and nothing with 0, so it tells which draw set the type; MATCH(3,{1;3})
  // finds 2 with either, so a RAND after it shows how many draws the call took.
  const [first = 0, second = 0] = String(formulaValue('=RAND()&"|"&RAND()')).split("|").map(Number);
  const answeredWith = (lookup: string, scaled: (draw: number) => number, draw: number): CellValue =>
    formulaValue(`=MATCH(${lookup},{1;3},${arrayLookupMatchType(scaled(draw))})`);

  it("answers by the first draw of a calculated match type", () => {
    const cases: [string, (draw: number) => number][] = [
      ["2.4*RAND()", (draw) => 2.4 * draw],
      ["2.4*(0.85-RAND())", (draw) => 2.4 * (0.85 - draw)],
      ["4*RAND()", (draw) => 4 * draw],
      ["-2.4*RAND()", (draw) => -2.4 * draw],
    ];
    cases.forEach(([matchType, scaled]) => assert.deepEqual(formulaValue(`=MATCH({2},{1;3},${matchType})`), answeredWith("{2}", scaled, first), matchType));
    const telling = cases.slice(0, 2).map(([, scaled]) => answeredWith("{2}", scaled, first) !== answeredWith("{2}", scaled, second));
    assert.deepEqual(telling, [true, true], "the first two cases answer otherwise by the second draw");
  });

  it("leaves the next draw to the RAND after the call", () => {
    ["2.4*RAND()", "4*RAND()", "0.9*RAND()"].forEach((matchType) =>
      assert.equal(formulaValue(`=MATCH({3},{1;3},${matchType})&"|"&RAND()`), `2|${String(second)}`, matchType),
    );
  });

  it("answers an error the first draw makes of the match type, and leaves the next draw to the RAND after the call", () => {
    // The other answer of each choice is a value whatever it reads: a cell in a sum, or a LET inside a call.
    ["2", "SUM(LET(x,1,x))", "Z9+1", "CHOOSE(1,2)", "SINGLE(Z9+1)", "@(Z9+1)", "@SUM(Z9,1)"].forEach((otherAnswer) => {
      const drawnError = `IF(RAND()<=${String(first)},NA(),${otherAnswer})`;
      ["{2}", "{2;2}"].forEach((lookup) => {
        const inline = `=AND(ISNA(MATCH(${lookup},{1;3},${drawnError})))&"|"&RAND()`;
        assert.equal(formulaValue(inline), `TRUE|${String(second)}`, `${lookup} ${otherAnswer}`);
        assert.equal(formulaValue(`=LET(m,${drawnError},AND(ISNA(MATCH(${lookup},{1;3},m))))&"|"&RAND()`), formulaValue(inline), otherAnswer);
      });
    });
  });

  it("uses the one drawn match type for every lookup value", () => {
    const one = answeredWith("{2}", (draw) => 2.4 * draw, first);
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: "=MATCH({2;2},{1;3},2.4*RAND())" }]] }]);
    assert.deepEqual(
      (sheet?.data ?? []).map((row) => row[0]),
      [one, one],
    );
    assert.equal(formulaValue('=SUM(MATCH({2;2},{1;3},2.4*RAND()))&"|"&RAND()'), `${String(2 * Number(one))}|${String(second)}`);
  });
});

describe("MATCH's match type referring to an error cell over an array of lookup values", () => {
  it("answers #REF! for a match type referring to an error cell, as one lookup value does", () => {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([
      {
        name: "S",
        data: [
          [{ v: "=1/0" }, { v: "=MATCH({2;2},{1;3},A1)" }],
          [{ v: "" }, { v: "" }],
          [{ v: "" }, { v: "=MATCH({2},{1;3},IF(TRUE,A1))" }],
        ],
      },
    ]);
    assert.deepEqual(
      (sheet?.data ?? []).map((row) => row[1]),
      ["#REF!", "#REF!", "#REF!"],
    );
  });
});

// The generated check: the cells hold numbers and texts that read as numbers; whatever an exact match finds is
// equal to the lookup value and of its kind, and a miss means no such cell exists.
const NUMBERS = [0, 1, 5, 10, 2.5, -3];
const NUMBER_TEXTS = ["0", "1", "5", "10", "2.5", " 5 ", "1e1", ""];
const RUNS = 300;
const COLUMN_SIZE = 6;

const generatedCell = (random: Random): CellValue => (random() < 0.5 ? pick(random, NUMBERS) : pick(random, NUMBER_TEXTS));
const written = (cell: CellValue): string | number => (typeof cell === "number" ? cell : `="${String(cell)}"`);
const literal = (value: CellValue): string => (typeof value === "number" ? String(value) : `"${String(value)}"`);

function exactAnswers(cells: readonly CellValue[], lookupValue: CellValue): CellValue[] {
  const data = cells.map((cell) => [{ v: written(cell) }]);
  const formulas = [`=MATCH(${literal(lookupValue)},A1:A${cells.length},0)`, `=XMATCH(${literal(lookupValue)},A1:A${cells.length})`];
  formulas.forEach((formula, index) => data[index]?.push({ v: formula }));
  const sheet = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data ?? [];
  return formulas.map((_, index) => sheet[index]?.[1] ?? "");
}

const isSame = (cell: CellValue, lookupValue: CellValue): boolean => cell === lookupValue;

const baseSeed = Number(process.env["LOOKUP_NUMBER_TEXT_SEED"] ?? Date.now() % 1_000_000);

describe(`generated (seed ${baseSeed})`, () => {
  it("an exact match finds only a cell of the lookup value's kind", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: RUNS }).forEach((_, run) => {
      const cells = Array.from({ length: COLUMN_SIZE }, () => generatedCell(random));
      const lookupValue = generatedCell(random);
      const expected = cells.findIndex((cell) => isSame(cell, lookupValue));
      exactAnswers(cells, lookupValue).forEach((answer) =>
        assert.equal(answer, expected === -1 ? "#N/A" : expected + 1, `seed ${baseSeed} run ${run}: ${JSON.stringify(cells)} ${literal(lookupValue)}`),
      );
    });
  });
});
