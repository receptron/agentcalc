// BAYES.NORMAL's half-width where its scale √(βn/(αn·κn)) is not a normal double, against mpmath
// (tests/tools/generate_bayes_reference.py), and the reach rule in both directions.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { anyDouble, forTrials, pick } from "./seededRandom.ts";
import { normalPosterior } from "../../src/engine/functions/conjugate-posterior-math.ts";
import { cappedStudentUpperQuantile } from "../../src/engine/functions/distribution-math.ts";
import { normalPosteriorReach, type ScaleShapes } from "../../src/engine/functions/normal-posterior-reach-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

// The quantile and the scale each round a few times; mpmath's ends are the exact product rounded once.
const RELATIVE_AGREEMENT = 1e-14;
// A log and its exponential near the largest double lose a few hundred units in the last place.
const LOG_ROUTE_AGREEMENT = 1e-12;
const SMALLEST_NORMAL = 2 ** -1022;
// A subnormal end keeps few digits; each rounding there is off by up to a unit of the smallest double.
const SUBNORMAL_UNITS = 2;
// Shifts of a shape within 2^±100 by up to this power of two keep it a normal double.
const SHIFT_SPAN = 900;
const baseSeed = Number(process.env["REACH_SEED"] ?? 304);

interface EndsCase {
  formula: string;
  data: StoredCellValue[][];
  expected: number[];
}
interface ErrorCase {
  formula: string;
  data: StoredCellValue[][];
  error: string;
}
interface CappedCase {
  formula: string;
  data: StoredCellValue[][];
  tail: number;
  df: number;
  scale: number;
  half_width: number;
}
type ScaleCase = EndsCase | ErrorCase | CappedCase;

const isCellRows = (value: unknown): value is StoredCellValue[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number" || cell === ""));
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isEndsCase = (value: object): value is EndsCase => isNumbers(field(value, "expected"));
const isErrorCase = (value: object): value is ErrorCase => typeof field(value, "error") === "string";
const isCappedCase = (value: object): value is CappedCase => ["tail", "df", "scale", "half_width"].every((key) => typeof field(value, key) === "number");
const RESULT_VARIANTS = [isEndsCase, isErrorCase, isCappedCase];
// Exactly one result variant, so a renamed field fails the fixture rather than dropping its case from every group.
const isScaleCase = (value: unknown): value is ScaleCase =>
  isObject(value) &&
  typeof field(value, "formula") === "string" &&
  isCellRows(field(value, "data")) &&
  RESULT_VARIANTS.filter((isVariant) => isVariant(value)).length === 1;

const cases = referenceCases("bayes-normal-scale-reference.json", isScaleCase);
/** The cases of one variant; the fixture must hold at least one of each. */
function casesWhere<T extends ScaleCase>(isVariant: (value: object) => value is T): T[] {
  const group = cases.filter(isVariant);
  assert.ok(group.length > 0, `bayes-normal-scale-reference.json holds ${isVariant.name} cases`);
  return group;
}
const answers = (formula: string, data: StoredCellValue[][]): unknown[] => spilledBeside(formula, data).flat();
const close = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= Math.max(tolerance * Math.abs(expected), SUBNORMAL_UNITS * Number.MIN_VALUE);

describe("BAYES.NORMAL where its scale is not a normal double, against mpmath", () => {
  casesWhere(isEndsCase).forEach(({ formula, data, expected }) => {
    it(formula, () => {
      const found = answers(formula, data);
      assert.equal(found.length, expected.length);
      expected.forEach((value, index) => assert.ok(close(found[index], value, RELATIVE_AGREEMENT), `${index}: ${String(found[index])} vs ${value}`));
    });
  });

  casesWhere(isErrorCase).forEach(({ formula, data, error }) => {
    it(`${formula} passes the largest double`, () => assert.deepEqual(answers(formula, data), [error]));
  });

  // The t critical value is past the largest double here, so the cap stands for it until #306: the scale alone is exact.
  casesWhere(isCappedCase).forEach(({ formula, data, tail, df, scale, half_width }) => {
    it(`${formula} is the capped critical value times the exact scale`, () => {
      const upper = answers(formula, data)[5];
      assert.ok(close(upper, cappedStudentUpperQuantile(tail, df) * scale, RELATIVE_AGREEMENT), String(upper));
      assert.ok(typeof upper === "number" && upper > 0 && upper < half_width, String(upper));
    });
  });
});

describe("normalPosteriorReach", () => {
  it("is the plain product wherever α·κ and the ratio are normal doubles", () => {
    forTrials(baseSeed, 400, (random) => {
      const shapes = { alpha: Math.abs(anyDouble(random, 300)), kappa: Math.abs(anyDouble(random, 300)), beta: Math.abs(anyDouble(random, 600)) };
      const ratio = shapes.beta / (shapes.alpha * shapes.kappa);
      if (!(shapes.alpha * shapes.kappa >= SMALLEST_NORMAL && ratio >= SMALLEST_NORMAL && Number.isFinite(ratio))) return;
      const critical = Math.abs(anyDouble(random, 20));
      assert.ok(Object.is(normalPosteriorReach(critical, shapes), critical * Math.sqrt(ratio)), `seed ${baseSeed}: ${JSON.stringify([critical, shapes])}`);
    });
  });

  it("agrees with the product taken through logs for any positive finite shapes", () => {
    forTrials(baseSeed + 1, 400, (random) => {
      const shape = (): number => pick(random, [Math.abs(anyDouble(random, 1074)), Number.MIN_VALUE, Number.MAX_VALUE]);
      const shapes: ScaleShapes = { alpha: shape(), kappa: shape(), beta: shape() };
      const critical = Math.abs(anyDouble(random, 1000));
      const logReach = Math.log(critical) + (Math.log(shapes.beta) - Math.log(shapes.alpha) - Math.log(shapes.kappa)) / 2;
      const expected = Math.exp(logReach);
      if (!(expected >= SMALLEST_NORMAL && expected < Number.MAX_VALUE)) return;
      assert.ok(close(normalPosteriorReach(critical, shapes), expected, LOG_ROUTE_AGREEMENT), `seed ${baseSeed + 1}: ${JSON.stringify([critical, shapes])}`);
    });
  });

  it("scales the plain product by exactly the power of two the shapes are shifted by", () => {
    forTrials(baseSeed + 2, 400, (random) => {
      const base = { alpha: Math.abs(anyDouble(random, 100)), kappa: Math.abs(anyDouble(random, 100)), beta: Math.abs(anyDouble(random, 100)) };
      const [kappaShift, drawnBetaShift] = [random(), random()].map((draw) => Math.floor((draw * 2 - 1) * SHIFT_SPAN));
      const betaShift = drawnBetaShift - Math.abs((drawnBetaShift - kappaShift) % 2);
      const shifted = { ...base, kappa: base.kappa * 2 ** kappaShift, beta: base.beta * 2 ** betaShift };
      const critical = Math.abs(anyDouble(random, 20));
      const expected = timesPowerOfTwo(normalPosteriorReach(critical, base), (betaShift - kappaShift) / 2);
      if (!(expected >= SMALLEST_NORMAL && expected < Number.MAX_VALUE)) return;
      assert.ok(Object.is(normalPosteriorReach(critical, shifted), expected), `seed ${baseSeed + 2}: ${JSON.stringify([critical, shifted])}`);
    });
  });

  it("answers past and below the double range as Infinity and 0", () => {
    assert.equal(normalPosteriorReach(4, { alpha: Number.MIN_VALUE, kappa: Number.MIN_VALUE, beta: Number.MAX_VALUE }), Number.POSITIVE_INFINITY);
    assert.equal(normalPosteriorReach(4, { alpha: Number.MAX_VALUE, kappa: Number.MAX_VALUE, beta: Number.MIN_VALUE }), 0);
  });

  it("answers 0 for a zero critical value, and NaN for a NaN one", () => {
    assert.equal(normalPosteriorReach(0, { alpha: 1, kappa: Number.MIN_VALUE, beta: 1 }), 0);
    assert.ok(Number.isNaN(normalPosteriorReach(Number.NaN, { alpha: 1, kappa: Number.MIN_VALUE, beta: 1 })));
  });

  it("keeps the plain product for a shape that is not a positive finite number", () => {
    [
      { alpha: 1, kappa: 1, beta: Number.POSITIVE_INFINITY },
      { alpha: Number.POSITIVE_INFINITY, kappa: 1, beta: 1 },
      { alpha: 0, kappa: 1, beta: 1 },
      { alpha: 1, kappa: -1, beta: 1 },
      { alpha: 1, kappa: 1, beta: Number.NaN },
    ].forEach((shapes) => {
      const plain = 2 * Math.sqrt(shapes.beta / (shapes.alpha * shapes.kappa));
      assert.ok(Object.is(normalPosteriorReach(2, shapes), plain), JSON.stringify(shapes));
      assert.ok(Object.is(normalPosteriorReach(0, shapes), 0 * Math.sqrt(shapes.beta / (shapes.alpha * shapes.kappa))), JSON.stringify(shapes));
    });
  });
});

describe("BAYES.NORMAL's ordinary answers and errors", () => {
  it("answers an ordinary posterior as the plain product", () => {
    const posterior = normalPosterior([1.2, 2.3, 1.9], { mean: 2, kappa: 1, alpha: 2, beta: 3 }, 0.9);
    assert.ok(Array.isArray(posterior));
    const [mean = 0, kappa = 0, alpha = 0, beta = 0, , upper] = posterior;
    assert.equal(upper, mean + cappedStudentUpperQuantile(0.05, 2 * alpha) * Math.sqrt(beta / (alpha * kappa)));
  });

  it("keeps #DIV/0! for an improper posterior, #NUM! for a level outside (0, 1) and for an overflowing βn", () => {
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2)", [[""], [""]]), ["#DIV/0!"]);
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2, 0, 1E-320, 1, 1, 1)", [[""], [""]]), ["#NUM!"]);
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2, 0, 1E-320, 1, 1)", [[1e200], [-1e200]]), ["#NUM!"]);
  });
});
