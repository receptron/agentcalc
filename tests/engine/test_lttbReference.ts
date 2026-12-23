// LTTB against DuckDB's lttb aggregate. Fixture: tests/tools/generate_lttb_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

interface LttbCase {
  x: number[];
  y: number[];
  n: number;
  points: number[][];
}

const isLttbCase = (value: unknown): value is LttbCase => isObject(value) && Array.isArray(Reflect.get(value, "points"));

const column = (values: readonly number[]): string => `{${values.join(";")}}`;

describe("LTTB against DuckDB's lttb", () => {
  referenceCases("lttb-reference.json", isLttbCase).forEach((testCase, at) => {
    it(`case ${at}: ${testCase.x.length} points to ${testCase.n}`, () => {
      assert.deepEqual(spilledBeside(`=LTTB(${column(testCase.x)}, ${column(testCase.y)}, ${testCase.n})`, [[0]]), testCase.points);
    });
  });
});
