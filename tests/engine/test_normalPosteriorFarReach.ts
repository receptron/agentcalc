// BAYES.NORMAL's half-width where its t critical value is at or past the cap its quantile search stops at, against
// mpmath (tests/tools/generate_bayes_far_critical_reference.py), and the far-reach rule in both directions.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials } from "./seededRandom.ts";
import { normalPosterior } from "../../src/engine/functions/conjugate-posterior-math.ts";
import { cappedStudentUpperQuantile } from "../../src/engine/functions/distribution-math.ts";
import { farPosteriorReach, logFarCritical, logPosteriorScale } from "../../src/engine/functions/normal-posterior-far-reach-math.ts";
import { normalPosteriorReach } from "../../src/engine/functions/normal-posterior-reach-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

// The search's critical value and the scale each round a few times; mpmath's ends are the exact product rounded once.
const SEARCH_AGREEMENT = 1e-12;
// The log route adds logs near the largest exponent before one exponential, so its error is that sum's rounding.
const LOG_ROUTE_AGREEMENT = 1e-12;
const LOG_SEARCH_CAP = Math.log(Number.MAX_VALUE / 2);
const DECADES_OF_LEVEL = 17;
const DECADES_OF_SHAPE = 300;
const baseSeed = Number(process.env["FAR_REACH_SEED"] ?? 306);

interface EndsCase {
  formula: string;
  data: StoredCellValue[][];
  route: "search" | "log";
  expected: number[];
}
interface ErrorCase {
  formula: string;
  data: StoredCellValue[][];
  error: string;
}
type FarCase = EndsCase | ErrorCase;

const isCellRows = (value: unknown): value is StoredCellValue[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number" || cell === ""));
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isEndsCase = (value: object): value is EndsCase => isNumbers(field(value, "expected")) && ["search", "log"].includes(String(field(value, "route")));
const isErrorCase = (value: object): value is ErrorCase => typeof field(value, "error") === "string";
// Exactly one result variant, so a renamed field fails the fixture rather than dropping its case.
const isFarCase = (value: unknown): value is FarCase =>
  isObject(value) &&
  typeof field(value, "formula") === "string" &&
  isCellRows(field(value, "data")) &&
  [isEndsCase, isErrorCase].filter((isVariant) => isVariant(value)).length === 1;

const cases = referenceCases("bayes-normal-far-critical-reference.json", isFarCase);
const answers = (formula: string, data: StoredCellValue[][]): unknown[] => spilledBeside(formula, data).flat();
const close = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= tolerance * Math.abs(expected);

describe("BAYES.NORMAL where its t critical value is at or past the search's cap, against mpmath", () => {
  cases.filter(isEndsCase).forEach(({ formula, data, route, expected }) => {
    it(`${formula} (${route})`, () => {
      const found = answers(formula, data);
      const tolerance = route === "log" ? LOG_ROUTE_AGREEMENT : SEARCH_AGREEMENT;
      assert.equal(found.length, expected.length);
      expected.forEach((value, index) => assert.ok(close(found[index], value, tolerance), `${index}: ${String(found[index])} vs ${value}`));
    });
  });

  cases.filter(isErrorCase).forEach(({ formula, data, error }) => {
    it(`${formula} passes the largest double`, () => assert.deepEqual(answers(formula, data), [error]));
  });

  it("holds cases on both routes and an error past the largest double", () => {
    const ends = cases.filter(isEndsCase);
    assert.ok(ends.some(({ route }) => route === "search") && ends.some(({ route }) => route === "log"));
    assert.ok(cases.some(isErrorCase));
  });
});

/** A posterior whose degrees of freedom and level are drawn across the decades the log route can reach. */
function drawnPosterior(random: () => number): { level: number; shapes: { alpha: number; kappa: number; beta: number } } {
  const decade = (span: number): number => 10 ** ((random() * 2 - 1) * span);
  const level = random() < 0.5 ? 10 ** (-random() * DECADES_OF_LEVEL) : 1 - 10 ** (-random() * DECADES_OF_LEVEL);
  return { level, shapes: { alpha: 10 ** (-random() * DECADES_OF_LEVEL), kappa: decade(DECADES_OF_SHAPE), beta: decade(DECADES_OF_SHAPE) } };
}

describe("farPosteriorReach", () => {
  it("is the log route's product wherever the level puts the critical value at or past the cap, and null elsewhere", () => {
    forTrials(baseSeed, 400, (random) => {
      const { level, shapes } = drawnPosterior(random);
      const logCritical = logFarCritical(level, 2 * shapes.alpha);
      const expected = logCritical >= LOG_SEARCH_CAP ? Math.exp(logCritical + logPosteriorScale(shapes)) : null;
      assert.ok(Object.is(farPosteriorReach(level, shapes), expected), `seed ${baseSeed}: ${JSON.stringify([level, shapes])}`);
    });
  });

  it("leaves BAYES.NORMAL's answer to the search, bit for bit, below the cap", () => {
    forTrials(baseSeed + 1, 400, (random) => {
      const { level, shapes } = drawnPosterior(random);
      if (farPosteriorReach(level, shapes) !== null) return;
      const posterior = normalPosterior([], { mean: 0, ...shapes }, level);
      const reach = normalPosteriorReach(cappedStudentUpperQuantile((1 - level) / 2, 2 * shapes.alpha), shapes);
      const expected = Number.isFinite(reach) ? [0, shapes.kappa, shapes.alpha, shapes.beta, 0 - reach, 0 + reach] : NUM_ERROR;
      assert.deepEqual(posterior, expected, `seed ${baseSeed + 1}: ${JSON.stringify([level, shapes])}`);
    });
  });

  it("keeps the search near the median and at infinite doubled degrees of freedom", () => {
    assert.equal(farPosteriorReach(0.1, { alpha: 1e308, kappa: 1, beta: 1e308 }), null);
    assert.equal(farPosteriorReach(1e-10, { alpha: 1, kappa: 1, beta: 1 }), null);
    const answer = answers('=INDEX(BAYES.NORMAL({"x"},0,1,1E308,1E308,0.1),1,6)', [[""]]);
    assert.deepEqual(answer, [normalPosteriorReach(cappedStudentUpperQuantile(0.45, Number.POSITIVE_INFINITY), { alpha: 1e308, kappa: 1, beta: 1e308 })]);
  });

  it("answers #NUM! where the half-width is past the largest double, though the cap times the scale is not", () => {
    assert.ok(Number.isFinite(cappedStudentUpperQuantile(0.025, 0.002) * Math.sqrt(1e-303 / 0.001)));
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2, 0, 1, 0.001, 1E-303, 0.95)", [[""], [""]]), ["#NUM!"]);
  });
});
