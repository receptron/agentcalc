// TAYLOR of TANH(polynomial) against the exact recurrence in mpmath (tests/tools/generate_tanh_series_reference.py):
// both signs, starts where TANH rounds to ±1 and where sinh/cosh overflow, steep and subnormal slopes, high orders.
// A coefficient may err by rounding relative to the terms it is a sum of; one past double range makes the cell #NUM!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";

const TERM_ROUNDING = 1e-11;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

interface Coefficient {
  value: number | null;
  scale: number;
}
interface TanhCase {
  formula: string;
  coefficients: Coefficient[];
}

const isCoefficient = (value: unknown): value is Coefficient =>
  isRecord(value) && (value["value"] === null || typeof value["value"] === "number") && typeof value["scale"] === "number";
const isTanhCase = (value: unknown): value is TanhCase =>
  isRecord(value) && typeof value["formula"] === "string" && Array.isArray(value["coefficients"]) && value["coefficients"].every(isCoefficient);

const loadCases = (): TanhCase[] => {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/tanh-series-reference.json", import.meta.url), "utf8"));
  const cases: unknown = isRecord(parsed) ? parsed["cases"] : undefined;
  if (!Array.isArray(cases) || !cases.every(isTanhCase)) throw new Error("tanh-series-reference.json: unexpected shape");
  return cases;
};

const withinRounding = (actual: unknown, { value, scale }: Coefficient): boolean =>
  typeof actual === "number" && value !== null && Math.abs(actual - value) <= TERM_ROUNDING * scale + Number.MIN_VALUE;

const columnOf = (formula: string): unknown[] => spilledBeside(formula, [[""]]).map(([value]) => value);

const assertCoefficients = (formula: string, coefficients: Coefficient[]): void => {
  const column = columnOf(formula);
  assert.equal(column.length, coefficients.length, formula);
  coefficients.forEach((expected, k) =>
    assert.ok(withinRounding(column[k], expected), `${formula} k=${k}: ${String(column[k])} vs ${JSON.stringify(expected)}`),
  );
};

const atOrder = (formula: string, order: number): string => formula.replace(/, \d+\)$/, `, ${order})`);

describe("TAYLOR of TANH agrees with the exact recurrence (mpmath 1.3.0)", () => {
  const cases = loadCases();
  it("has the fixture's cases", () => assert.ok(cases.length > 0));
  cases.forEach(({ formula, coefficients }) => {
    it(formula, () => {
      const firstOverflow = coefficients.findIndex(({ value }) => value === null);
      if (firstOverflow === -1) {
        assertCoefficients(formula, coefficients);
        return;
      }
      assert.deepEqual(columnOf(formula), ["#NUM!"]);
      assert.deepEqual(columnOf(atOrder(formula, firstOverflow)), ["#NUM!"]);
      assertCoefficients(atOrder(formula, firstOverflow - 1), coefficients.slice(0, firstOverflow));
    });
  });
});
