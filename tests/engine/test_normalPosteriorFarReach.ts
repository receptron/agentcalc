// BAYES.NORMAL's half-width near, at or past the cap its t quantile search stops at, against mpmath
// (tests/tools/generate_bayes_far_critical_reference.py), and the route rule in both directions.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { cappedStudentUpperQuantile, isCappedStudentRootPastCap } from "../../src/engine/functions/distribution-math.ts";
import { BRACKET_CAP } from "../../src/engine/functions/doubling-bracket-math.ts";
import { forTrials } from "./seededRandom.ts";
import { isFarRoute, LOG_ROUNDING_MARGIN, LOG_SEARCH_CAP } from "../../src/engine/functions/normal-posterior-far-reach-math.ts";
import { normalPosteriorReach } from "../../src/engine/functions/normal-posterior-reach-math.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

// The log route adds logs near the largest exponent before one exponential, so its error is that sum's rounding; the
// sampled search answers below the cap at the straddled degrees of freedom are within it too.
const MPMATH_AGREEMENT = 1e-12;
const HALF = 0.5;
// The capped search stops within a few units of the cap when its root is past it; a root of its own can lie as near.
const CAP_STOP = BRACKET_CAP * (1 - 1e-12);
const CLEAR_OF_CAP = BRACKET_CAP * (1 - 1e-9);
const DECADES_OF_DF = 20;
const baseSeed = Number(process.env["FAR_REACH_SEED"] ?? 306);

type Place = "past" | "near" | "below";
interface AnswerCase {
  formula: string;
  data: StoredCellValue[][];
  prior: [number, number, number, number];
  level: number;
  place: Place;
  accurate: boolean;
  expected: number[];
}
interface ErrorCase {
  formula: string;
  data: StoredCellValue[][];
  error: string;
}
type FarCase = AnswerCase | ErrorCase;

const isCellRows = (value: unknown): value is StoredCellValue[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number" || cell === ""));
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isPrior = (value: unknown): value is [number, number, number, number] => isNumbers(value) && value.length === 4;
const isAnswerCase = (value: object): value is AnswerCase =>
  isNumbers(field(value, "expected")) &&
  isPrior(field(value, "prior")) &&
  typeof field(value, "level") === "number" &&
  typeof field(value, "accurate") === "boolean" &&
  ["past", "near", "below"].includes(String(field(value, "place")));
const isErrorCase = (value: object): value is ErrorCase => typeof field(value, "error") === "string";
// Exactly one result variant, so a renamed field fails the fixture rather than dropping its case.
const isFarCase = (value: unknown): value is FarCase =>
  isObject(value) &&
  typeof field(value, "formula") === "string" &&
  isCellRows(field(value, "data")) &&
  [isAnswerCase, isErrorCase].filter((isVariant) => isVariant(value)).length === 1;

const cases = referenceCases("bayes-normal-far-critical-reference.json", isFarCase);
const answers = (formula: string, data: StoredCellValue[][]): unknown[] => spilledBeside(formula, data).flat();
const close = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= tolerance * Math.abs(expected);

/** What the search's own path answers: its capped critical value times #304's reach, as main computed it. */
function searchAnswer({ prior: [mean, kappa, alpha, beta], level }: AnswerCase): unknown[] {
  const reach = normalPosteriorReach(cappedStudentUpperQuantile((1 - level) / 2, 2 * alpha), { alpha, kappa, beta });
  return Number.isFinite(reach) ? [mean, kappa, alpha, beta, mean - reach, mean + reach] : ["#NUM!"];
}

const agrees = (found: unknown[], expected: number[]): boolean =>
  found.length === expected.length && expected.every((value, index) => close(found[index], value, MPMATH_AGREEMENT));
const searchAnswersCap = ({ prior, level }: AnswerCase): boolean => cappedStudentUpperQuantile((1 - level) / 2, 2 * prior[2]) >= CAP_STOP;

/** What the case may answer, from mpmath's place of t rather than the engine's log: past the cap, or within the log's
 *  rounding of it where the tail rounded to ½, the true half-width; below it the search's answer, unless the search
 *  answers its cap; within the rounding elsewhere, either. */
function allowed(reference: AnswerCase): ("mpmath" | "search")[] {
  if (reference.place === "past") return ["mpmath"];
  if (reference.place === "near") return (1 - reference.level) / 2 === HALF ? ["mpmath"] : ["mpmath", "search"];
  return searchAnswersCap(reference) ? ["mpmath"] : ["search"];
}

const matches = (found: unknown[], reference: AnswerCase, answer: "mpmath" | "search"): boolean =>
  answer === "mpmath" ? agrees(found, reference.expected) : JSON.stringify(found) === JSON.stringify(searchAnswer(reference));

describe("BAYES.NORMAL near, at or past the search's cap, against mpmath", () => {
  cases.filter(isAnswerCase).forEach((reference) => {
    it(`${reference.formula} (${reference.place})`, () => {
      const found = answers(reference.formula, reference.data);
      const message = `${JSON.stringify(found)} vs ${JSON.stringify(reference.expected)}`;
      assert.ok(
        allowed(reference).some((answer) => matches(found, reference, answer)),
        message,
      );
      if (reference.accurate) assert.ok(agrees(found, reference.expected), message);
    });
  });

  cases.filter(isErrorCase).forEach(({ formula, data, error }) => {
    it(`${formula} passes the largest double`, () => assert.deepEqual(answers(formula, data), [error]));
  });

  it("holds cases past, near and below the cap, answered by the search and by the log, and errors", () => {
    const answered = cases.filter(isAnswerCase);
    (["past", "near", "below"] satisfies Place[]).forEach((place) =>
      assert.ok(
        answered.some((reference) => reference.place === place),
        place,
      ),
    );
    const only = (answer: "mpmath" | "search"): boolean => answered.some((reference) => allowed(reference).join() === answer);
    assert.ok(only("mpmath") && only("search"));
    assert.ok(cases.some(isErrorCase));
  });
});

/** The rule's input at a log `offset` from the cap's, with a tail and the search's own verdict, asked at most once. */
const decided = (offset: number, tail: number, searchPastCap: boolean): boolean => {
  const asked = { count: 0 };
  const ask = (): boolean => {
    asked.count += 1;
    return searchPastCap;
  };
  const route = isFarRoute(LOG_SEARCH_CAP + offset, { level: 0, tail, searchPastCap: ask });
  assert.ok(asked.count <= 1);
  return route;
};

describe("isFarRoute", () => {
  const beyond = 2 * LOG_ROUNDING_MARGIN;
  const within = LOG_ROUNDING_MARGIN / 2;

  it("takes the log route past the margin whatever the search says, without asking it", () => {
    assert.equal(isFarRoute(LOG_SEARCH_CAP + beyond, { level: 0, tail: 0.25, searchPastCap: () => assert.fail("asked") }), true);
    assert.equal(decided(beyond, HALF, false), true);
  });

  it("follows the search wherever its tail can be read and the log is not past the margin", () => {
    [-beyond, -within, 0, within, -LOG_SEARCH_CAP].forEach((offset) => {
      assert.equal(decided(offset, 0.25, true), true, String(offset));
      assert.equal(decided(offset, 0.25, false), false, String(offset));
    });
    assert.equal(decided(Number.NaN, 0.25, false), false);
    assert.equal(decided(Number.NaN, 0.25, true), true);
  });

  it("takes the log route within the margin where the tail rounded to ½, and not below it", () => {
    assert.equal(isFarRoute(LOG_SEARCH_CAP - within, { level: 0, tail: HALF, searchPastCap: () => assert.fail("asked") }), true);
    assert.equal(isFarRoute(LOG_SEARCH_CAP + within, { level: 0, tail: HALF, searchPastCap: () => assert.fail("asked") }), true);
    assert.equal(isFarRoute(LOG_SEARCH_CAP - beyond, { level: 0, tail: HALF, searchPastCap: () => assert.fail("asked") }), false);
  });
});

describe("isCappedStudentRootPastCap", () => {
  it("is true where the capped search answers its cap, and false where its root is clear of the cap", () => {
    forTrials(baseSeed, 300, (random) => {
      const [q, df] = [random() * HALF, 10 ** (-random() * DECADES_OF_DF)];
      const critical = cappedStudentUpperQuantile(q, df);
      if (!(critical >= CAP_STOP || critical < CLEAR_OF_CAP)) return;
      assert.equal(isCappedStudentRootPastCap(q, df), critical >= CAP_STOP, `seed ${baseSeed}: ${JSON.stringify([q, df])}`);
    });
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
