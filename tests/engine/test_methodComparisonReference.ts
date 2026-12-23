// BLANDALTMAN, DEMING and PASSING.BABLOK against BlandAltmanLeh's formulas, the Deming closed form (checked against
// scipy.odr) and Passing and Bablok's procedure, written out. Fixture: tests/tools/generate_method_comparison_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AGREEMENT = 1e-10;

interface ComparisonCase {
  x: number[];
  y: number[];
  ci: number;
  ratio: number;
  bland_altman: number[][];
  deming: number[][];
  passing_bablok: number[][];
}

const isComparisonCase = (value: unknown): value is ComparisonCase =>
  isObject(value) && Array.isArray(Reflect.get(value, "x")) && Array.isArray(Reflect.get(value, "deming"));

const column = (values: readonly number[]): string => `{${values.join(";")}}`;
const body = (formula: string): CellValue[][] =>
  spilledBeside(formula, [[0]])
    .slice(1)
    .map((row) => row.slice(1));

function closeRows(actual: readonly CellValue[][], expected: readonly number[][], label: string): void {
  assert.equal(actual.length, expected.length, label);
  expected.forEach((row, r) =>
    row.forEach((value, c) => {
      const got = actual[r]?.[c];
      assert.ok(typeof got === "number" && Math.abs(got - value) <= AGREEMENT * Math.max(1, Math.abs(value)), `${label} ${r},${c}: ${String(got)} vs ${value}`);
    }),
  );
}

describe("method comparison against its references", () => {
  referenceCases("method-comparison-reference.json", isComparisonCase).forEach((testCase, at) => {
    it(`case ${at}`, () => {
      const [x, y] = [column(testCase.x), column(testCase.y)];
      closeRows(body(`=BLANDALTMAN(${x}, ${y}, ${testCase.ci})`), testCase.bland_altman, "BLANDALTMAN");
      closeRows(body(`=DEMING(${x}, ${y}, ${testCase.ratio})`), testCase.deming, "DEMING");
      closeRows(body(`=PASSING.BABLOK(${x}, ${y}, ${testCase.ci})`), testCase.passing_bablok, "PASSING.BABLOK");
    });
  });
});
