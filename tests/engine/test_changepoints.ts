// CHANGEPOINTS, which Excel and Google Sheets do not have, against ruptures 1.1.10 (fixtures/changepoints-reference.json,
// from tests/tools/generate_changepoints_reference.py): the breakpoints must be identical and the segmentation's L2
// cost within 1e-9, as the issue asks.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { l2Cost } from "../../src/engine/functions/changepoint-cost-math.ts";
import { changepoints, totalCost, type ChangepointMethod } from "../../src/engine/functions/changepoint-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { isNumberList } from "./pandasReference.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

const TOLERANCE = 1e-9;

interface ChangepointCase {
  values: number[];
  method: ChangepointMethod;
  amount: number;
  minSize: number;
  breakpoints: number[];
  cost: number;
}

const isMethod = (value: unknown): value is ChangepointMethod => value === "pelt" || value === "binseg" || value === "dynp";
const isChangepointCase = (value: unknown): value is ChangepointCase =>
  isObject(value) &&
  isMethod(Reflect.get(value, "method")) &&
  ["values", "breakpoints"].every((name) => isNumberList(Reflect.get(value, name))) &&
  ["amount", "minSize", "cost"].every((name) => typeof Reflect.get(value, name) === "number");

const allCases = referenceCases("changepoints-reference.json", isChangepointCase);

const label = (reference: ChangepointCase): string =>
  `${reference.method} ${reference.amount}, min_size ${reference.minSize}, ${reference.values.length} points`;

describe("CHANGEPOINTS against ruptures", () => {
  allCases.forEach((reference) => {
    it(label(reference), () => {
      const cost = l2Cost(reference.values);
      const breakpoints = changepoints(cost, reference.values.length, reference.method, reference.amount, reference.minSize);
      assert.deepEqual(breakpoints, reference.breakpoints);
      const total = totalCost(cost, reference.breakpoints);
      assert.ok(Math.abs(total - reference.cost) <= TOLERANCE * Math.max(1, Math.abs(reference.cost)), `${total} vs ${reference.cost}`);
    });
  });
});

/** The spreadsheet name of the column numbered `index` from 1: A, …, Z, AA, … */
const columnName = (index: number): string => (index <= 0 ? "" : columnName(Math.floor((index - 1) / 26)) + String.fromCodePoint(65 + ((index - 1) % 26)));

describe("CHANGEPOINTS in a sheet", () => {
  const reference = allCases.find((candidate) => candidate.method === "pelt" && candidate.amount === 10 && candidate.values.length === 100);

  it("spills where each new segment starts, counted from 1, down a column and across a row", () => {
    assert.ok(reference);
    const starts = reference.breakpoints.slice(0, -1).map((breakpoint) => breakpoint + 1);
    const column = spilledBeside(
      '=CHANGEPOINTS(A1:A100, "pelt", 10)',
      reference.values.map((value) => [value]),
    );
    assert.deepEqual(
      column,
      starts.map((start) => [start]),
    );
    const row = spilledBeside(`=CHANGEPOINTS(A1:${columnName(reference.values.length)}1, "PELT", 10)`, [reference.values]);
    assert.deepEqual(row, [starts]);
  });
});
