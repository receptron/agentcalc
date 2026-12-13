// STL and MSTL, which Excel and Google Sheets do not have, against statsmodels 0.15.0 (fixtures/stl-reference.json,
// from tests/tools/generate_stl_reference.py). STL runs a fixed number of LOESS passes, so every part is pinned at
// the 1e-9 the issue asks. MSTL's "auto" lambda comes from the existing Box-Cox search, which agrees with scipy's
// at an equal likelihood but not to the last digit: its parts are pinned tightly at scipy's lambda.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boxcoxLambda } from "../../src/engine/functions/power-lambda-math.ts";
import { boxcoxLogLikelihood } from "../../src/engine/functions/power-transforms-math.ts";
import { mstlDecompose, type MstlOptions } from "../../src/engine/functions/mstl-math.ts";
import { stlOf, type StlOptions } from "../../src/engine/functions/stl-math.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

const TOLERANCE = 1e-9;
// The Box-Cox lambda's agreement with scipy, as BOXCOX's own test allows; the parts follow it this closely.
const LAMBDA_TOLERANCE = 1e-7;
const FOLLOWING_TOLERANCE = 1e-6;

interface StlCase {
  kind: "stl";
  y: number[];
  period: number;
  options: { seasonal?: number; trend?: number; low_pass?: number; robust?: boolean };
  fit: { inner_iter?: number; outer_iter?: number };
  trend: number[];
  seasonal: number[];
  resid: number[];
  weights: number[];
}

interface MstlCase {
  kind: "mstl";
  y: number[];
  periods: number[];
  windows: number[] | null;
  lmbda: number | "auto" | null;
  iterate: number;
  robust: boolean;
  kept: number[];
  estimatedLambda: number | null;
  trend: number[];
  seasonal: number[][];
  resid: number[];
  weights: number[];
}

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const hasNumbers = (value: object, names: readonly string[]): boolean => names.every((name) => isNumbers(field(value, name)));
const isStlCase = (value: unknown): value is StlCase =>
  isObject(value) && field(value, "kind") === "stl" && isObject(field(value, "options")) && hasNumbers(value, ["y", "trend", "seasonal", "resid", "weights"]);
const isMstlCase = (value: unknown): value is MstlCase =>
  isObject(value) &&
  field(value, "kind") === "mstl" &&
  Array.isArray(field(value, "seasonal")) &&
  hasNumbers(value, ["y", "periods", "kept", "trend", "resid", "weights"]);

const allCases = referenceCases("stl-reference.json", (value: unknown): value is StlCase | MstlCase => isStlCase(value) || isMstlCase(value));

const near = (actual: readonly number[], expected: readonly number[], tolerance: number): boolean =>
  actual.length === expected.length &&
  actual.every((value, i) => Math.abs(value - (expected[i] ?? Number.NaN)) <= tolerance * Math.max(1, Math.abs(expected[i] ?? 0)));

const stlOptions = (reference: StlCase): StlOptions => ({
  period: reference.period,
  seasonal: reference.options.seasonal,
  trend: reference.options.trend,
  lowPass: reference.options.low_pass,
  robust: reference.options.robust,
  innerIter: reference.fit.inner_iter,
  outerIter: reference.fit.outer_iter,
});

const label = (reference: StlCase): string =>
  `period ${reference.period}, ${reference.y.length} points, ${JSON.stringify({ ...reference.options, ...reference.fit })}`;

describe("STL against statsmodels", () => {
  allCases.filter(isStlCase).forEach((reference) => {
    it(label(reference), () => {
      const parts = stlOf(reference.y, stlOptions(reference));
      assert.ok(!isSpreadsheetErrorValue(parts));
      assert.ok(near(parts.trend, reference.trend, TOLERANCE), "trend");
      assert.ok(near(parts.seasonal, reference.seasonal, TOLERANCE), "seasonal");
      assert.ok(near(parts.resid, reference.resid, TOLERANCE), "resid");
      assert.ok(near(parts.weights, reference.weights, TOLERANCE), "weights");
    });
  });
});

const mstlOptions = (reference: MstlCase, lambda: number | "auto" | undefined): MstlOptions => ({
  periods: reference.periods,
  windows: reference.windows ?? undefined,
  iterate: reference.iterate,
  lambda,
  robust: reference.robust,
});

function assertMstl(reference: MstlCase, lambda: number | "auto" | undefined, tolerance: number): void {
  const parts = mstlDecompose(reference.y, mstlOptions(reference, lambda));
  assert.ok(!isSpreadsheetErrorValue(parts));
  assert.deepEqual(parts.periods, reference.kept);
  assert.ok(near(parts.trend, reference.trend, tolerance), "trend");
  parts.seasonals.forEach((seasonal, i) => assert.ok(near(seasonal, reference.seasonal[i] ?? [], tolerance), `seasonal ${parts.periods[i]}`));
  assert.ok(near(parts.resid, reference.resid, tolerance), "resid");
  assert.ok(near(parts.weights, reference.weights, tolerance), "weights");
}

describe("MSTL against statsmodels", () => {
  allCases.filter(isMstlCase).forEach((reference) => {
    const name = `periods ${JSON.stringify(reference.periods)}, ${reference.y.length} points, lambda ${String(reference.lmbda)}`;
    if (reference.lmbda !== "auto") {
      it(name, () => assertMstl(reference, reference.lmbda ?? undefined, TOLERANCE));
      return;
    }
    it(`${name}: at scipy's lambda, and the engine's own lambda at an equal likelihood`, () => {
      const scipyLambda = reference.estimatedLambda ?? Number.NaN;
      assertMstl(reference, scipyLambda, TOLERANCE);
      const lambda = boxcoxLambda(reference.y);
      assert.ok(typeof lambda === "number" && Math.abs(lambda - scipyLambda) <= LAMBDA_TOLERANCE, String(lambda));
      assert.ok(boxcoxLogLikelihood(reference.y, lambda) >= boxcoxLogLikelihood(reference.y, scipyLambda) - TOLERANCE);
      assertMstl(reference, "auto", FOLLOWING_TOLERANCE);
    });
  });
});

/** What `formula` spills, with `rows` on sheet Y. */
function spill(formula: string, rows: readonly (readonly number[])[]): CellValue[][] {
  const data = [
    { name: "Y", data: rows.map((row) => row.map((value) => ({ v: value }))) },
    { name: "F", data: [[{ v: formula }]] },
  ];
  return new SpreadsheetEngine().calculateWorkbook(data).at(-1)?.data ?? [];
}

describe("STL and MSTL in a sheet", () => {
  const reference = allCases.filter(isStlCase).find((candidate) => candidate.period === 12 && candidate.y.length === 97);

  it("spills statsmodels' parts under a header, the same down a column as across a row", () => {
    if (!reference) throw new Error("no period-12 case in the fixture");
    const column = spill(
      `=STL(Y!A1:A${reference.y.length}, 12, , 13)`,
      reference.y.map((value) => [value]),
    );
    assert.deepEqual(column[0], ["trend", "seasonal", "resid", "weights"]);
    const numbers = column.slice(1).map((row) => row.map(Number));
    assert.ok(
      near(
        numbers.map((row) => row[0] ?? 0),
        reference.trend,
        TOLERANCE,
      ),
    );
    assert.ok(
      near(
        numbers.map((row) => row[1] ?? 0),
        reference.seasonal,
        TOLERANCE,
      ),
    );
    const row = spill(`=STL(Y!A1:CS1, 12, , 13)`, [reference.y]);
    assert.deepEqual(
      row,
      column[0]?.map((_, i) => column.map((line) => line[i])),
    );
  });
});
