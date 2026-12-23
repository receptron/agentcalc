// HAMILTON.FILTER against statsmodels' hamilton_filter. Fixture: tests/tools/generate_hamilton_filter_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

const AGREEMENT = 1e-9;

interface HamiltonCase {
  values: number[];
  h: number;
  p: number;
  trend: number[];
  cycle: number[];
}

const isHamiltonCase = (value: unknown): value is HamiltonCase => isObject(value) && Array.isArray(Reflect.get(value, "cycle"));

const close = (actual: unknown, expected: number, label: string): void =>
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected)),
    `${label}: ${String(actual)} vs ${expected}`,
  );

describe("HAMILTON.FILTER against statsmodels' hamilton_filter", () => {
  referenceCases("hamilton-filter-reference.json", isHamiltonCase).forEach((testCase, at) => {
    it(`case ${at}: ${testCase.values.length} values, h ${testCase.h}, p ${testCase.p}`, () => {
      const rows = spilledBeside(`=HAMILTON.FILTER({${testCase.values.join(";")}}, ${testCase.h}, ${testCase.p})`, [[0]]).slice(1);
      const missing = testCase.h + testCase.p - 1;
      assert.equal(rows.length, testCase.values.length);
      assert.deepEqual(
        rows.slice(0, missing),
        Array.from({ length: missing }, () => ["#N/A", "#N/A"]),
      );
      rows.slice(missing).forEach((row, i) => {
        close(row[0], testCase.trend[i] ?? Number.NaN, `trend ${i}`);
        close(row[1], testCase.cycle[i] ?? Number.NaN, `cycle ${i}`);
      });
    });
  });
});
