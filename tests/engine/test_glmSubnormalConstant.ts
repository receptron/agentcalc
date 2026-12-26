// GLM's constant-only binomial identity fit taken on its failures, on a column far above 1: its coefficient rounds once
// from the exact count totals in the column's own units, where restoring the units after rounding in the fit's would
// round a subnormal coefficient twice (tests/tools/generate_glm_subnormal_constant_reference.py), and its interval
// still holds it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { exactlyRestoredRow } from "../../src/engine/functions/exact-coefficient-row-math.ts";
import { ratio } from "../../src/engine/functions/exactRational.ts";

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

interface IntervalCase {
  exact: number[];
  reach: number;
  ends: number[];
}

const isIntervalCase = (value: unknown): value is IntervalCase =>
  isRow(field(value, "exact")) && typeof field(value, "reach") === "number" && isRow(field(value, "ends"));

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

  it("answers #NUM! at an interval end past the largest double, on either side", () => {
    [5e-309, -5e-309].forEach((entry) => {
      const row = spilledBeside('=GLM(A1:A2,B1:B2,"binomial","identity",FALSE,,,C1:C2)', [
        [3, entry, 4],
        [3, entry, 4],
      ])[1];
      assert.ok(typeof row?.[1] === "number" && Number.isFinite(row[1]));
      assert.equal(entry > 0 ? row?.[6] : row?.[5], "#NUM!");
    });
  });

  it("keeps the coefficient within its interval", () => {
    cases.forEach((reference) => {
      const [, coefficient, , , , lower, upper] = coefficientRow(reference, "TRUE");
      assert.ok(typeof coefficient === "number" && typeof lower === "number" && typeof upper === "number");
      assert.ok(lower <= coefficient && coefficient <= upper, `${lower} ${coefficient} ${upper}`);
    });
  });
});

describe("an exactly known coefficient's interval", () => {
  it("rounds each end once from the exact coefficient and the reach", () => {
    referenceCases("exact-coefficient-interval-reference.json", isIntervalCase).forEach(({ exact, reach, ends }) => {
      const [numerator, denominator] = exact.map(BigInt);
      const row = exactlyRestoredRow(["x", 0, 1, 0, 1, 0, 0], ratio(numerator ?? 0n, denominator ?? 1n), reach, 0);
      assert.deepEqual(row.slice(5), ends);
    });
  });
});
