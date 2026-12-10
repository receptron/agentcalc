// KDE: the issue's examples, the argument rules, the pure rule in kde-math.ts, and properties that hold
// for any sample. scipy's own answers are in test_kdeReference.ts. Generated cases print their seed;
// rerun with KDE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fitKde, kdeDensity, normalisedWeights, weightedVariance, type KdeModel } from "../../src/engine/functions/kde-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const DATA = [1.0, 1.5, 2.0, 2.2, 3.1, 4.0, 4.4, 6.0];

/** What `formula` (RANGE standing for the values' range down column A) answers, as one list. */
const answers = (formula: string, values: readonly StoredCellValue[] = DATA): CellValue[] =>
  spilledBeside(
    formula.replace("RANGE", `A1:A${values.length}`),
    values.map((value) => [value]),
  ).flat();

const closeTo = (actual: CellValue | undefined, expected: number, relative = 1e-14): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= relative * Math.abs(expected);

const assertClose = (actual: readonly CellValue[], expected: readonly number[]): void => {
  assert.equal(actual.length, expected.length, JSON.stringify(actual));
  expected.forEach((value, at) => assert.ok(closeTo(actual[at], value), `${String(actual[at])} vs ${value}`));
};

const fitted = (values: readonly number[], ...rest: [Parameters<typeof fitKde>[1], number[]?]): KdeModel => {
  const model = fitKde(values, ...rest);
  if (!("scale" in model)) throw new Error(`no fit: ${String(model)}`);
  return model;
};

describe("KDE, the issue's examples", () => {
  it("answers scipy's Scott and Silverman densities at each x", () => {
    assertClose(answers("=KDE(RANGE, {0;2;4;6})"), [0.06418377083997362, 0.20033168859334624, 0.1538647137314896, 0.07137844757629552]);
    assertClose(answers('=KDE(RANGE, {0;2;4;6}, "silverman")'), [0.06721650830440472, 0.19518738442739064, 0.1532342504348222, 0.07161942473017302]);
    assert.ok(closeTo(fitted(DATA, "scott").factor, 0.6597539553864471));
    assert.ok(closeTo(fitted(DATA, "silverman").factor, 0.6988271187715792));
  });
  it("takes a number as the factor, and weights as scipy's", () => {
    assertClose(answers("=KDE(RANGE, {0;2;4;6}, 0.3)"), [0.015171419509322995, 0.2736352723935374, 0.19129453381340392, 0.099393803994244]);
    const weighted = spilledBeside(
      "=KDE(A1:A8, {0;2;4;6}, , B1:B8)",
      DATA.map((value, row) => [value, [1, 2, 1, 1, 3, 1, 1, 1][row] ?? 0]),
    ).flat();
    assertClose(weighted, [0.05850910903236964, 0.2189825361858335, 0.1621022973326214, 0.05350546363226265]);
  });
});

/** What KDE answers at 2 over values down column A weighted by the weights down column B. */
const withWeights = (weights: StoredCellValue[], values: StoredCellValue[] = [1, 2, 3]): CellValue[] =>
  spilledBeside(
    `=KDE(A1:A${values.length}, 2, , B1:B${weights.length})`,
    values.map((value, row) => [value, weights[row] ?? ""]),
  ).flat();

describe("KDE's arguments", () => {
  it("reads the bandwidth in any case, and refuses another word, a factor not above 0, and text for x", () => {
    assert.deepEqual(answers('=KDE(RANGE, 2, "Silverman")'), answers('=KDE(RANGE, 2, "silverman")'));
    assert.deepEqual(answers('=KDE(RANGE, 2, "normal")'), ["#VALUE!"]);
    assert.deepEqual(answers("=KDE(RANGE, 2, 0)"), ["#NUM!"]);
    assert.deepEqual(answers("=KDE(RANGE, 2, -1)"), ["#NUM!"]);
    assert.deepEqual(answers('=KDE(RANGE, "a")'), ["#VALUE!"]);
  });
  it("answers #DIV/0! for one value or no spread, where scipy cannot fit, and leaves out blanks and text", () => {
    assert.deepEqual(answers("=KDE(RANGE, 2)", [3]), ["#DIV/0!"]);
    assert.deepEqual(answers("=KDE(RANGE, 2)", [2, 2, 2]), ["#DIV/0!"]);
    assert.deepEqual(answers("=KDE(RANGE, 2)", [1, "", "a", true, 3]), answers("=KDE(RANGE, 2)", [1, 3]));
    assert.deepEqual(answers("=KDE(RANGE, 2)", [1, "=NA()", 3]), ["#N/A"]);
  });
  it("pairs weights by position: a negative weight is #NUM!, text beside a number #VALUE!, a shape apart #VALUE!", () => {
    assert.deepEqual(withWeights([1, -1, 1]), ["#NUM!"]);
    assert.deepEqual(withWeights([1, "a", 1]), ["#VALUE!"]);
    assert.deepEqual(withWeights([1, 1]), ["#VALUE!"]);
    assert.deepEqual(withWeights([1, "a", 1, 1], [1, "", 3, 4]), withWeights([1, 1, 1], [1, 3, 4]));
    assert.deepEqual(withWeights([0, 0, 0]), ["#DIV/0!"]);
    assert.deepEqual(withWeights([0, 0, 1]), ["#DIV/0!"]);
  });
});

describe("KDE's pure rule", () => {
  it("normalises the weights, each 1/n when none are given", () => {
    assert.deepEqual(normalisedWeights(4), [0.25, 0.25, 0.25, 0.25]);
    assert.deepEqual(normalisedWeights(2, [1, 3]), [0.25, 0.75]);
    assert.equal(normalisedWeights(2, [0, 0]), DIV_ZERO_ERROR);
    assert.equal(normalisedWeights(2, [1, -1]), NUM_ERROR);
  });
  it("is the sample variance with equal weights", () => {
    assert.ok(closeTo(weightedVariance([1, 2, 3, 4], [0.25, 0.25, 0.25, 0.25]), 5 / 3));
  });
  it("subtracts before scaling, so points close together far from 0 keep their digits (scipy's 1.3986236786761228 is off in the 8th)", () => {
    const clustered = Array.from({ length: 7 }, (_, index) => 1e8 + 0.1 * index);
    assert.ok(closeTo(kdeDensity(fitted(clustered, "scott"), 1e8 + 0.25), 1.3986236619943762, 1e-15));
  });
  it("refuses fewer than two values, no spread, and a factor that is not a positive number", () => {
    assert.equal(fitKde([1], "scott"), DIV_ZERO_ERROR);
    assert.equal(fitKde([1, 1], "scott"), DIV_ZERO_ERROR);
    assert.equal(fitKde([1, 2], Number.NaN), NUM_ERROR);
    assert.equal(fitKde([1, 2], Number.POSITIVE_INFINITY), NUM_ERROR);
  });
});

const TRIALS = 100;
const baseSeed = Number(process.env["KDE_SEED"] ?? Date.now() % 1_000_000);
console.log(`KDE_SEED=${baseSeed}`);

const drawnValues = (random: Random): number[] => {
  const scale = pick(random, [1, 1e-3, 1e4]);
  return Array.from({ length: 2 + Math.floor(random() * 30) }, () => (random() < 0.3 ? Math.round(random() * 5) : random() * 5) * scale);
};

/** The trapezoid rule over a grid wide enough for the kernels' tails to vanish. */
function integral(model: KdeModel, values: readonly number[]): number {
  const [low, high] = [Math.min(...values) - 12 * model.scale, Math.max(...values) + 12 * model.scale];
  const steps = 4000;
  const step = (high - low) / steps;
  const heights = Array.from({ length: steps + 1 }, (_, at) => kdeDensity(model, low + at * step));
  return step * (heights.reduce((sum, height) => sum + height, 0) - ((heights[0] ?? 0) + (heights[steps] ?? 0)) / 2);
}

describe("KDE's properties over generated samples", () => {
  it("integrates to 1, by any bandwidth and with weights", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const values = drawnValues(random);
      if (new Set(values).size < 2) return;
      const weights = random() < 0.5 ? values.map(() => random() + 0.01) : undefined;
      const model = fitted(values, pick(random, ["scott", "silverman", 0.2 + random()]), weights);
      const area = integral(model, values);
      assert.ok(Math.abs(area - 1) < 1e-6, `seed ${baseSeed}: ${values.join(",")} area ${area}`);
    });
  });
  it("is the same for weights scaled together, and equal weights are no weights", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const values = drawnValues(random);
      if (new Set(values).size < 2) return;
      const weights = values.map(() => random() + 0.01);
      const x = (Math.min(...values) + Math.max(...values)) / 2;
      const label = `seed ${baseSeed + 1}: ${values.join(",")}`;
      const [plain, scaled] = [
        fitted(values, "scott", weights),
        fitted(
          values,
          "scott",
          weights.map((weight) => weight * 7),
        ),
      ];
      assert.ok(closeTo(kdeDensity(scaled, x), kdeDensity(plain, x), 1e-12), label);
      const [unweighted, even] = [
        fitted(values, "scott"),
        fitted(
          values,
          "scott",
          values.map(() => 2),
        ),
      ];
      assert.ok(closeTo(kdeDensity(even, x), kdeDensity(unweighted, x), 1e-12), label);
    });
  });
});
