// GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE against PySAL inequality 1.2.0, pandas 3.1.2 and the R ineq /
// reldist / rle formulas written out. Fixture: tests/tools/generate_concentration_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AGREEMENT = 1e-12;

interface ConcentrationCase {
  values: number[];
  weights: number[];
  cuts: number[];
  gini: number;
  weighted_gini: number;
  lorenz: number[][];
  shares: number[];
  hhi: number;
  theil: number;
  mld: number | null;
  abc: string[];
  runs_source: (number | string)[];
  runs: (number | string)[][];
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isConcentrationCase = (value: unknown): value is ConcentrationCase =>
  isObject(value) && isNumbers(Reflect.get(value, "values")) && typeof Reflect.get(value, "gini") === "number" && Array.isArray(Reflect.get(value, "runs"));

const column = (values: readonly (number | string)[]): string =>
  `{${values.map((value) => (typeof value === "string" ? `"${value}"` : String(value))).join(";")}}`;

function close(actual: CellValue | undefined, expected: number, label: string): void {
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected)),
    `${label}: ${String(actual)} vs ${expected}`,
  );
}

const spilled = (formula: string): CellValue[][] => spilledBeside(formula, [[0]]);

describe("concentration measures against PySAL, pandas and the R formulas", () => {
  referenceCases("concentration-reference.json", isConcentrationCase).forEach((testCase, at) => {
    const values = column(testCase.values);
    it(`case ${at}`, () => {
      close(formulaValue(`=GINI(${values})`), testCase.gini, `GINI ${values}`);
      close(formulaValue(`=GINI(${values}, ${column(testCase.weights)})`), testCase.weighted_gini, `weighted GINI ${values}`);
      close(formulaValue(`=HHI(${column(testCase.shares)})`), testCase.hhi, "HHI");
      close(formulaValue(`=THEIL.INDEX(${values})`), testCase.theil, `THEIL.INDEX ${values}`);
      if (testCase.mld === null) assert.equal(formulaValue(`=THEIL.INDEX(${values}, 1)`), "#NUM!");
      else close(formulaValue(`=THEIL.INDEX(${values}, 1)`), testCase.mld, `THEIL.INDEX L ${values}`);
      const lorenz = spilled(`=LORENZ(${values})`);
      assert.equal(lorenz.length, testCase.lorenz.length);
      testCase.lorenz.forEach(([share = 0, amount = 0], r) => {
        close(lorenz[r]?.[0], share, `LORENZ p ${r}`);
        close(lorenz[r]?.[1], amount, `LORENZ L ${r}`);
      });
      const classes = spilled(`=ABC.CLASS(${values}, {${testCase.cuts.join(",")}})`).map((row) => row[0]);
      assert.deepEqual(classes, testCase.abc);
      assert.deepEqual(spilled(`=RLE(${column(testCase.runs_source)})`), testCase.runs);
    });
  });
});
