// An exact-match lookup never pairs a number with a text that reads as it (`MATCH(5,{"5"},0)` is #N/A), and
// MATCH given an array of lookup values reads a match type other than -1, 0 and 1 by its sign. The generated
// check: whatever cell an exact match finds holds the lookup value's kind. Rerun with LOOKUP_NUMBER_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrayLookupMatchType, matchCallOverArray, type MatchCall } from "../../src/engine/arrayMatchType.ts";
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

const call = (overrides: Partial<MatchCall>): MatchCall => ({
  name: "MATCH",
  args: ["A1:A2", "D1:D3", "2"],
  liftsAt: (place) => place === 0,
  evaluate: (arg) => Number(arg),
  ...overrides,
});

describe("matchCallOverArray", () => {
  it("writes the match type it reads over an array of lookup values", () => {
    assert.equal(matchCallOverArray(call({})), "MATCH(A1:A2,D1:D3,1)");
    assert.equal(matchCallOverArray(call({ name: "match", args: ["{1;2}", "D1:D3", "-3"] })), "match({1;2},D1:D3,-1)");
  });

  it("leaves a call whose match type already reads as written", () => {
    ["1", "0", "-1", "0.5"].forEach((matchType) => assert.equal(matchCallOverArray(call({ args: ["A1:A2", "D1:D3", matchType] })), null, matchType));
  });

  it("leaves a call with one lookup value, an array match type, or no match type", () => {
    assert.equal(matchCallOverArray(call({ liftsAt: () => false })), null);
    assert.equal(matchCallOverArray(call({ liftsAt: () => true })), null);
    assert.equal(matchCallOverArray(call({ args: ["A1:A2", "D1:D3"] })), null);
    assert.equal(matchCallOverArray(call({ args: ["A1:A2", "D1:D3", " "] })), null);
  });

  it("leaves a match type that is not a number to the call", () => {
    assert.equal(matchCallOverArray(call({ evaluate: () => "2" })), null);
    assert.equal(matchCallOverArray(call({ evaluate: () => true })), null);
    assert.equal(matchCallOverArray(call({ evaluate: () => DIV_ZERO_ERROR })), null);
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
