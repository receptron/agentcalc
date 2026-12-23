// BAYES.NORMAL's half-width near, at or past the cap its t quantile search stops at, against mpmath
// (tests/tools/generate_bayes_far_critical_reference.py), and the route rule in both directions.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import {
  cappedStudentCritical,
  cappedStudentUpperQuantile,
  isCappedStudentCriticalPastCap,
  studentCritical,
} from "../../src/engine/functions/distribution-math.ts";
import { BRACKET_CAP } from "../../src/engine/functions/doubling-bracket-math.ts";
import { farCriticalDistance } from "../../src/engine/functions/far-critical-distance-math.ts";
import { forTrials } from "./seededRandom.ts";
import {
  DISTANCE_AMBIGUITY,
  logFarCritical,
  logPosteriorScale,
  LOG_SEARCH_CAP,
  NEAR_CAP_WINDOW,
  sideOfCap,
  sideOfDistance,
  takesLogRoute,
} from "../../src/engine/functions/normal-posterior-far-reach-math.ts";
import { farShapeDifference } from "../../src/engine/functions/far-shape-difference-math.ts";
import { LN2_PAIR } from "../../src/engine/functions/double-double-log-math.ts";
import { normalPosteriorReach } from "../../src/engine/functions/normal-posterior-reach-math.ts";
import { normalPosterior } from "../../src/engine/functions/conjugate-posterior-math.ts";
import { subnormalFreedomCritical } from "../../src/engine/functions/small-level-critical-math.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { Read } from "../../src/engine/functions/table-args.ts";
import { field, isNumbers } from "./fixtureGuards.ts";

// The log route adds logs near the largest exponent before one exponential, so its error is that sum's rounding; the
// sampled search answers below the cap at the straddled degrees of freedom are within it too.
const MPMATH_AGREEMENT = 1e-12;
const HALF = 0.5;
// Ten of the search's relative steps: an uncapped root this near the cap may sit on either side of it by them.
const AMBIGUOUS_ROOT = 1e-14;
const HUNT_SIDE_COUNT = 8;
// The ambiguity is about two hundred times the measured pair error: a hundredth of it still holds that error twice over.
const PAIR_ERROR_ROOM = 100;
const LARGEST_UNIT = 2 ** 971;
// The generator's hunt for levels where the side is hardest to tell reaches this near the cap.
const HUNT_REACH = 1e-14;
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
  edgeOffset?: number;
  edgeBound?: number;
}
interface ErrorCase extends PlacedCase {
  error: string;
}
type FarCase = AnswerCase | ErrorCase;

const isCellRows = (value: unknown): value is StoredCellValue[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number" || cell === ""));
const isPrior = (value: unknown): value is [number, number, number, number] => isNumbers(value) && value.length === 4;
const isPlaced = (value: object): boolean =>
  typeof field(value, "formula") === "string" &&
  isCellRows(field(value, "data")) &&
  isPrior(field(value, "prior")) &&
  typeof field(value, "level") === "number" &&
  typeof field(value, "distance") === "number" &&
  ["past", "below"].includes(String(field(value, "place")));
const isOptionalNumber = (value: unknown): boolean => value === undefined || typeof value === "number";
const isAnswerCase = (value: object): value is AnswerCase =>
  isPlaced(value) &&
  isNumbers(field(value, "expected")) &&
  typeof field(value, "accurate") === "boolean" &&
  isOptionalNumber(field(value, "edgeOffset")) &&
  typeof field(value, "edgeOffset") === typeof field(value, "edgeBound");
const isErrorCase = (value: object): value is ErrorCase => isPlaced(value) && typeof field(value, "error") === "string";
// Exactly one result variant, so a renamed field fails the fixture rather than dropping its case.
const isFarCase = (value: unknown): value is FarCase => isObject(value) && [isAnswerCase, isErrorCase].filter((isVariant) => isVariant(value)).length === 1;

const cases = referenceCases("bayes-normal-far-critical-reference.json", isFarCase);
const answers = (formula: string, data: StoredCellValue[][]): unknown[] => spilledBeside(formula, data).flat();
const close = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= tolerance * Math.abs(expected);
const dfOf = ({ prior }: PlacedCase): number => 2 * prior[2];

/** What the search's own path answers: its capped critical value from the level, times #304's reach. */
function searchAnswer(reference: AnswerCase): unknown[] {
  const [mean, kappa, alpha, beta] = reference.prior;
  const reach = normalPosteriorReach(cappedStudentCritical(reference.level, dfOf(reference)), { alpha, kappa, beta });
  return Number.isFinite(reach) ? [mean, kappa, alpha, beta, mean - reach, mean + reach] : ["#NUM!"];
}

/** What the log route answers: the far-tail log of t and the shapes' logs, added before one exponential. */
function logAnswer(reference: AnswerCase): unknown[] {
  const [mean, kappa, alpha, beta] = reference.prior;
  const reach = Math.exp(logFarCritical(reference.level, dfOf(reference)) + logPosteriorScale({ alpha, kappa, beta }));
  return Number.isFinite(reach) ? [mean, kappa, alpha, beta, mean - reach, mean + reach] : ["#NUM!"];
}

const sameBits = (found: unknown[], expected: unknown[]): boolean =>
  found.length === expected.length && found.every((value, index) => Object.is(value, expected[index]));
const routesDiffer = (reference: AnswerCase): boolean => !sameBits(logAnswer(reference), searchAnswer(reference));

/** The root of the level-based equation, the mass P(0 < T < t) = level/2, by the uncapped search: NaN past the largest double. */
const uncappedRoot = (reference: PlacedCase): number => studentCritical(reference.level, dfOf(reference));
const isRootPastCap = (root: number): boolean => !(root <= BRACKET_CAP);
const isAmbiguousRoot = (root: number): boolean => Math.abs(root / BRACKET_CAP - 1) < AMBIGUOUS_ROOT;

/** The one answer a case must give, from mpmath's side of the cap and the uncapped search rather than the engine's
 *  own rule: past the cap, or where the search's root is past it, the true half-width; below it the search's answer. */
const expectedAnswer = (reference: AnswerCase): "mpmath" | "search" =>
  reference.place === "past" || isRootPastCap(uncappedRoot(reference)) ? "mpmath" : "search";

const agrees = (found: unknown[], expected: number[]): boolean =>
  found.length === expected.length && expected.every((value, index) => close(found[index], value, MPMATH_AGREEMENT));
/** A finite edge pin's answer, in units of the largest double's last place from the overflow threshold, lies within
 *  the generator's bound of the exact half-width's offset. */
function withinEdgeBound(found: unknown[], { prior, edgeOffset, edgeBound }: AnswerCase): boolean {
  const reach = found[5];
  if (typeof reach !== "number" || edgeOffset === undefined || edgeBound === undefined) return false;
  const offset = -(Number.MAX_VALUE - (reach - prior[0])) / LARGEST_UNIT - HALF;
  return sameBits(found.slice(0, 4), prior) && found[4] === prior[0] - reach && Math.abs(offset - edgeOffset) <= edgeBound;
}

const isTrueHalfWidth = (found: unknown[], reference: AnswerCase): boolean =>
  reference.edgeOffset === undefined ? agrees(found, reference.expected) : withinEdgeBound(found, reference);
/** The true half-width, as mpmath has it or within the edge bound, and where the two routes' bits differ, the log route's. */
const matchesLogRoute = (found: unknown[], reference: AnswerCase): boolean =>
  isTrueHalfWidth(found, reference) && (!routesDiffer(reference) || sameBits(found, logAnswer(reference)));
/** Below the cap the search's bits; below a level of ½, where it now solves from the exact level rather than a rounded
 *  tail, the true half-width too. From ½ up its error is the tail's own at a tiny ν. */
const searchMatches = (found: unknown[], reference: AnswerCase): boolean =>
  sameBits(found, searchAnswer(reference)) && (reference.level >= HALF || isTrueHalfWidth(found, reference));
/** A search root within its own steps of the cap may answer by either route, each then the true half-width. */
const matches = (found: unknown[], reference: AnswerCase): boolean => {
  if (isAmbiguousRoot(uncappedRoot(reference))) return isTrueHalfWidth(found, reference);
  return expectedAnswer(reference) === "mpmath" ? matchesLogRoute(found, reference) : searchMatches(found, reference);
};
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
      [formula("6.37e-22", "6.37e-120", "9.34910600103248e-19"), "search"],
      [formula("6.37e-22", "6.37e-22", "9.34910600103248e-19"), "search"],
      [formula("0.00026138", "0.00026138", "0.311349220278494"), "mpmath"],
      [formula("0.00026138", "0.00104552", "0.311349220278494"), "mpmath"],
    ];
    pairs.forEach(([text, answer]) => {
      const reference = caseOf(text);
      assert.ok(reference !== undefined && isAnswerCase(reference), text);
      assert.equal(expectedAnswer(reference), answer, text);
      assert.ok(Math.abs(reference.distance) < NEAR_CAP_WINDOW, text);
    });
    assert.ok(caseOf(formula("1.63e-19", "1.63e-17", "2.383276489034e-16")) !== undefined);
    const review = caseOf(formula("0.00026138", "0.00026138", "0.311349220278494"));
    assert.ok(review !== undefined && isAnswerCase(review) && routesDiffer(review));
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
    (["past", "below"] satisfies Place[]).forEach((place) => {
      const hard = answered.filter((reference) => reference.place === place && Math.abs(reference.distance) < HUNT_REACH);
      assert.ok(hard.length >= HUNT_SIDE_COUNT && hard.some(routesDiffer), place);
    });
  });
});

describe("sideOfCap", () => {
  it("reads the side from the double log away from the cap, whatever the level says", () => {
    assert.equal(sideOfCap(HALF, 1, LOG_SEARCH_CAP + 2 * NEAR_CAP_WINDOW), 1);
    assert.equal(sideOfCap(1e-300, 1, LOG_SEARCH_CAP - 2 * NEAR_CAP_WINDOW), -1);
    assert.equal(sideOfCap(HALF, 1, Number.POSITIVE_INFINITY), 1);
    assert.equal(sideOfCap(HALF, 1, Number.NaN), -1);
  });

  it("reads it near the cap from the distance worked in pairs, so mpmath's side for every case there", () => {
    const near = cases.filter((reference) => Math.abs(reference.distance) < NEAR_CAP_WINDOW);
    assert.ok(near.length > 0);
    near.forEach((reference) => {
      const df = dfOf(reference);
      assert.equal(sideOfCap(reference.level, df, logFarCritical(reference.level, df)), reference.place === "past" ? 1 : -1, reference.formula);
    });
  });

  it("leaves the side undecided near the cap where the distance is not worked", () => {
    assert.equal(sideOfCap(HALF, 1, LOG_SEARCH_CAP), 0);
  });
});

interface DirectPin {
  alpha: number;
  beta: number;
  level: number;
  distance: number;
  reach?: number;
  error?: string;
}
const isDirectPin = (value: unknown): value is DirectPin =>
  isObject(value) &&
  ["alpha", "beta", "level", "distance"].every((key) => typeof field(value, key) === "number") &&
  (typeof field(value, "reach") === "number") !== (field(value, "error") === "#NUM!");
const directPins = referenceCases("bayes-normal-far-distance-reference.json", isDirectPin);
// Within the band the log route answers on either side, exempt from keeping the search's bits; mpmath's distance decides.
const takesLogRouteAt = ({ alpha, level, distance }: DirectPin): boolean =>
  Math.abs(distance) <= DISTANCE_AMBIGUITY || distance > 0 || isRootPastCap(studentCritical(level, 2 * alpha));
// Below the cap at a subnormal ν the closed form answers, not the search, whose mass and target are subnormal doubles.
const takesClosedFormAt = ({ alpha, level }: DirectPin): boolean => subnormalFreedomCritical(level, 2 * alpha) !== null;
const matchesPin = (found: Read<number[]>, pin: DirectPin, search: number): boolean => {
  if (pin.reach === undefined) return found === NUM_ERROR;
  if (!Array.isArray(found)) return false;
  if (takesClosedFormAt(pin) && !takesLogRouteAt(pin)) return close(found[5], pin.reach, MPMATH_AGREEMENT);
  return takesLogRouteAt(pin) ? close(found[5], pin.reach, MPMATH_AGREEMENT) && !Object.is(found[5], search) : Object.is(found[5], search);
};

describe("the pair-worked distance at its reachable extremes, given to the engine directly", () => {
  directPins.forEach((pin) => {
    const { alpha, beta, level, distance } = pin;
    const df = 2 * alpha;
    const label = JSON.stringify({ alpha, beta, level, distance });
    it(`${label}: mpmath's distance, and the answer of its side`, () => {
      assert.ok(Math.abs(farCriticalDistance(level, df) - distance) <= DISTANCE_AMBIGUITY / PAIR_ERROR_ROOM, label);
      const found = normalPosterior([], { mean: 0, kappa: 1, alpha, beta }, level);
      const search = normalPosteriorReach(cappedStudentCritical(level, df), { alpha, kappa: 1, beta });
      assert.ok(matchesPin(found, pin, search), label);
    });
  });
});

describe("sideOfDistance", () => {
  it("decides by the sign only beyond 1e-22 of the cap, on either side", () => {
    const band = 1e-22;
    [0, band / 2, band, -band / 2, -band, Number.NaN].forEach((distance) => assert.equal(sideOfDistance(distance), 0, String(distance)));
    [1.5 * band, 1e-14, 1].forEach((distance) => {
      assert.equal(sideOfDistance(distance), 1, String(distance));
      assert.equal(sideOfDistance(-distance), -1, String(-distance));
    });
  });
});

describe("takesLogRoute", () => {
  it("takes the log past the cap or where the side is undecided without asking the search, and follows the search below it", () => {
    const asked =
      (answer: boolean): (() => boolean) =>
      () =>
        answer;
    assert.equal(
      takesLogRoute(1, () => assert.fail("asked")),
      true,
    );
    assert.equal(takesLogRoute(-1, asked(true)), true);
    assert.equal(takesLogRoute(-1, asked(false)), false);
    assert.equal(
      takesLogRoute(0, () => assert.fail("asked")),
      true,
    );
  });
});

describe("farCriticalDistance", () => {
  it("is within a hundredth of its ambiguity of mpmath's ln(t/cap) wherever the double log is near the cap", () => {
    cases
      .filter((reference) => Math.abs(reference.distance) < NEAR_CAP_WINDOW)
      .forEach((reference) => {
        const found = farCriticalDistance(reference.level, dfOf(reference));
        assert.ok(Math.abs(found - reference.distance) <= DISTANCE_AMBIGUITY / PAIR_ERROR_ROOM, `${reference.formula}: ${found} vs ${reference.distance}`);
      });
  });
});

describe("farShapeDifference", () => {
  it("is −2 ln 2 at 0, a pair up to 1/32, which the largest level's crossing needs, and NaN past it or below 0", () => {
    assert.deepEqual(farShapeDifference(0), { hi: -2 * LN2_PAIR.hi, lo: -2 * LN2_PAIR.lo });
    [0.026, 1 / 32].forEach((b) => assert.ok(Number.isFinite(farShapeDifference(b).hi), String(b)));
    [-1e-300, 0.04, Number.NaN].forEach((b) => assert.ok(Number.isNaN(farShapeDifference(b).hi), String(b)));
  });
});

describe("isCappedStudentCriticalPastCap", () => {
  const sameSide = (level: number, df: number, label: string): void => {
    const root = studentCritical(level, df);
    if (isAmbiguousRoot(root)) return;
    assert.equal(isCappedStudentCriticalPastCap(level, df), isRootPastCap(root), label);
  };

  it("agrees with the uncapped search on which side of the cap the root lies", () => {
    forTrials(baseSeed, 300, (random) => {
      const [level, df] = [random(), 10 ** (-random() * DECADES_OF_DF)];
      sameSide(level, df, `seed ${baseSeed}: ${JSON.stringify([level, df])}`);
    });
    cases.forEach((reference) => sameSide(reference.level, dfOf(reference), reference.formula));
  });

  it("is false where the critical value is small, and true at a tiny ν and a high level", () => {
    assert.equal(isCappedStudentCriticalPastCap(1e-300, 1e-20), false);
    assert.equal(isCappedStudentCriticalPastCap(HALF, 1), false);
    assert.equal(isCappedStudentCriticalPastCap(0.95, 0.004), true);
  });
});

describe("BAYES.NORMAL's pins", () => {
  it("keeps the search at infinite doubled degrees of freedom", () => {
    const answer = answers('=INDEX(BAYES.NORMAL({"x"},0,1,1E308,1E308,0.1),1,6)', [[""]]);
    assert.deepEqual(answer, [normalPosteriorReach(cappedStudentCritical(0.1, Number.POSITIVE_INFINITY), { alpha: 1e308, kappa: 1, beta: 1e308 })]);
  });

  it("answers #NUM! where the half-width is past the largest double, though the cap times the scale is not", () => {
    assert.ok(Number.isFinite(cappedStudentUpperQuantile(0.025, 0.002) * Math.sqrt(1e-303 / 0.001)));
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2, 0, 1, 0.001, 1E-303, 0.95)", [[""], [""]]), ["#NUM!"]);
  });
});
