// The callers of the sample and population spreads at both ends of the double range (#339), against exact Fractions
// (tests/tools/generate_spread_callers_range_reference.py): VOLATILITY, SHARPE, SEM, VARIATION, VAR.PARAM, CVAR,
// CAPM.BETA, COHEN.D and HEDGES.G, each worked at unit scale where its squared deviations leave the double range.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cohenD, hedgesG } from "../../src/engine/functions/effect-sizes-math.ts";
import { conditionalVar, marketBeta, parametricVar, sharpeRatio, volatility } from "../../src/engine/functions/risk-metrics-math.ts";
import { coefficientOfVariation, standardError } from "../../src/engine/functions/robust-statistics-math.ts";
import { sampleSquaredDeviations } from "../../src/engine/functions/statistical-math.ts";
import { atUnitScale, squaresFallAmongSubnormals, squaresLeaveRange } from "../../src/engine/functions/unit-scale-math.ts";
import type { SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { doubleStepsBetween } from "./doubleSteps.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";

type Answer = number | SpreadsheetError;

interface ReferenceCase {
  name: string;
  values: number[];
  other?: number[];
  periods?: number;
  paired?: boolean;
  confidence?: number;
  expected?: number | null;
  varParam?: number | null;
  cvar?: number | null;
  varParamScale?: number | null;
  cvarScale?: number | null;
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, "name") === "string" && Array.isArray(Reflect.get(value, "values"));

const CASES = referenceCases("spread-callers-range-reference.json", isReferenceCase);
// A ratio or spread rounds its mean, its spread and their quotient, each once.
const RATIO_STEPS = 3;
// VAR.PARAM and CVAR add a double mean to a double spread times the normal factor: each term is a few units from
// exact, and an answer among the subnormals rounds to their spacing.
const TERM_UNITS = 4;
const UNIT = Number.EPSILON;

const RULES: Record<string, (reference: ReferenceCase) => Answer> = {
  SEM: ({ values }) => standardError([...values]),
  VOLATILITY: ({ values, periods = 1 }) => volatility(values, periods),
  SHARPE: ({ values, periods = 1 }) => sharpeRatio(values, 0, periods),
  VARIATION: ({ values }) => coefficientOfVariation([...values]),
  "CAPM.BETA": ({ values, other = [] }) => marketBeta(values, other),
  "COHEN.D": ({ values, other = [], paired = false }) => cohenD(values, other, paired),
  "HEDGES.G": ({ values, other = [], paired = false }) => hedgesG(values, other, paired),
};

function assertWithinSteps(answer: Answer, expected: number | null | undefined, label: string, steps: number): void {
  if (expected === null || expected === undefined) {
    assert.ok(typeof answer !== "number" || !Number.isFinite(answer), `${label}: past the largest double, got ${String(answer)}`);
    return;
  }
  assert.ok(typeof answer === "number", `${label}: ${JSON.stringify(answer)}`);
  const apart = doubleStepsBetween(answer, expected);
  assert.ok(apart <= steps, `${label}: ${answer} is ${apart} steps from ${expected}`);
}

function assertWithinTerms(answer: Answer, expected: number | null | undefined, scale: number | null | undefined, label: string): void {
  if (expected === null || expected === undefined || scale === null || scale === undefined) return assertWithinSteps(answer, expected, label, 0);
  assert.ok(typeof answer === "number", `${label}: ${JSON.stringify(answer)}`);
  const allowed = Math.max(TERM_UNITS * UNIT * scale, Number.MIN_VALUE);
  assert.ok(Math.abs(answer - expected) <= allowed, `${label}: ${answer} against ${expected} at terms of ${scale}`);
}

describe("the spreads' callers against exact Fractions, at both ends of the double range", () => {
  it("answer each ratio and spread within the steps of their own roundings", () => {
    CASES.filter(({ name }) => name in RULES).forEach((reference) => {
      const label = `${reference.name}(${reference.values.join(",")}${reference.other ? `; ${reference.other.join(",")}` : ""}) p=${reference.periods ?? ""}`;
      assertWithinSteps(RULES[reference.name]?.(reference) ?? Number.NaN, reference.expected, label, RATIO_STEPS);
    });
  });

  it("answer VAR.PARAM and CVAR within a few units of their terms", () => {
    CASES.filter(({ name }) => name === "NORMAL.FIT").forEach(({ values, confidence = 0, varParam, cvar, varParamScale, cvarScale }) => {
      const label = `(${values.join(",")}) at ${confidence}`;
      assertWithinTerms(parametricVar(values, confidence), varParam, varParamScale, `VAR.PARAM${label}`);
      assertWithinTerms(conditionalVar(values, confidence, "parametric"), cvar, cvarScale, `CVAR${label}`);
    });
  });
});

describe("the issue's cases (#339)", () => {
  it("answers through the worksheet where the squares fall among the subnormals", () => {
    assert.equal(formulaValue("=SHARPE({1E-200,2E-200},0,1)"), sharpeRatio([1e-200, 2e-200], 0, 1));
    assert.equal(formulaValue("=CAPM.BETA({0,3E-162},{0,3E-162})"), 1);
    assert.equal(formulaValue("=COHEN.D({0,3.2E-162},{3.2E-162,3.2E-162})"), -1);
    assert.equal(formulaValue("=VARIATION({5E-324,2E-323})"), coefficientOfVariation([5e-324, 2e-323]));
    assert.equal(formulaValue("=VOLATILITY({1E-200,2E-200},1)"), volatility([1e-200, 2e-200], 1));
  });

  it("gives CVAR's far tail the sign of a loss where the spread is among the subnormals", () => {
    const normal = 2 ** -1022;
    const answer = conditionalVar([7.25 * normal, 8.25 * normal, 9.25 * normal], 1 - 2 ** -53, "parametric");
    assert.ok(typeof answer === "number" && answer < 0, String(answer));
  });

  it("keeps CAPM.BETA({0,1E200},{0,1}) at 1E200 and a series against itself at 1, at any scale", () => {
    assert.equal(formulaValue("=CAPM.BETA({0,1E200},{0,1})"), 1e200);
    const base = 1.9 * 2 ** 700;
    const copies = Array.from({ length: 100_000 }, (_, at) => (at === 0 ? base + 2 ** 648 : base));
    assert.equal(marketBeta(copies, copies), 1);
    [1e-300, 1e-160, 1, 1e160, 1e300].forEach((scale) => assert.equal(marketBeta([0, 3 * scale, scale], [0, 3 * scale, scale]), 1, String(scale)));
  });
});

describe("squaresLeaveRange and atUnitScale", () => {
  const squaresOf = (values: number[]): number => sampleSquaredDeviations(values);

  it("say the squares left the range among the subnormals and past the largest double", () => {
    [
      [1e-200, 2e-200],
      [5e-324, 1e-323, 0],
      [-1e200, 1e200],
      [0, 1.5e308],
    ].forEach((values) => assert.ok(squaresLeaveRange(values, squaresOf(values)), values.join(",")));
    assert.ok(squaresFallAmongSubnormals([1e-200, 2e-200], squaresOf([1e-200, 2e-200])));
    assert.ok(!squaresFallAmongSubnormals([-1e200, 1e200], squaresOf([-1e200, 1e200])));
  });

  it("keep them in range for plain values, a constant, a non-finite value and an empty list", () => {
    [[1, 2, 3], [1e-150, 3e-150], [1e150, 3e150], [7e-310, 7e-310], [1, Number.NaN], [1e-200, Number.POSITIVE_INFINITY], []].forEach((values) =>
      assert.ok(!squaresLeaveRange(values, squaresOf(values)), values.join(",")),
    );
  });

  it("shift every value by the same power of two, exactly", () => {
    const values = [1e-200, -3e-200, 5e-324];
    const shifted = atUnitScale(values, -660);
    shifted.forEach((value, at) => assert.equal(value * 2 ** -400 * 2 ** -260, values[at]));
    assert.deepEqual(atUnitScale([0, 0]), [0, 0]);
  });
});
