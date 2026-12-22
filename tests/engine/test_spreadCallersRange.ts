// The callers of the sample and population spreads at both ends of the double range (#339), against exact Fractions
// (tests/tools/generate_spread_callers_range_reference.py): a sample with a value past the plain scale is worked
// exactly, so each ratio and spread is the exact one rounded once; VAR.PARAM and CVAR add a mean to a spread times a
// normal factor, so they are held to a few units of their terms.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cohenD, hedgesG } from "../../src/engine/functions/effect-sizes-math.ts";
import { exactSampleStdev, needsExactWork, scaledRoot } from "../../src/engine/functions/exact-sample-statistics-math.ts";
import { ratio } from "../../src/engine/functions/exactRational.ts";
import { conditionalVar, marketBeta, parametricVar, sharpeRatio, volatility } from "../../src/engine/functions/risk-metrics-math.ts";
import { withConstantColumn } from "../../src/engine/functions/irls-math.ts";
import { fitQuantile } from "../../src/engine/functions/quantreg-math.ts";
import { coefficientOfVariation, standardError } from "../../src/engine/functions/robust-statistics-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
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
// A mean and a spread, each rounded once, added: each term is a few units from exact, and an answer among the
// subnormals rounds to their spacing.
const TERM_UNITS = 4;
const UNIT = Number.EPSILON;
// Past the engine's argument limit for a spread call.
const MANY_ROWS = 80_002;

const RULES: Record<string, (reference: ReferenceCase) => Answer> = {
  SEM: ({ values }) => standardError([...values]),
  VOLATILITY: ({ values, periods = 1 }) => volatility(values, periods),
  SHARPE: ({ values, periods = 1 }) => sharpeRatio(values, 0, periods),
  VARIATION: ({ values }) => coefficientOfVariation([...values]),
  "CAPM.BETA": ({ values, other = [] }) => marketBeta(values, other),
  "COHEN.D": ({ values, other = [], paired = false }) => cohenD(values, other, paired),
  "HEDGES.G": ({ values, other = [], paired = false }) => hedgesG(values, other, paired),
};

const isNumError = (answer: Answer): boolean => isSpreadsheetErrorValue(answer) && answer.code === "#NUM!";

/** The exact answer rounded once, or #NUM! where it is past the largest double. */
function assertRoundedOnce(answer: Answer, expected: number | null | undefined, label: string): void {
  if (expected === null || expected === undefined) return assert.ok(isNumError(answer), `${label}: past the largest double, got ${String(answer)}`);
  assert.equal(answer, expected, label);
}

// The fit answers a value past the largest double as an infinity, which the worksheet shows as #NUM!.
const isPastLargest = (answer: Answer): boolean => isNumError(answer) || answer === Number.POSITIVE_INFINITY || answer === Number.NEGATIVE_INFINITY;

function assertWithinTerms(answer: Answer, expected: number | null | undefined, scale: number | null | undefined, label: string): void {
  if (expected === null || expected === undefined) return assert.ok(isPastLargest(answer), `${label}: ${String(answer)}`);
  assert.ok(typeof answer === "number" && Number.isFinite(answer), `${label}: ${JSON.stringify(answer)}`);
  const allowed = Math.max(TERM_UNITS * UNIT * (scale ?? Number.NaN), Number.MIN_VALUE);
  assert.ok(Math.abs(answer - expected) <= allowed, `${label}: ${answer} against ${expected} at terms of ${scale}`);
}

const labelOf = ({ name, values, other, periods, paired }: ReferenceCase): string =>
  `${name}(${values.join(",")}${other ? `; ${other.join(",")}` : ""}) periods ${periods ?? "-"} paired ${String(paired ?? "-")}`;

describe("the spreads' callers against exact Fractions, at both ends of the double range", () => {
  it("answer each ratio and spread as the exact one rounded once", () => {
    CASES.filter(({ name }) => name in RULES).forEach((reference) =>
      assertRoundedOnce(RULES[reference.name]?.(reference) ?? Number.NaN, reference.expected, labelOf(reference)),
    );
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
  it("answers through the worksheet", () => {
    assert.equal(formulaValue("=SHARPE({1E-200,2E-200},0,1)"), 2.1213203435596424);
    assert.equal(formulaValue("=CAPM.BETA({0,3E-162},{0,3E-162})"), 1);
    assert.equal(formulaValue("=COHEN.D({0,3.2E-162},{3.2E-162,3.2E-162})"), -1);
    assert.equal(formulaValue("=VARIATION({5E-324,2E-323})"), 0.6);
    assert.equal(formulaValue("=VOLATILITY({1E-200,2E-200},1)"), 7.071067811865475e-201);
    assert.equal(formulaValue("=SEM({-1.5E308,1.5E308})"), 1.5e308);
  });

  it("keeps CAPM.BETA({0,1E200},{0,1}) at 1E200 and a series against itself at 1, at any scale", () => {
    assert.equal(formulaValue("=CAPM.BETA({0,1E200},{0,1})"), 1e200);
    const base = 1.9 * 2 ** 700;
    const copies = Array.from({ length: 100_000 }, (_, at) => (at === 0 ? base + 2 ** 648 : base));
    assert.equal(marketBeta(copies, copies), 1);
    [1e-300, 1e-160, 1, 1e160, 1e300].forEach((scale) => assert.equal(marketBeta([0, 3 * scale, scale], [0, 3 * scale, scale]), 1, String(scale)));
  });

  it("gives CVAR's far tail the sign of a loss, and VAR.PARAM at the median the exact mean", () => {
    const normal = 2 ** -1022;
    const answer = conditionalVar([7.25 * normal, 8.25 * normal, 9.25 * normal], 1 - 2 ** -53, "parametric");
    assert.ok(typeof answer === "number" && answer < 0, String(answer));
    assert.equal(parametricVar([-1e-200, 1e-220, 1e-200], 0.5), 1e-220 / 3);
  });

  it("answers #DIV/0! where the exact ratio has no spread or no mean, and corrects paired HEDGES.G", () => {
    ["=VARIATION({-1E200,1E200})", "=CAPM.BETA({1,2},{1E200,1E200})", "=COHEN.D({1E200,1E200},{0,0})", "=HEDGES.G({1E200,1E200},{0,0},TRUE)"].forEach(
      (formula) => assert.equal(formulaValue(formula), "#DIV/0!", formula),
    );
    assert.equal(hedgesG([0, 3.2e-162], [3.2e-162, 3.2e-162], true), -4 / 7);
  });

  it("keeps main's SHARPE for returns inside the band, whatever the excess over the level", () => {
    const b = 2 ** -400;
    assert.equal(sharpeRatio([b, 1.5 * b], b, 1), 0.7071067811865475);
    // The band's top is inside it: the exact path would round this one the other way.
    assert.equal(sharpeRatio([0, 2 ** 400], 0, 1), 0.7071067811865475);
  });

  it("answers MARGINOFERROR as t·s/√n with the spread worked exactly", () => {
    assert.equal(formulaValue("=MARGINOFERROR({0,5E-324},0.95)"), 6 * Number.MIN_VALUE);
    const huge = formulaValue("=MARGINOFERROR({-1.5E308,1.5E308},0.25)");
    assert.ok(typeof huge === "number" && Math.abs(huge / (1.5e308 * Math.tan(Math.PI / 8)) - 1) < 1e-14, String(huge));
    assert.deepEqual(formulaValue("=MARGINOFERROR({1E-200,1E-200},0.95)"), formulaValue("=MARGINOFERROR({1,1},0.95)"));
  });

  it("answers DESCRIBE's std through the worksheet spread", () => {
    assert.equal(formulaValue("=INDEX(DESCRIBE({1E-200;2E-200}),3,2)"), 7.071067811865475e-201);
  });
});

describe("QUANTREG's bandwidth, which scales with y", () => {
  const PREDICTOR = [0, 1, 2, 3, 4, 0, 1, 2, 3, 4];
  const bandwidthAt = (one: number): number | null => {
    const fit = fitQuantile(withConstantColumn([0, 0, 0, 0, 0, one, one, one, one, one], [PREDICTOR]), 0.5);
    return isSpreadsheetErrorValue(fit) ? null : fit.bandwidth;
  };

  it("is the bandwidth at scale 1 times the power of two y carries, rounded once", () => {
    const atOne = bandwidthAt(1);
    assert.ok(atOne !== null);
    [-1000, -600, 600, 1000].forEach((power) => assert.equal(bandwidthAt(2 ** power), atOne * 2 ** power, String(power)));
    assert.equal(bandwidthAt(Number.MIN_VALUE), 2 * Number.MIN_VALUE);
  });

  it("takes σ and the residuals' spread each at its own scale, so a tiny one is not erased by a huge one", () => {
    const mixed = (huge: number, tiny: number): number | SpreadsheetError => {
      const fit = fitQuantile(withConstantColumn([-huge, -tiny, -tiny, -tiny, 0, 0, tiny, tiny, tiny, huge], [[0, 1, 2, 3, 4, 4, 3, 2, 1, 0]]), 0.5);
      return isSpreadsheetErrorValue(fit) ? fit : fit.bandwidth;
    };
    assert.equal(mixed(1e150, 1e-200), 4.5264500855447466e-200);
    assert.equal(mixed(2 ** 1020, 2 ** -1060), 3.6641e-319);
  });

  it("answers a fit of many rows without spreading them into one call", () => {
    const ys = Array.from({ length: MANY_ROWS }, (_, at) => (at < 2 ? 0 : at % 4 < 2 ? 1e-150 : -1e-150));
    const fit = fitQuantile(withConstantColumn(ys, [ys.map((_, at) => at % 2)]), 0.5);
    assert.ok(!isSpreadsheetErrorValue(fit) && fit.bandwidth > 0 && Number.isFinite(fit.bandwidth));
  });
});

describe("needsExactWork and scaledRoot", () => {
  it("send a sample with a finite value past the plain scale to the exact work", () => {
    [
      [1e-200, 2e-200],
      [0, 1e300],
      [Number.MIN_VALUE, 1],
      [-1e-121, 1],
    ].forEach((values) => assert.ok(needsExactWork(values), values.join(",")));
  });

  it("keep the plain arithmetic within it, for zeros, a non-finite value and no values", () => {
    [[1, 2, 3], [0, 0], [1e-100, 1e100], [1e-200, Number.NaN], [1e300, Number.POSITIVE_INFINITY], []].forEach((values) =>
      assert.ok(!needsExactWork(values), values.join(",")),
    );
  });

  it("carry a root with its power apart, rounded once at any scale", () => {
    const tiny = exactSampleStdev([0, Number.MIN_VALUE]);
    assert.equal(timesPowerOfTwo(tiny.mantissa, tiny.exponent), Number.MIN_VALUE);
    assert.equal(tiny.mantissa, Math.SQRT1_2 * 2 ** (-1074 - tiny.exponent));
    assert.deepEqual(scaledRoot(ratio(0n, 1n), 0), { mantissa: 0, exponent: 0 });
    const huge = scaledRoot(ratio(4n ** 600n, 1n), 0);
    assert.equal(huge.mantissa * 2 ** (huge.exponent - 600), 1);
  });
});
