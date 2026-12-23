// SURVREG's rules at the edges of the doubles, as pure functions: where a censored subject far out in covariates
// is held to start, when a residual departs from the line beyond its rounding, when Newton stops, which maximum is
// identified, and when a median is representable.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { heldLevel, nearestHolding } from "../../src/engine/functions/survreg-start.ts";
import { tripleSum } from "../../src/engine/functions/survreg-math.ts";
import { anyDouble, forTrials } from "./seededRandom.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { ALONE, nearRelative } from "./survregAnswers.ts";
import { near, numberAt } from "./tableNumbers.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { DISTRIBUTIONS, ERROR_LAWS } from "../../src/engine/functions/survreg-laws.ts";
import { logistic } from "../../src/engine/functions/logit-math.ts";
import { type Piece, roundedSum, scaledOf } from "../../src/engine/functions/exact-residual-math.ts";
import { covariateStandardOf, exponentOfPieces, productOf, residualStandardOf, unitInLastPlace } from "../../src/engine/functions/survreg-scaling.ts";
import {
  ERROR_SHARE,
  IDENTIFICATION_TESTS,
  identifiedAsReported,
  identifiedAsRun,
  reportedJacobian,
  sandwich,
  settledWhenStalled,
  sizeInErrors,
  withinRounding,
} from "../../src/engine/functions/survreg-stop.ts";
import { inverse, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const SOLVE_TOLERANCE = 1e-9;

// The level is searched to its order of magnitude only.
const LEVEL_TOLERANCE = 1e-6;
const weibullCurvature = (u: number): number => Math.exp(u);

describe("heldLevel", () => {
  it("is −log w for the Weibull's curvature e^u", () => {
    [2, 1e9, 1e20, 1e300].forEach((weight) => assert.ok(Math.abs(heldLevel(weibullCurvature, weight) + Math.log(weight)) < LEVEL_TOLERANCE, `${weight}`));
  });

  it("is where a bounded curvature falls to one over the weight", () => {
    const logistic = (u: number): number => 1 / (1 + Math.exp(-u)) / (1 + Math.exp(u));
    const weight = 1e12;
    const level = heldLevel(logistic, weight);
    assert.ok(Math.abs(Math.log(weight * logistic(level))) < LEVEL_TOLERANCE, `${level}`);
  });

  it("is 0 where the curvature is already at most one", () => {
    [1, 0.5, Number.NaN].forEach((weight) => assert.equal(heldLevel(weibullCurvature, weight), 0, `${weight}`));
    assert.equal(
      heldLevel(() => 0, 1e9),
      0,
    );
  });

  it("stays finite and below the line where the weight overflows", () => {
    const level = heldLevel(weibullCurvature, Number.POSITIVE_INFINITY);
    assert.ok(Number.isFinite(level) && level < 0, `${level}`);
  });
});

describe("nearestHolding", () => {
  const near = (actual: readonly number[] | null, expected: readonly number[]): void => {
    assert.ok(actual, "held");
    expected.forEach((value, j) => assert.ok(Math.abs((actual[j] ?? Number.NaN) - value) < SOLVE_TOLERANCE, `${actual} vs ${expected}`));
  };

  it("is the least b on a single row's half-space", () => near(nearestHolding([{ x: [3, 4], target: 25 }], [0, 0]), [3, 4]));

  it("keeps a start that already holds every row", () => near(nearestHolding([{ x: [1, 0], target: 1 }], [2, 5]), [2, 5]));

  it("moves a start least onto a row's half-space", () => near(nearestHolding([{ x: [1, 0], target: 3 }], [2, 5]), [3, 5]));

  it("holds the stricter of two parallel rows of different lengths", () => {
    near(
      nearestHolding(
        [
          { x: [100, 100], target: 10 },
          { x: [1, 1], target: 10 },
        ],
        [0, 0],
      ),
      [5, 5],
    );
  });

  it("holds a row repeated many times once", () => {
    const COPIES = 512;
    near(
      nearestHolding(
        Array.from({ length: COPIES }, () => ({ x: [1, 1], target: 2 })),
        [0, 0],
      ),
      [1, 1],
    );
  });

  it("keeps the start where no row is given, and is null where the rows oppose", () => {
    assert.deepEqual(nearestHolding([], [1, 2]), [1, 2]);
    assert.equal(
      nearestHolding(
        [
          { x: [1, 0], target: 1 },
          { x: [-1, 0], target: 1 },
        ],
        [0, 0],
      ),
      null,
    );
  });
});

describe("unitInLastPlace", () => {
  it("is the gap to the next double up, across a binade", () => {
    assert.equal(unitInLastPlace(1), Number.EPSILON);
    assert.equal(unitInLastPlace(Math.log(7)), Number.EPSILON);
    assert.equal(unitInLastPlace(2 - Number.EPSILON), Number.EPSILON);
    assert.equal(unitInLastPlace(2), 2 * Number.EPSILON);
    assert.equal(unitInLastPlace(0.75), Number.EPSILON / 2);
    assert.equal(unitInLastPlace(Number.MAX_SAFE_INTEGER), 1);
  });

  it("is 0 for 0", () => assert.equal(unitInLastPlace(0), 0));
});

describe("residualStandardOf", () => {
  const all = (n: number): boolean[] => Array.from({ length: n }, () => true);
  const ones = (n: number): number[] => Array.from({ length: n }, () => 1);

  it("refuses residuals that are all rounding", () => {
    const standard = residualStandardOf([0, Number.EPSILON, -Number.EPSILON], all(3), { magnitudes: ones(3), basis: all(3) });
    assert.ok(isSpreadsheetErrorValue(standard));
  });

  it("scales by residuals beyond their rounding", () => {
    const standard = residualStandardOf([-1, 0, 1], all(3), { magnitudes: ones(3), basis: all(3) });
    assert.ok(!isSpreadsheetErrorValue(standard) && standard.spread > 0);
  });

  it("reads a departure within the rounding of a row's own large terms as rounding, on or off the line's rows", () => {
    assert.ok(isSpreadsheetErrorValue(residualStandardOf([0, 0, 1e-6], all(3), { magnitudes: [1, 1, 1e12], basis: all(3) })));
    const events = [true, true, true, false];
    assert.ok(isSpreadsheetErrorValue(residualStandardOf([0, 0, 0, 1e-6], events, { magnitudes: [1, 1, 1, 1e12], basis: events })));
  });

  it("does not let a censored row's large terms, outside the line's rows, hide another row's departure", () => {
    const events = [true, true, true, true, false, false];
    const standard = residualStandardOf([0, 0, 0, 0, 1e-5, 0], events, { magnitudes: [1, 1, 1, 1, 1, 1e11], basis: events });
    assert.ok(!isSpreadsheetErrorValue(standard));
  });

  it("lets the line's own large terms set every row's floor", () => {
    const events = [true, true, true, false];
    const standard = residualStandardOf([0, 0, 0, 1e-6], events, { magnitudes: [1e12, 1, 1, 1], basis: events });
    assert.ok(isSpreadsheetErrorValue(standard));
  });

  it("takes the line's own rows' terms and centre whichever rows are tested, censored rows of an all-subject line included", () => {
    const events = [true, true, false, false];
    const standard = residualStandardOf([1e-14, -1e-14, 0, 0], events, { magnitudes: [1, 1, 100, 100], basis: [true, true, true, true] });
    assert.ok(isSpreadsheetErrorValue(standard));
  });

  it("ignores a subject censored below an exact event line", () => {
    const events = [true, true, true, false];
    const standard = residualStandardOf([0, 0, 0, -1], events, { magnitudes: ones(4), basis: events });
    assert.ok(isSpreadsheetErrorValue(standard));
  });
});

const diagonal = (variances: readonly number[]): Matrix => variances.map((variance, j) => variances.map((_, h) => (j === h ? variance : 0)));

describe("sizeInErrors and withinRounding", () => {
  it("measures a step by its largest share of a standard error", () => {
    assert.equal(sizeInErrors({ step: [3, -4], covariance: diagonal([9, 4]) }), 2);
    [0, -1, Number.NaN].forEach((variance) => assert.equal(sizeInErrors({ step: [0], covariance: diagonal([variance]) }), Infinity, `${variance}`));
  });

  it("holds a step within 16 units in the last place of θ, and no more", () => {
    assert.ok(withinRounding([16 * Number.EPSILON, 0], [1, 0]));
    assert.ok(!withinRounding([32 * Number.EPSILON], [1]));
    assert.ok(!withinRounding([Number.MIN_VALUE], [0]));
  });
});

describe("settledWhenStalled", () => {
  const one = diagonal([1]);
  const earlier = (size: number) => ({ step: [size], covariance: one });
  const share = ERROR_SHARE / 2;

  it("stops a step within the share once it no longer shrinks", () => {
    assert.ok(settledWhenStalled([share], [1], one, earlier(share)));
    assert.ok(settledWhenStalled([share], [1], one, earlier(share / 2)));
  });

  it("does not stop a step still shrinking, nor the first step, nor one beyond the share", () => {
    assert.ok(!settledWhenStalled([share], [1], one, earlier(1e-3)));
    assert.ok(!settledWhenStalled([share], [1], one, earlier(share * 1.01)));
    assert.ok(!settledWhenStalled([share], [1], one, null));
    assert.ok(!settledWhenStalled([ERROR_SHARE * 2], [1], one, earlier(ERROR_SHARE * 2)));
  });

  it("measures the share against each standard error, whatever the parameters' scale", () => {
    const tiny = diagonal([1e-30]);
    assert.ok(!settledWhenStalled([1e-20], [1e-20], tiny, { step: [1e-20], covariance: tiny }));
    assert.ok(settledWhenStalled([1e-29], [1e-20], tiny, { step: [1e-29], covariance: tiny }));
    assert.ok(!settledWhenStalled([1e-29], [1e-20], tiny, { step: [1e-20], covariance: tiny }));
  });

  it("compares both steps in the earlier step's standard errors, so growing errors do not pass for shrinking steps", () => {
    assert.ok(settledWhenStalled([share], [1], diagonal([100]), earlier(share * 0.6)));
    assert.ok(!settledWhenStalled([share], [1], diagonal([100]), earlier(share * 1.2)));
  });

  it("stops a step within the rounding of θ, even the first", () => {
    assert.ok(settledWhenStalled([Number.EPSILON], [1], one, null));
    assert.ok(settledWhenStalled([0], [0], diagonal([0]), null));
  });

  it("does not stop where a variance is not positive", () => {
    [0, -1, Number.NaN].forEach((variance) => assert.ok(!settledWhenStalled([ERROR_SHARE / 4], [1], diagonal([variance]), earlier(1)), `${variance}`));
  });
});

/** The information and its inverse in θ for a fit whose information in the reported parameters is `reported`. */
function atTheta(reported: Matrix, theta: readonly number[]): { information: Matrix; covariance: Matrix } {
  const jacobian = reportedJacobian(theta);
  const information = sandwich(jacobian[0]?.map((_, h) => jacobian.map((row) => row[h] ?? 0)) ?? [], reported);
  const covariance = inverse(information);
  if (isSpreadsheetErrorValue(covariance)) throw new Error("singular");
  return { information, covariance };
}

describe("identification", () => {
  it("passes a well-conditioned fit in both parameterisations", () => {
    const theta = [0.5, 0.2, 1];
    const { information, covariance } = atTheta(diagonal([1, 1, 1]), theta);
    assert.ok(identifiedAsRun(information, covariance, theta));
    assert.ok(identifiedAsReported(information, covariance, theta));
  });

  it("passes as reported, not as run, where b and c are collinear only through b/c", () => {
    const theta = [1e6, 0, 1];
    const { information, covariance } = atTheta(diagonal([1, 1, 1]), theta);
    assert.ok(!identifiedAsRun(information, covariance, theta));
    assert.ok(identifiedAsReported(information, covariance, theta));
  });

  it("fails both where the reported parameters themselves are collinear", () => {
    const theta = [0.5, 0.2, 1];
    const collinear = [
      [1, 1 - 1e-12, 0],
      [1 - 1e-12, 1, 0],
      [0, 0, 1],
    ];
    const { information, covariance } = atTheta(collinear, theta);
    assert.ok(!identifiedAsRun(information, covariance, theta));
    assert.ok(!identifiedAsReported(information, covariance, theta));
  });

  it("tries θ first, where the answer carries no cancellation, and the reported parameters only after", () => {
    assert.deepEqual(IDENTIFICATION_TESTS, [identifiedAsRun, identifiedAsReported]);
  });
});

const sums = (terms: readonly number[]): Piece[] => terms.map((term): Piece => [term, 0]);
const products = (pairs: readonly [number, number][]): Piece[] => pairs.flatMap(([u, v]) => productOf(scaledOf(u), scaledOf(v)));
const nearE = (value: number, power: number): boolean => Math.abs(value / Math.exp(power) - 1) < SOLVE_TOLERANCE;

describe("exponentOfPieces", () => {
  it("is e to the sum", () => {
    assert.equal(exponentOfPieces(sums([])), 1);
    assert.equal(exponentOfPieces(sums([0])), 1);
    assert.ok(nearE(exponentOfPieces(sums([1, 2])), 3));
  });

  it("sums the pieces exactly, at any power", () => {
    assert.ok(nearE(exponentOfPieces(sums([1e16, 1, -1e16])), 1));
    assert.ok(
      nearE(
        exponentOfPieces([
          [1, 1100],
          [-1, 1100],
          [1, 0],
        ]),
        1,
      ),
    );
  });

  it("answers the largest number where the sum overflows by its rounding only", () => {
    assert.equal(exponentOfPieces(sums([709.7827128933841])), Number.MAX_VALUE);
    assert.equal(exponentOfPieces(sums([1e-300, 709.7827128933841])), Number.MAX_VALUE);
  });

  it("measures a log past the largest number against the rounding of pieces larger still", () => {
    const withinRounding: Piece[] = [
      [1, 1080],
      [-1, 1080],
      [1, 1027],
    ];
    assert.equal(exponentOfPieces(withinRounding), Number.MAX_VALUE);
    assert.equal(exponentOfPieces([[1, 1027]]), Infinity);
  });

  it("overflows where the sum is beyond the largest by more than its rounding", () => {
    assert.equal(exponentOfPieces(sums([710])), Infinity);
    assert.equal(exponentOfPieces(sums([709, 1])), Infinity);
    assert.equal(exponentOfPieces(products([[1e308, 1e308]])), Infinity);
  });
});

describe("productOf", () => {
  const factor = Math.log(4);

  it("keeps products past the largest number, so opposite ones cancel in either factor order", () => {
    const cases: [number, number][][] = [
      [
        [factor, 1.5e308],
        [factor, -1.5e308],
        [Math.log(2), 1],
      ],
      [
        [1.5e308, factor],
        [-factor, 1.5e308],
        [1, Math.log(2)],
      ],
    ];
    cases.forEach((pairs) => assert.ok(nearE(exponentOfPieces(products(pairs)), Math.log(2)), `${pairs.join(" ")}`));
  });

  it("keeps a tiny product beside huge ones that cancel", () => {
    const huge = 1.5e308;
    const pairs: [number, number][] = [
      [huge, huge],
      [huge, -huge],
      [1e308, 1e-308],
    ];
    assert.ok(nearE(exponentOfPieces(products(pairs)), 1));
  });

  it("keeps the remainder of products that nearly cancel", () => {
    const pairs: [number, number][] = [
      [factor, 1e15],
      [factor, -999999999999999],
      [Math.log(2), 1],
    ];
    assert.ok(nearE(exponentOfPieces(products(pairs)), Math.log(8)));
  });

  it("is nothing where a factor is 0", () => {
    assert.deepEqual(productOf(scaledOf(0), scaledOf(1e308)), []);
    assert.deepEqual(productOf(scaledOf(3), scaledOf(0)), []);
  });
});

describe("tripleSum", () => {
  it("is exact where a plain product rounds the remainder away", () => {
    const x = 1 + 2 ** -30;
    const start = 1 + 3 * 2 ** -30;
    // (1 + 2⁻³⁰)³ = 1 + 3·2⁻³⁰ + 3·2⁻⁶⁰ + 2⁻⁹⁰.
    assert.equal(tripleSum(start, [x], [x], [x]), -(3 * 2 ** -60 + 2 ** -90));
    assert.equal(tripleSum(2, [], [], []), 2);
  });

  it("keeps a product whose first two factors make a subnormal number", () => {
    const [s, a, b] = [Math.exp(-700), 1e-12, 1e9];
    assert.equal(tripleSum(0, [s], [a], [b]), tripleSum(0, [s], [b], [a]));
    assert.ok(Math.abs(tripleSum(0, [s], [a], [b]) / -(s * (a * b)) - 1) < Number.EPSILON);
  });

  it("rounds a subnormal sum once, to the subnormal grid", () => {
    // 2⁻¹⁰⁷⁵·(1 + 2⁻⁵⁹) is above half the smallest subnormal; rounded to 53 bits first it is exactly half, and ties to 0.
    const pieces: Piece[] = [
      [1, -1075],
      [1, -1134],
    ];
    assert.equal(roundedSum(pieces), Number.MIN_VALUE);
    assert.equal(roundedSum([]), 0);
    assert.equal(roundedSum([[3, 0]]), 3);
  });

  it("rounds a sum just below the smallest normal number once, to the largest subnormal", () => {
    // 2⁻¹⁰²² − 5·2⁻¹⁰⁷⁷ rounds to the midpoint at 53 bits, which then ties up to the smallest normal.
    const largestSubnormal = 2 ** -1022 - Number.MIN_VALUE;
    assert.equal(tripleSum(0, [-1, -1], [2 ** -511, 2 ** -511], [2 ** -511, -5 * 2 ** -566]), largestSubnormal);
  });

  it("is the same in either order of its two factors", () => {
    const SEED = 82;
    const TRIALS = 200;
    const LENGTH = 12;
    const SPREAD = 20;
    forTrials(SEED, TRIALS, (random) => {
      const draw = (): number[] => Array.from({ length: LENGTH }, () => anyDouble(random, SPREAD));
      const [s, a, b] = [draw(), draw(), draw()];
      assert.equal(tripleSum(0, s, a, b), tripleSum(0, s, b, a), `${s} ${a} ${b}`);
    });
  });
});

/** Events at 1 with covariate 0 and a pair at ±1 at `pair`, beside four censored subjects at ±1. */
function creepingCohort(pair: number, censored: readonly [number, number, number, number]): StoredCellValue[][] {
  const MIDDLE = 166;
  const [first, second, third, fourth] = censored;
  return [
    [pair, 1, -1],
    [pair, 1, 1],
    ...Array.from({ length: MIDDLE }, (): StoredCellValue[] => [1, 1, 0]),
    [first, 0, -1],
    [second, 0, 1],
    [third, 0, -1],
    [fourth, 0, 1],
  ];
}

const weibullTable = (rows: StoredCellValue[][]): CellValue[][] =>
  spilledBeside(`=SURVREG(A1:A${rows.length}, B1:B${rows.length}, C1:C${rows.length}, "weibull")`, rows);

// The known limit: in a design dominated by a censored tail, with a very flat slope, the stalled-step stop can accept a
// creep short of the maximum, and that slope's coefficient, error and statistics then answer from where it stalled.
describe("the known limit: a stall short of the maximum on a very flat slope", () => {
  it("answers where Newton stalls on a 172-row cohort (the maximum's slope error is about 1.77e9)", () => {
    const table = weibullTable(creepingCohort(0.999999, [0.99999905, 0.99999905, 0.9999981, 0.9999988125]));
    nearRelative(table[1]?.[1], -2.2457505021106082e-7, 1e-9, "slope where Newton stalls (the maximum is near 1.27e-17)");
    near(numberAt(table, 1, 2), 200404.78854970174, 1e-9, "its error");
  });

  it("answers where Newton stalls on that cohort with its log-time differences shrunk 1e4-fold", () => {
    const table = weibullTable(creepingCohort(0.9999999999, [0.999999999905, 0.999999999905, 0.99999999981, 0.99999999988125]));
    nearRelative(table[1]?.[1], -2.2457494719019623e-11, 1e-9, "slope where Newton stalls (the maximum is near 1.27e-21)");
    near(numberAt(table, 1, 2), 20.04049805364824, 1e-9, "its error (the maximum's is about 176898)");
  });

  it("answers where Newton stalls with a censored tail far out, its z 0 to every digit shown as at the maximum", () => {
    const table = spilledBeside(`=SURVREG({0.5;2;1E-20;1E-20;1E-40;1E-25}, {1;1;0;0;0;0}, {0;0;1;-1;1;-1}, "weibull")`, ALONE);
    const [slope, error] = [numberAt(table, 1, 1), numberAt(table, 1, 2)];
    near(slope, -10.583155845589829, 1e-9, "slope where Newton stalls (the maximum is at -6.41e-10)");
    near(error, 16627833588680.584, 1e-9, "its error");
    assert.ok(Math.abs(slope / error) < 1e-12, `z ${slope / error}`);
  });
});

describe("first derivatives summed as their parts (accurate derivatives)", () => {
  const GRID = Array.from({ length: 201 }, (_, i) => (i - 100) / 2);
  it("keeps parts whose sum is the first derivative, for every law, event and censored", () => {
    DISTRIBUTIONS.forEach((distribution) => {
      const law = ERROR_LAWS[distribution];
      GRID.forEach((u) =>
        [law.event(u), law.censored(u)].forEach(({ first, firstParts }) => {
          const sum = firstParts.reduce((total, part) => total + part, 0);
          assert.ok(Math.abs(sum - first) <= 4 * Number.EPSILON * Math.max(1, Math.abs(first)), `${distribution} at ${u}: ${sum} vs ${first}`);
        }),
      );
    });
  });

  it("keeps the Weibull event's e^u apart from its 1 far below, where −expm1(u) is 1", () => {
    assert.deepEqual(ERROR_LAWS.weibull.event(-40).firstParts, [1, -Math.exp(-40)]);
    assert.deepEqual(ERROR_LAWS.weibull.event(0.5).firstParts, [-Math.expm1(0.5)]);
  });

  it("keeps the log-logistic's e^(−|u|) apart from its ±1 far out, event and censored", () => {
    const tail = logistic(-40);
    assert.deepEqual(ERROR_LAWS.loglogistic.event(40).firstParts, [-1, 2 * tail]);
    assert.deepEqual(ERROR_LAWS.loglogistic.event(-40).firstParts, [1, -2 * tail]);
    assert.deepEqual(ERROR_LAWS.loglogistic.censored(40).firstParts, [-1, tail]);
    assert.deepEqual(ERROR_LAWS.loglogistic.censored(-40).firstParts, [ERROR_LAWS.loglogistic.censored(-40).first]);
  });

  it("fits balanced event covariates whose slope rests on the e^u that −expm1(u) rounds away", () => {
    const rows: StoredCellValue[][] = [
      [0.9999991, 1, -1],
      [0.9999989, 1, -1],
      [0.999999, 1, 1],
      [0.999999, 1, 1],
      ...Array.from({ length: 196 }, (): StoredCellValue[] => [1, 1, 0]),
    ];
    const table = weibullTable(rows);
    nearRelative(table[1]?.[1], -4.30690262e-8, 1e-8, "slope");
    near(numberAt(table, 1, 2), 242.861963, 1e-8, "its error");
  });
});

// The range limit: where a variance in the fitted coordinates passes the largest double, the information's inverse
// is refused and the fit is #NUM!, even where the standard error, its square root, would be a number.
describe("the range limit: a variance past the largest double", () => {
  it("answers #NUM! for all events with a slope error near 1.5e153", () => {
    const rows: StoredCellValue[][] = [[0.5, 1, -1], [0.5, 1, 1], ...Array.from({ length: 1438 }, (): StoredCellValue[] => [1, 1, 0])];
    assert.deepEqual(weibullTable(rows), [["#NUM!"]]);
  });

  it("answers #NUM! for censored subjects far down the normal's lower tail, a slope error near 7.6e155", () => {
    const table = spilledBeside(`=SURVREG({0.5;2;3.637978807091713E-12;3.637978807091713E-12}, {1;1;0;0}, {0;0;-1;1}, "lognormal")`, ALONE);
    assert.deepEqual(table, [["#NUM!"]]);
  });
});

describe("covariates centred on their exact mean", () => {
  it("fits covariates balanced about 2 as the same covariates balanced about 0", () => {
    const cohort = (offset: number): StoredCellValue[][] => [
      [0.5, 1, offset - 1],
      [0.5, 1, offset + 1],
      ...Array.from({ length: 78 }, (): StoredCellValue[] => [1, 1, offset]),
    ];
    const [shifted, centred] = [weibullTable(cohort(2)), weibullTable(cohort(0))];
    assert.equal(numberAt(shifted, 1, 1), 0, "slope, by symmetry");
    near(numberAt(shifted, 1, 2), 5870058.343558328, 1e-9, "slope error");
    near(numberAt(shifted, 1, 2), numberAt(centred, 1, 2), 1e-12, "slope error, as centred");
    near(numberAt(shifted, 2, 1), numberAt(centred, 2, 1) - 2 * numberAt(centred, 1, 1), 1e-9, "intercept, as centred");
  });
});

/** Events at 0.5 at each early covariate, then events at 1 at the centre. */
const balancedCohort = (early: readonly number[], centre: number, rest: number): StoredCellValue[][] => [
  ...early.map((x): StoredCellValue[] => [0.5, 1, x]),
  ...Array.from({ length: rest }, (): StoredCellValue[] => [1, 1, centre]),
];

describe("covariates kept balanced through centring and scaling", () => {
  it("finds a centre the rounded sum would move by a unit in the last place (1.62 ± 0.125)", () => {
    const table = weibullTable(balancedCohort([1.495, 1.745], 1.62, 78));
    assert.equal(numberAt(table, 1, 1), 0, "slope, by symmetry");
    near(numberAt(table, 1, 2), 46960466.7485, 1e-9, "slope error");
  });

  it("keeps three asymmetric deviations that sum to 0 summing to 0 once scaled (1000 −1, −2, +3)", () => {
    const table = weibullTable(balancedCohort([999, 998, 1003], 1000, 117));
    const stretched = weibullTable(balancedCohort([975, 950, 1075], 1000, 117));
    assert.equal(numberAt(table, 1, 1), 0, "slope");
    near(numberAt(table, 1, 2), 2218673.508356441, 1e-9, "slope error");
    near(numberAt(stretched, 1, 2) * 25, numberAt(table, 1, 2), 1e-12, "the same fit with deviations 25 times as large");
  });
});

const standardOverEvents = (values: readonly number[]) =>
  covariateStandardOf(
    values,
    values.map(() => true),
  );

describe("the centre is the exact mean rounded once, a tie to the even last digit", () => {
  const TINY = 2 ** -51;
  it("rounds up past the midpoint and down short of it", () => {
    assert.equal(standardOverEvents([2, 2, TINY, 2 ** -110]).centre, 1 + 2 ** -52);
    assert.equal(standardOverEvents([2, 2, TINY, -(2 ** -110)]).centre, 1);
  });

  it("takes the even neighbour at an exact midpoint, below and above", () => {
    assert.equal(standardOverEvents([2, 2, TINY, 0]).centre, 1);
    assert.equal(standardOverEvents([2, 2, 3 * TINY, 0]).centre, 1 + 2 ** -51);
  });
});

describe("the spread is the power of two at or below the exact root mean square", () => {
  const eights = (count: number): number[] => Array.from({ length: count }, () => 8);
  it("keeps 1 where the squares sum to exactly the count, and halves just short of it", () => {
    assert.equal(standardOverEvents([13, 3, 11, 5, ...eights(64)]).spread, 1, "25 + 25 + 9 + 9 over 68");
    assert.equal(standardOverEvents([13, 3, 11, 5, ...eights(65)]).spread, 0.5, "68 over 69");
  });

  it("steps below an estimate that rounds up to a power of two", () => {
    const short = 1 - 2 ** -52;
    assert.equal(standardOverEvents([1, -1, 1, -1, short, -short]).spread, 0.5, "the squares sum to just under 6, rounded to 6");
  });

  it("keeps the rule where the root mean square is subnormal (√3·m/8 for m the smallest normal)", () => {
    const m = 2 ** -1022;
    const standard = standardOverEvents([m, m, m, m, m, m, 1.5 * m, 1.5 * m]);
    assert.equal(standard.centre, (9 * m) / 8);
    assert.equal(standard.spread, m / 8);
  });

  it("falls back to the largest deviation where the rule's power of two lies below the smallest double", () => {
    const tiny = Number.MIN_VALUE;
    assert.equal(standardOverEvents([tiny, -tiny, 0, 0]).spread, tiny, "the root mean square is tiny/√2");
  });

  it("keeps the rule where a deviation overflows (deviations 2.5K, 0.5K and six −0.5K for K = 2^1023)", () => {
    const unit = 2 ** 1023 / 64;
    const values = [107, -21, -85, -85, -85, -85, -85, -85].map((x) => x * unit);
    const standard = standardOverEvents(values);
    assert.equal(standard.centre, -53 * unit);
    assert.equal(standard.spread, 2 ** 1023);
  });
});

// A known limit: balance survives centring only where each deviation from the centre is a double; a column spanning
// more than 53 bits about its centre rounds in the subtraction, and its slope answers from the rounded deviations.
describe("the known limit: deviations the subtraction from the centre rounds", () => {
  it("answers from 1 − 2^-54 and −1 − 2^-54 rounded (the balanced maximum is slope 0, error 5870058.34)", () => {
    const m = 2 ** -54;
    const rows = balancedCohort([1, -1, 3 * m], m, 117);
    const table = weibullTable(rows);
    nearRelative(numberAt(table, 1, 1), -0.05613484323805945, 1e-8, "slope");
    nearRelative(numberAt(table, 1, 2), 1642076.7555907508, 1e-8, "slope error");
    const medians = spilledBeside(`=SURVREG(A1:A120, B1:B120, C1:C120, "weibull", "predict")`, rows);
    nearRelative(numberAt(medians, 0, 0), 0.9390141296306433, 1e-8, "median at x = 1");
  });
});
