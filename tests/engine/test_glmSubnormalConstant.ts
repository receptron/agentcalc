// GLM's constant-only binomial identity fit taken on its failures, on a column far above 1: its coefficient rounds once
// from the exact count totals in the column's own units, where restoring the units after rounding in the fit's would
// round a subnormal coefficient twice (tests/tools/generate_glm_subnormal_constant_reference.py), and its interval
// still holds it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import type { CellValue } from "../../src/engine/types.ts";

interface SubnormalCase {
  copies: number;
  rows: number[][];
  coefficient: number;
}

const field = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined);
const isRow = (row: unknown): row is number[] => Array.isArray(row) && row.every((cell) => typeof cell === "number");
const isSubnormalCase = (value: unknown): value is SubnormalCase => {
  const rows = field(value, "rows");
  return typeof field(value, "copies") === "number" && typeof field(value, "coefficient") === "number" && Array.isArray(rows) && rows.every(isRow);
};

const coefficientRow = ({ copies, rows }: SubnormalCase, summary: string): CellValue[] => {
  const all = Array.from({ length: copies }, () => rows).flat();
  const n = all.length;
  return spilledBeside(`=GLM(A1:A${n},B1:B${n},"binomial","identity",FALSE,,${summary},C1:C${n})`, all)[1] ?? [];
};

describe("GLM's constant-only binomial identity coefficient on a column far above 1", () => {
  const cases = referenceCases("glm-subnormal-constant-reference.json", isSubnormalCase);

  it("rounds once from the exact count totals, in the column's units", () => {
    cases.forEach((reference) => assert.equal(coefficientRow(reference, "TRUE")[1], reference.coefficient, JSON.stringify(reference.rows[0])));
  });

  it("answers the same coefficient without the summary rows", () => {
    cases.slice(0, 2).forEach((reference) => assert.equal(coefficientRow(reference, "FALSE")[1], reference.coefficient));
  });

  it("keeps the coefficient within its interval", () => {
    cases.forEach((reference) => {
      const [, coefficient, , , , lower, upper] = coefficientRow(reference, "TRUE");
      assert.ok(typeof coefficient === "number" && typeof lower === "number" && typeof upper === "number");
      assert.ok(lower <= coefficient && coefficient <= upper, `${lower} ${coefficient} ${upper}`);
    });
  });
});
