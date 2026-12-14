// GPR against scikit-learn 1.10.0's GaussianProcessRegressor with fixed hyperparameters
// (tests/tools/generate_gpr_reference.py writes the fixtures), its argument rules both ways, and
// generated properties of normalize_y and of points far from the data.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { MAX_TABLE_CELLS } from "../../src/engine/cellArray.ts";
import { MAX_PREDICTION_WORK, MAX_TRAINING_POINTS } from "../../src/engine/functions/gaussian-process.ts";
import { exactSpill, expectClose, field, firstCell, isMatrix, isNumbers, numbersOf, rangeAt, type Cells } from "./latentSheet.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const REFERENCE_TOLERANCE = 1e-9;
const PROPERTY_TOLERANCE = 1e-9;

interface GprCase {
  kind: string;
  amplitude: number;
  length_scale: number;
  noise: number;
  shape?: number;
  points: number[][];
  values: number[];
  asked: number[][];
  mean: number[];
  deviation: number[];
  log_marginal_likelihood: number;
}

const isGprCase = (value: unknown): value is GprCase =>
  isObject(value) &&
  ["amplitude", "length_scale", "noise", "log_marginal_likelihood"].every((name) => typeof field(value, name) === "number") &&
  typeof field(value, "kind") === "string" &&
  [field(value, "values"), field(value, "mean"), field(value, "deviation")].every(isNumbers) &&
  isMatrix(field(value, "points")) &&
  isMatrix(field(value, "asked"));

const CASES = referenceCases("gpr-reference.json", isGprCase);

/** Every number within `tolerance` of the expected relative to the expected itself (an expected 0 exactly). */
function expectRelative(actual: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[], tolerance: number, label: string): void {
  assert.equal(actual.length, expected.length, `${label}: rows`);
  expected.forEach((row, r) =>
    row.forEach((value, c) => {
      const cell = actual[r]?.[c];
      const close = typeof cell === "number" && (cell === value || Math.abs(cell - value) <= tolerance * Math.abs(value));
      assert.ok(close, `${label} [${r}][${c}]: ${String(cell)} vs ${value}`);
    }),
  );
}

const widthOf = (points: readonly number[][]): number => points[0]?.length ?? 0;

/** Points, then values, then the asked points, side by side on sheet S. */
const sheetOf = (points: number[][], values: number[], asked: number[][]): Cells =>
  Array.from({ length: Math.max(points.length, asked.length) }, (_, row) => [
    ...(points[row] ?? Array.from({ length: widthOf(points) }, () => "")),
    values[row] ?? "",
    ...(asked[row] ?? []),
  ]);

const settingsText = (reference: GprCase): string =>
  [
    `"${reference.kind}"`,
    reference.noise,
    "PART",
    reference.length_scale,
    reference.amplitude,
    ...(reference.shape === undefined ? [] : [reference.shape]),
  ].join(", ");

function gprFormula(reference: GprCase, part: string): string {
  const width = widthOf(reference.points);
  const ranges = [rangeAt(0, width, reference.points.length), rangeAt(width, 1, reference.values.length), rangeAt(width + 1, width, reference.asked.length)];
  return `=GPR(${ranges.join(", ")}, ${settingsText(reference).replace("PART", part)})`;
}

const sheetOfCase = (reference: GprCase): Cells => sheetOf(reference.points, reference.values, reference.asked);

describe("GPR against scikit-learn's fixed-hyperparameter fits", () => {
  it("matches the predictive mean and standard deviation at every asked point", () => {
    CASES.forEach((reference, index) => {
      const answer = exactSpill(gprFormula(reference, ""), sheetOfCase(reference), reference.asked.length, 2);
      const expected = reference.mean.map((mean, row) => [mean, reference.deviation[row] ?? 0]);
      expectRelative(answer, expected, REFERENCE_TOLERANCE, `case ${index} (${reference.kind})`);
    });
  });

  it("matches the log marginal likelihood and labels the hyperparameters", () => {
    CASES.forEach((reference, index) => {
      const names = ["amplitude", "length_scale", ...(reference.kind === "rbf" ? [] : [reference.kind === "matern" ? "nu" : "alpha"]), "noise"];
      const rows = exactSpill(gprFormula(reference, '"parameters"'), sheetOfCase(reference), names.length + 1, 2);
      assert.deepEqual(
        rows.map((row) => row[0]),
        [...names, "log_marginal_likelihood"],
      );
      const values = [reference.amplitude, reference.length_scale, ...(reference.shape === undefined ? [] : [reference.shape]), reference.noise];
      expectRelative(
        rows.map((row) => [row[1] ?? ""]),
        [...values, reference.log_marginal_likelihood].map((value) => [value]),
        REFERENCE_TOLERANCE,
        `case ${index} parameters`,
      );
    });
  });
});

const SMALL: Cells = [
  [0, 1, 0],
  [1, 2, 1.7],
  [2.5, 0.5, 6],
  [4, 3, ""],
];
const X = "S!A1:A4";
const Y = "S!B1:B4";
const NEW = "S!C1:C3";
const gpr = (settings: string): CellValue => firstCell(`=GPR(${X}, ${Y}, ${NEW}, ${settings})`, SMALL);

describe("GPR's arguments", () => {
  it("answers #N/A for a hyperparameter left out, which only fitting could supply", () => {
    assert.equal(firstCell(`=GPR(${X}, ${Y}, ${NEW})`, SMALL), "#N/A");
    assert.equal(gpr('"rbf", , , 1.3, 2'), "#N/A");
    assert.equal(gpr('"rbf", 0.1, , , 2'), "#N/A");
    assert.equal(gpr('"rbf", 0.1, , 1.3'), "#N/A");
    assert.equal(gpr('"rational_quadratic", 0.1, , 1.3, 2'), "#N/A");
  });

  it("takes Matérn's ν as 1.5 when left out, and only 0.5, 1.5 or 2.5", () => {
    const sheet = exactSpill(`=GPR(${X}, ${Y}, ${NEW}, "matern", 0.1, , 1.3, 2)`, SMALL, 3, 2);
    assert.deepEqual(sheet, exactSpill(`=GPR(${X}, ${Y}, ${NEW}, "matern", 0.1, , 1.3, 2, 1.5)`, SMALL, 3, 2));
    assert.equal(gpr('"matern", 0.1, , 1.3, 2, 2'), "#NUM!");
    assert.equal(gpr('"rbf", 0.1, , 1.3, 2, 1'), "#VALUE!");
  });

  it("answers #NUM! for a non-positive amplitude, length scale or α, and a negative noise", () => {
    assert.equal(gpr('"rbf", 0.1, , 1.3, 0'), "#NUM!");
    assert.equal(gpr('"rbf", 0.1, , 0, 2'), "#NUM!");
    assert.equal(gpr('"rbf", -0.1, , 1.3, 2'), "#NUM!");
    assert.equal(gpr('"rational_quadratic", 0.1, , 1.3, 2, 0'), "#NUM!");
    assert.equal(typeof gpr('"rbf", 0, , 1.3, 2'), "number");
  });

  it("answers #VALUE! for another kernel or part, or text among the numbers, and passes an error cell on", () => {
    assert.equal(gpr('"linear", 0.1, , 1.3, 2'), "#VALUE!");
    assert.equal(gpr('"rbf", 0.1, "weights", 1.3, 2'), "#VALUE!");
    assert.equal(gpr('"rbf", 0.1, "weights", 0, 2'), "#VALUE!");
    assert.equal(gpr('"rbf", 0.1, "weights"'), "#VALUE!");
    assert.equal(firstCell('=GPR({0;1}, {"1";2}, {0}, "rbf", 0.1, , 1, 1)', []), "#VALUE!");
    assert.equal(firstCell('=GPR({0;1}, {1,2;3,4}, {0}, "rbf", 0.1, , 1, 1)', []), "#VALUE!");
    assert.equal(firstCell(`=GPR({0;"a"}, {1;2}, {0}, "rbf", 0.1, , 1, 1)`, []), "#VALUE!");
    const failing: Cells = [
      [0, 1],
      [1, "=NA()"],
    ];
    assert.equal(firstCell('=GPR(S!A1:A2, S!B1:B2, {0}, "rbf", 0.1, , 1, 1)', failing), "#N/A");
  });

  it("reads y as a row as well as a column", () => {
    assert.deepEqual(exactSpill('=GPR({0;1}, {1,2}, {0}, "rbf", 0.1, , 1, 1)', [], 1, 2), exactSpill('=GPR({0;1}, {1;2}, {0}, "rbf", 0.1, , 1, 1)', [], 1, 2));
  });

  it("answers #N/A for x and y of different counts or new_x of another width", () => {
    assert.equal(firstCell(`=GPR({0;1;2}, {1;2}, {0}, "rbf", 0.1, , 1, 1)`, []), "#N/A");
    assert.equal(firstCell(`=GPR({0;1}, {1;2}, {0,1}, "rbf", 0.1, , 1, 1)`, []), "#N/A");
  });
});

describe("GPR's size limits and argument order", () => {
  it("answers #NUM! past the training-point limit, before y's count is checked", () => {
    const rows = Array.from({ length: MAX_TRAINING_POINTS + 1 }, (_, row) => [row, row % 3]);
    const end = MAX_TRAINING_POINTS + 1;
    assert.equal(firstCell(`=GPR(S!A1:A${end}, S!B1:B${end}, {0}, "rbf", 0.1, , 1, 1)`, rows), "#NUM!");
    assert.equal(firstCell(`=GPR(S!A1:A${end}, S!B1:B2, {0}, "rbf", 0.1, , 1, 1)`, rows), "#NUM!");
  });

  it("answers #NUM! past the prediction-work limit", () => {
    const training = MAX_TRAINING_POINTS;
    const asked = Math.floor(MAX_PREDICTION_WORK / training ** 2) + 1;
    const rows = Array.from({ length: asked }, (_, row) => [row, row % 3, row]);
    const formula = `=GPR(S!A1:A${training}, S!B1:B${training}, S!C1:C${asked}, "rbf", 0.1, , 1, 1)`;
    assert.equal(firstCell(formula, rows), "#NUM!");
  });

  it("answers #NUM! when the prediction would not fit in a sheet, but still gives the parameters", () => {
    const tooMany = Math.floor(MAX_TABLE_CELLS / 2) + 1;
    assert.equal(firstCell(`=GPR({0}, {1}, SEQUENCE(${tooMany}), "rbf", 1, , 1, 1)`, []), "#NUM!");
    assert.equal(firstCell(`=GPR({0}, {1}, SEQUENCE(${tooMany}), "rbf", 1, "parameters", 1, 1)`, []), "amplitude");
  });

  it("checks x and y's counts before reading new_x", () => {
    assert.equal(firstCell('=GPR({0;1}, {1}, {"bad"}, "rbf", 0.1, , 1, 1)', []), "#N/A");
  });
});

// scikit-learn 1.10.0 on the small table (measured): constant y keeps its spread at 1.
const CONSTANT_Y_DEVIATIONS = [1.20369791065058, 1.22828982845426, 1.41089967034663];
// scikit-learn 1.10.0 (measured) for y {0; 1E-15}: a spread that small is kept, not taken as 1.
const NEAR_CONSTANT = { mean: 5e-16, deviation: 7.071067811865475e-16, logMarginalLikelihood: -3.2004186924588116 };
// scikit-learn 1.10.0 (measured) where its log/exp round trip of the length scale 1E10 halves a scaled distance.
const ROUND_TRIP = { mean: 1.4412484512702353, deviation: 1.2690940108927184 };
const FAR_POINT = 45035996273704960000000000;
const FAR_POINT_NEXT = 45035996273704968589934592;
// scikit-learn 1.10.0 (measured): y {-1E155; 1E155} has an infinite spread, standardises to 0 and keeps this.
const OVERFLOWING_SPREAD_LML = -2.4827853933135193;
// scikit-learn 1.10.0 (measured): 496 far-apart points, constant y, amplitude 1/(2π): the terms nearly cancel.
const CANCELLING_LML = 6.252776074688882e-13;
// The jitter alone, √1e-10 times y's spread, at a training point with no noise.
const NOISELESS_DEVIATION = 9.60143258e-6;
const NOISELESS_TOLERANCE = 1e-5;

describe("GPR where scikit-learn's own arithmetic decides", () => {
  it("sums the log diagonal in numpy's order, which decides a likelihood whose terms nearly cancel", () => {
    const formula = '=GPR(SEQUENCE(496,1,0,100), SEQUENCE(496,1,1,0), {0}, "rbf", 0, "parameters", 1, 0.159154942991895)';
    expectRelative([[exactSpill(formula, [], 4, 2)[3]?.[1] ?? ""]], [[CANCELLING_LML]], REFERENCE_TOLERANCE, "cancelling");
  });

  it("keeps a spread of 1E-15, as scikit-learn keeps a one-target spread that is not exactly 0", () => {
    const answer = exactSpill('=GPR({0;1}, {0;1E-15}, {100}, "rbf", 1, , 1, 1)', [], 1, 2);
    expectRelative(answer, [[NEAR_CONSTANT.mean, NEAR_CONSTANT.deviation]], REFERENCE_TOLERANCE, "near-constant y");
    const lml = exactSpill('=GPR({0;1}, {0;1E-15}, {100}, "rbf", 1, "parameters", 1, 1)', [], 4, 2)[3]?.[1];
    expectRelative([[lml ?? ""]], [[NEAR_CONSTANT.logMarginalLikelihood]], REFERENCE_TOLERANCE, "near-constant lml");
  });

  it("uses the hyperparameters after scikit-learn's log/exp round trip", () => {
    const sheet: Cells = [
      [0, 0, FAR_POINT_NEXT],
      [FAR_POINT, 2, ""],
    ];
    const answer = exactSpill('=GPR(S!A1:A2, S!B1:B2, S!C1, "rbf", 1, , 1E10, 1)', sheet, 1, 2);
    expectRelative(answer, [[ROUND_TRIP.mean, ROUND_TRIP.deviation]], REFERENCE_TOLERANCE, "round trip");
    const parameters = exactSpill('=GPR(S!A1:A2, S!B1:B2, S!C1, "rbf", 0.1, "parameters", 1E10, 1)', sheet, 4, 2);
    assert.deepEqual(
      parameters.slice(0, 3).map((row) => row[1]),
      [1, Math.exp(Math.log(1e10)), Math.exp(Math.log(0.1))],
    );
  });
});

describe("GPR at the edges", () => {
  it("keeps a finite log marginal likelihood where y's spread overflows, and answers #NUM! predictions, as scikit-learn", () => {
    const parameters = exactSpill('=GPR({0;1}, {-1E155;1E155}, {0}, "rbf", 1, "parameters", 1, 1)', [], 4, 2);
    expectRelative([[parameters[3]?.[1] ?? ""]], [[OVERFLOWING_SPREAD_LML]], REFERENCE_TOLERANCE, "overflowing spread");
    assert.deepEqual(exactSpill('=GPR({0;1}, {-1E155;1E155}, {0}, "rbf", 1, , 1, 1)', [], 1, 2), [["#NUM!", "#NUM!"]]);
  });

  it("answers #NUM! for the likelihood where a deviation from the mean overflows too, as scikit-learn's is not a number", () => {
    const formula = '=GPR({0;1;2}, {-1.7E308;1.7E308;1.7E308}, {0}, "rbf", 1, "parameters", 1, 1)';
    assert.equal(exactSpill(formula, [], 4, 2)[3]?.[1], "#NUM!");
  });

  it("answers a constant y as its value, with the spread taken as 1, as scikit-learn", () => {
    const sheet: Cells = SMALL.map((row) => [row[0] ?? "", 2, row[2] ?? ""]);
    const answer = exactSpill(`=GPR(${X}, ${Y}, ${NEW}, "rbf", 1, , 1, 1)`, sheet, 3, 2);
    expectRelative(
      answer,
      CONSTANT_Y_DEVIATIONS.map((deviation) => [2, deviation]),
      REFERENCE_TOLERANCE,
      "constant y",
    );
  });

  it("passes through the training values with no noise, its spread the jitter's", () => {
    const answer = numbersOf(exactSpill(`=GPR(${X}, ${Y}, ${X}, "rbf", 0, , 1, 1)`, SMALL, 4, 2));
    answer.forEach(([mean = 0, deviation = 0], row) => {
      assert.ok(Math.abs(mean - Number(SMALL[row]?.[1])) <= NOISELESS_TOLERANCE, `mean ${row}: ${mean}`);
      assert.ok(Math.abs(deviation / NOISELESS_DEVIATION - 1) <= NOISELESS_TOLERANCE, `deviation ${row}: ${deviation}`);
    });
  });

  it("answers #NUM! where the jitter rounds away and the covariance is singular, as scikit-learn raises", () => {
    assert.equal(firstCell('=GPR({0;0}, {1;2}, {0}, "rbf", 0, , 1, 1E10)', []), "#NUM!");
  });
});

const baseSeed = Number(process.env["GPR_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 20;
const KINDS = ['"rbf"', '"matern", 0.1, , 1.2, 1.5, 0.5', '"rational_quadratic", 0.1, , 1.2, 1.5, 0.8'];
const FAR = 1e6;

// The first row's y lies outside the others' range, so y never stands still.
const DISTINCT_Y = 100;
const HALF = 0.5;
const MIN_ROWS = 3;
const EXTRA_ROWS = 10;
const X_RANGE = 10;
const Y_RANGE = 20;
const HUNDREDTHS = 100;

const hundredths = (value: number): number => Math.round(value * HUNDREDTHS) / HUNDREDTHS;

const drawnSheet = (random: Random): Cells =>
  Array.from({ length: MIN_ROWS + Math.floor(random() * EXTRA_ROWS) }, (_, row) => [
    hundredths(random() * X_RANGE),
    row === 0 ? DISTINCT_Y : hundredths((random() - HALF) * Y_RANGE),
    row,
  ]);

const settingsOf = (kind: string): string => (kind === '"rbf"' ? '"rbf", 0.1, , 1.2, 1.5' : kind);

describe(`generated tables (seed ${baseSeed}; rerun with GPR_SEED=${baseSeed})`, () => {
  it("scales and shifts the answer with y, as normalize_y makes it", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const sheet = drawnSheet(random);
      const settings = settingsOf(pick(random, KINDS));
      const end = sheet.length;
      const plain = numbersOf(exactSpill(`=GPR(S!A1:A${end}, S!B1:B${end}, S!C1:C${end}, ${settings})`, sheet, end, 2));
      const moved = sheet.map(([x = 0, y = 0, asked = 0]) => [x, -3 * Number(y) + 7, asked]);
      const answer = exactSpill(`=GPR(S!A1:A${end}, S!B1:B${end}, S!C1:C${end}, ${settings})`, moved, end, 2);
      expectClose(
        answer,
        plain.map(([mean = 0, deviation = 0]) => [-3 * mean + 7, 3 * deviation]),
        PROPERTY_TOLERANCE,
        `seed ${baseSeed}`,
      );
    });
  });

  it("answers y's mean and √(amplitude + noise) times its spread far from the data", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const sheet = drawnSheet(random);
      const end = sheet.length;
      const answer = numbersOf(exactSpill(`=GPR(S!A1:A${end}, S!B1:B${end}, {${FAR}}, "rbf", 0.1, , 1.2, 1.5)`, sheet, 1, 2));
      const ys = sheet.map((row) => Number(row[1]));
      const mean = ys.reduce((sum, y) => sum + y, 0) / ys.length;
      const spread = Math.sqrt(ys.reduce((sum, y) => sum + (y - mean) ** 2, 0) / ys.length);
      const expected = [mean, Math.sqrt(1.5 + 0.1) * spread];
      expectClose(answer, [expected], PROPERTY_TOLERANCE, `seed ${baseSeed}`);
    });
  });
});
