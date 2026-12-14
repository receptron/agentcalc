/**
 * QUADPROG where the program's own numbers are far from 1: each rounding test must be measured against the terms it
 * compares, never against one scale for the whole program.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { activeSetSearch } from "../../src/engine/functions/active-set-math.ts";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const spilled = (formula: string): CellValue[] => spilledBeside(formula, [[""]]).flat();

describe("QUADPROG with rows and gradients of very different sizes", () => {
  it("follow a small pull along a row whose other coefficient is huge", () => {
    assert.deepEqual(spilled("=QUADPROG({1,0;0,1},{0,-2},{1E11,1},1)"), [0, 1, -1.5]);
    assert.deepEqual(spilled("=QUADPROG({0,0;0,0},{0,-1},{1E11,1},1)"), [0, 1, -1]);
  });

  it("see a small pull beside a huge one as unbounded", () => {
    assert.deepEqual(spilled("=QUADPROG({0,0;0,0},{1E11,-1})"), [NUM_ERROR.code]);
  });

  it("follow a flat direction beside a steep curvature to its box", () => {
    assert.deepEqual(spilled("=QUADPROG({1E6,0;0,0},{0,-1},,,,,{0,1;100000,200000})"), [0, 200000, -200000]);
  });
});

describe("QUADPROG's feasibility in each row's own terms", () => {
  it("find a row missed by a share of a huge bound infeasible", () => {
    assert.deepEqual(spilled("=QUADPROG(1,0,,,{1;1},{0;1},{0,1E10})"), [NA_ERROR.code]);
  });

  it("meet an equality of tiny coefficients", () => {
    assert.deepEqual(spilled("=QUADPROG(1,0,,,1E-10,1E-8)"), [100, 5000]);
  });
});

describe("QUADPROG at the ends of the number range", () => {
  it("reach the optimum from a lower bound of −1E17", () => {
    assert.deepEqual(spilled("=QUADPROG(1,-1,,,,,-1E17)"), [1, -0.5]);
  });

  it("step on when a long move leaves x short of stationary", () => {
    const problem = { q: [[1]], scale: 1, c: [-1], constraints: [] };
    const found = activeSetSearch(problem, { x: [-1e17], drift: [0] });
    assert.ok(found !== "unbounded" && !isSpreadsheetErrorValue(found) && found.x[0] === 1, JSON.stringify(found));
  });

  it("keep the objective finite where Q·x alone would overflow", () => {
    assert.deepEqual(spilled("=QUADPROG(1,-1.4E154)"), [1.4e154, -9.8e307]);
  });
});
