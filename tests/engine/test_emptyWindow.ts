// What a duration window with no points (min_periods 0) answers, as pandas 3.1.2 does: SUM, COUNT and COUNTA
// 0 (pandas' sum and count), PRODUCT 1 (pandas' prod), any other function #N/A (pandas' NaN), and a LAMBDA called on one blank cell, the
// engine's stand-in for pandas' apply on an empty window. The rule in both directions, then ROLLING with it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptyWindowAnswer } from "../../src/engine/functions/empty-window.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const KNOWN = new Set(["SUM", "COUNT", "COUNTA", "COUNTBLANK", "MAX", "MIN", "AVERAGE", "MEDIAN", "STDEV", "VAR", "PRODUCT"]);
const isKnown = (name: string): boolean => KNOWN.has(name.toUpperCase());

describe("emptyWindowAnswer", () => {
  it("is 0 for the functions that add or count, written in any case, spaced or bracketed", () => {
    ["SUM", "COUNT", "COUNTA", "COUNTBLANK", "sum", "Count", " SUM ", "(COUNTA)", "countblank"].forEach((written) =>
      assert.equal(emptyWindowAnswer(written, isKnown), 0, written),
    );
  });
  it("is 1 for PRODUCT, as pandas' prod of nothing is", () => {
    ["PRODUCT", "product", " Product ", "(PRODUCT)"].forEach((written) => assert.equal(emptyWindowAnswer(written, isKnown), 1, written));
  });
  it("is #N/A for every other function, as pandas' mean, max, min, median, std and var are NaN", () => {
    ["MAX", "MIN", "AVERAGE", "MEDIAN", "STDEV", "VAR", "max", "(Average)"].forEach((written) =>
      assert.equal(emptyWindowAnswer(written, isKnown), NA_ERROR, written),
    );
  });
  it("calls a LAMBDA, a name no function has, and anything that is not a bare name", () => {
    ["LAMBDA(x, SUM(x))", "(LAMBDA(x, MAX(x)))", "f", "NOSUCH", "", "  ", "SUM(1)", "SUM,COUNT", "1"].forEach((written) =>
      assert.equal(emptyWindowAnswer(written, isKnown), "call", written),
    );
  });
});

const POINTS: StoredCellValue[][] = [
  [1, 45000],
  [2, 45000.5],
  [3, 45005],
];
const rolled = (aggregate: string, closed = '"left"', minPeriods = "0"): CellValue[] =>
  spilledBeside(`=ROLLING(A1:A3,"1D",${aggregate},${minPeriods},B1:B3,${closed})`, POINTS).map((row) => row[0] ?? "");

describe("ROLLING over an empty duration window", () => {
  it("multiplies an occupied window and answers 1 for an empty one, told apart by a first value that is not 1", () => {
    const points: StoredCellValue[][] = [
      [4, 45000],
      [2, 45000.5],
      [3, 45005],
    ];
    const product = (closed: string): CellValue[] => spilledBeside(`=ROLLING(A1:A3,"1D",PRODUCT,0,B1:B3,${closed})`, points).map((row) => row[0] ?? "");
    assert.deepEqual(product('"right"'), [4, 8, 3]);
    assert.deepEqual(product('"left"'), [1, 4, 1]);
  });
  it("answers pandas' sum and count of nothing, and NaN for the rest", () => {
    assert.deepEqual(rolled("SUM"), [0, 1, 0]);
    assert.deepEqual(rolled("COUNT"), [0, 1, 0]);
    assert.deepEqual(rolled("COUNTA"), [0, 1, 0]);
    assert.deepEqual(rolled("PRODUCT"), [1, 1, 1]);
    assert.deepEqual(rolled("COUNTBLANK"), [0, 0, 0]);
    assert.deepEqual(rolled("PRODUCT", '"right"'), [1, 2, 3]);
    ["MAX", "MIN", "AVERAGE", "MEDIAN"].forEach((aggregate) => assert.deepEqual(rolled(aggregate), ["#N/A", 1, "#N/A"], aggregate));
    assert.deepEqual(rolled("STDEV"), ["#N/A", "#DIV/0!", "#N/A"]);
    assert.deepEqual(rolled("MAX", '"neither"'), ["#N/A", 1, "#N/A"]);
  });
  it("still calls a LAMBDA on one blank cell", () => {
    assert.deepEqual(rolled("LAMBDA(x, ROWS(x))"), [1, 1, 1]);
    assert.deepEqual(rolled("LAMBDA(x, SUM(x))"), [0, 1, 0]);
  });
  it("leaves windows with points, and min_periods above 0, as they were", () => {
    assert.deepEqual(rolled("MAX", '"right"'), [1, 2, 3]);
    assert.deepEqual(rolled("MAX", '"both"'), [1, 2, 3]);
    assert.deepEqual(rolled("MAX", '"left"', "1"), ["#N/A", 1, "#N/A"]);
    assert.deepEqual(rolled("COUNTA", '"left"', "1"), ["#N/A", 1, "#N/A"]);
  });
});
