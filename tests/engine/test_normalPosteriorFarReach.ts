// BAYES.NORMAL's half-width near, at or past the cap its t quantile search stops at, against mpmath
// (tests/tools/generate_bayes_far_critical_reference.py), and the route rule in both directions.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { cappedStudentUpperQuantile, isCappedStudentRootPastCap, studentUpperQuantile } from "../../src/engine/functions/distribution-math.ts";
import { BRACKET_CAP } from "../../src/engine/functions/doubling-bracket-math.ts";
import { farCriticalDistance } from "../../src/engine/functions/far-critical-distance-math.ts";
import { forTrials } from "./seededRandom.ts";
import { DISTANCE_ROUNDING, isPastCap, logFarCritical, LOG_SEARCH_CAP, NEAR_CAP_WINDOW } from "../../src/engine/functions/normal-posterior-far-reach-math.ts";
import { normalPosteriorReach } from "../../src/engine/functions/normal-posterior-reach-math.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

// The log route adds logs near the largest exponent before one exponential, so its error is that sum's rounding; the
// sampled search answers below the cap at the straddled degrees of freedom are within it too.
const MPMATH_AGREEMENT = 1e-12;
const HALF = 0.5;
// Ten of the search's relative steps: an uncapped root this near the cap may sit on either side of it by them.
const AMBIGUOUS_ROOT = 1e-14;
const DECADES_OF_DF = 20;
const baseSeed = Number(process.env["FAR_REACH_SEED"] ?? 306);

type Place = "past" | "below";
interface PlacedCase {
  formula: string;
  data: StoredCellValue[][];
  prior: [number, number, number, number];
  level: number;
  distance: number;
  place: Place;
}
interface AnswerCase extends PlacedCase {
  accurate: boolean;
  expected: number[];
}
interface ErrorCase extends PlacedCase {
  error: string;
}
type FarCase = AnswerCase | ErrorCase;

const isCellRows = (value: unknown): value is StoredCellValue[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number" || cell === ""));
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isPrior = (value: unknown): value is [number, number, number, number] => isNumbers(value) && value.length === 4;
const isPlaced = (value: object): boolean =>
  typeof field(value, "formula") === "string" &&
  isCellRows(field(value, "data")) &&
  isPrior(field(value, "prior")) &&
  typeof field(value, "level") === "number" &&
  typeof field(value, "distance") === "number" &&
  ["past", "below"].includes(String(field(value, "place")));
const isAnswerCase = (value: object): value is AnswerCase =>
  isPlaced(value) && isNumbers(field(value, "expected")) && typeof field(value, "accurate") === "boolean";
const isErrorCase = (value: object): value is ErrorCase => isPlaced(value) && typeof field(value, "error") === "string";
// Exactly one result variant, so a renamed field fails the fixture rather than dropping its case.
const isFarCase = (value: unknown): value is FarCase => isObject(value) && [isAnswerCase, isErrorCase].filter((isVariant) => isVariant(value)).length === 1;

const cases = referenceCases("bayes-normal-far-critical-reference.json", isFarCase);
const answers = (formula: string, data: StoredCellValue[][]): unknown[] => spilledBeside(formula, data).flat();
const close = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= tolerance * Math.abs(expected);
const searchTail = ({ level }: PlacedCase): number => (1 - level) / 2;
const dfOf = ({ prior }: PlacedCase): number => 2 * prior[2];

/** What the search's own path answers: its capped critical value times #304's reach, as main computed it. */
function searchAnswer(reference: AnswerCase): unknown[] {
  const [mean, kappa, alpha, beta] = reference.prior;
  const reach = normalPosteriorReach(cappedStudentUpperQuantile(searchTail(reference), dfOf(reference)), { alpha, kappa, beta });
  return Number.isFinite(reach) ? [mean, kappa, alpha, beta, mean - reach, mean + reach] : ["#NUM!"];
}

/** The root of the search's own equation on its rounded tail, found by the uncapped search: NaN past the largest double. */
const uncappedRoot = (reference: PlacedCase): number => studentUpperQuantile(searchTail(reference), dfOf(reference));
const isRootPastCap = (root: number): boolean => !(root <= BRACKET_CAP);
const isAmbiguousRoot = (root: number): boolean => Math.abs(root / BRACKET_CAP - 1) < AMBIGUOUS_ROOT;

/** The one answer a case must give, from mpmath's side of the cap and the uncapped search rather than the engine's
 *  own rule: past the cap, or where the search's root is past it, the true half-width; below it the search's answer. */
const expectedAnswer = (reference: AnswerCase): "mpmath" | "search" =>
  reference.place === "past" || isRootPastCap(uncappedRoot(reference)) ? "mpmath" : "search";

const agrees = (found: unknown[], expected: number[]): boolean =>
  found.length === expected.length && expected.every((value, index) => close(found[index], value, MPMATH_AGREEMENT));
const matches = (found: unknown[], reference: AnswerCase): boolean =>
  expectedAnswer(reference) === "mpmath" ? agrees(found, reference.expected) : JSON.stringify(found) === JSON.stringify(searchAnswer(reference));
const caseOf = (formula: string): FarCase | undefined => cases.find((reference) => reference.formula === formula);

describe("BAYES.NORMAL near, at or past the search's cap, against mpmath", () => {
  cases.filter(isAnswerCase).forEach((reference) => {
    it(`${reference.formula} (${reference.place} by ${reference.distance})`, () => {
      const found = answers(reference.formula, reference.data);
      const message = `${JSON.stringify(found)} vs ${JSON.stringify(reference.expected)}`;
      assert.ok(matches(found, reference), `${expectedAnswer(reference)}: ${message}`);
      if (reference.accurate) assert.ok(agrees(found, reference.expected), message);
    });
  });

  cases.filter(isErrorCase).forEach(({ formula, data, error }) => {
    it(`${formula} passes the largest double`, () => assert.deepEqual(answers(formula, data), [error]));
  });

  it("answers the issues' pairs a level step apart, and the edges of the distance rounding, by their own side of the cap", () => {
    const formula = (alpha: string, beta: string, level: string): string => `=BAYES.NORMAL(A1:A2, 0.0, 1.0, ${alpha}, ${beta}, ${level})`;
    const pairs: [string, "mpmath" | "search"][] = [
      [formula("6e-21", "6e-121", "8.79260883653913e-18"), "mpmath"],
      [formula("6e-21", "6e-121", "8.79260883653912e-18"), "search"],
      [formula("1.63e-19", "1.63e-119", "2.38327648903399e-16"), "search"],
      [formula("1.63e-19", "1.63e-119", "2.383276489034e-16"), "mpmath"],
      [formula("5.75439937337159e-20", "5.75439937337159e-120", "8.41968763962672e-17"), "mpmath"],
      [formula("4.83058802039774e-19", "4.83058802039774e-119", "7.05771336832984e-16"), "search"],
    ];
    pairs.forEach(([text, answer]) => {
      const reference = caseOf(text);
      assert.ok(reference !== undefined && isAnswerCase(reference), text);
      assert.equal(expectedAnswer(reference), answer, text);
      assert.ok(Math.abs(reference.distance) < NEAR_CAP_WINDOW, text);
    });
    assert.ok(caseOf(formula("1.63e-19", "1.63e-17", "2.383276489034e-16")) !== undefined);
  });

  it("holds cases past and below the cap, answered by the search and by the log, near it and away, and errors", () => {
    const answered = cases.filter(isAnswerCase);
    (["past", "below"] satisfies Place[]).forEach((place) =>
      assert.ok(
        answered.some((reference) => reference.place === place && Math.abs(reference.distance) < NEAR_CAP_WINDOW),
        place,
      ),
    );
    (["mpmath", "search"] as const).forEach((answer) => assert.ok(answered.some((reference) => expectedAnswer(reference) === answer)));
    assert.ok(cases.filter(isErrorCase).every((reference) => reference.place === "past"));
    assert.ok(answered.every((reference) => !isAmbiguousRoot(uncappedRoot(reference))));
  });
});

describe("isPastCap", () => {
  it("reads the side from the double log away from the cap, whatever the level says", () => {
    assert.equal(isPastCap(HALF, 1, LOG_SEARCH_CAP + 2 * NEAR_CAP_WINDOW), true);
    assert.equal(isPastCap(1e-300, 1, LOG_SEARCH_CAP - 2 * NEAR_CAP_WINDOW), false);
    assert.equal(isPastCap(HALF, 1, Number.POSITIVE_INFINITY), true);
    assert.equal(isPastCap(HALF, 1, Number.NaN), false);
  });

  it("reads it near the cap from the distance worked in pairs, so mpmath's side for every case there", () => {
    const near = cases.filter((reference) => Math.abs(reference.distance) < NEAR_CAP_WINDOW);
    assert.ok(near.length > 0);
    near.forEach((reference) => {
      const df = dfOf(reference);
      assert.equal(isPastCap(reference.level, df, logFarCritical(reference.level, df)), reference.place === "past", reference.formula);
    });
  });
});

describe("farCriticalDistance", () => {
  it("is within half its rounding allowance of mpmath's ln(t/cap) wherever the double log is near the cap", () => {
    cases
      .filter((reference) => Math.abs(reference.distance) < NEAR_CAP_WINDOW)
      .forEach((reference) => {
        const found = farCriticalDistance(reference.level, dfOf(reference));
        assert.ok(Math.abs(found - reference.distance) <= DISTANCE_ROUNDING / 2, `${reference.formula}: ${found} vs ${reference.distance}`);
      });
  });
});

describe("isCappedStudentRootPastCap", () => {
  const sameSide = (q: number, df: number, label: string): void => {
    const root = studentUpperQuantile(q, df);
    if (isAmbiguousRoot(root)) return;
    assert.equal(isCappedStudentRootPastCap(q, df), isRootPastCap(root), label);
  };

  it("agrees with the uncapped search on which side of the cap the root lies", () => {
    forTrials(baseSeed, 300, (random) => {
      const [q, df] = [random() * HALF, 10 ** (-random() * DECADES_OF_DF)];
      sameSide(q, df, `seed ${baseSeed}: ${JSON.stringify([q, df])}`);
    });
    cases.forEach((reference) => sameSide(searchTail(reference), dfOf(reference), reference.formula));
  });

  it("is false at the median and past it", () => {
    assert.equal(isCappedStudentRootPastCap(HALF, 1e-20), false);
    assert.equal(isCappedStudentRootPastCap(0.75, 1e-20), false);
    assert.equal(isCappedStudentRootPastCap(0.025, 0.004), true);
  });
});

describe("BAYES.NORMAL's pins at main's values", () => {
  it("keeps the search at infinite doubled degrees of freedom", () => {
    const answer = answers('=INDEX(BAYES.NORMAL({"x"},0,1,1E308,1E308,0.1),1,6)', [[""]]);
    assert.deepEqual(answer, [normalPosteriorReach(cappedStudentUpperQuantile(0.45, Number.POSITIVE_INFINITY), { alpha: 1e308, kappa: 1, beta: 1e308 })]);
  });

  it("answers #NUM! where the half-width is past the largest double, though the cap times the scale is not", () => {
    assert.ok(Number.isFinite(cappedStudentUpperQuantile(0.025, 0.002) * Math.sqrt(1e-303 / 0.001)));
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2, 0, 1, 0.001, 1E-303, 0.95)", [[""], [""]]), ["#NUM!"]);
  });
});
