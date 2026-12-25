// WINSORIZE, BOXCOX and YEOJOHNSON: the issue's examples from scipy 1.18.1, the arguments, the rules,
// and generated properties (seed printed; POWER_TRANSFORMS_SEED reruns one).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boxcoxLambda, yeojohnsonLambda } from "../../src/engine/functions/power-lambda-math.ts";
import { boxcox, boxcoxLogLikelihood, winsorize, yeojohnson, yeojohnsonLogLikelihood } from "../../src/engine/functions/power-transforms-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

/** What `formula` spills over the values down column A, as one list. */
const down = (formula: string, values: readonly StoredCellValue[]): CellValue[] =>
  spilledBeside(
    formula.replace("DATA", `A1:A${values.length}`),
    values.map((value) => [value]),
  ).flat();

const closeTo = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

const assertClose = (actual: readonly CellValue[], expected: readonly number[], tolerance: number): void => {
  assert.equal(actual.length, expected.length);
  expected.forEach((value, at) => assert.ok(closeTo(actual[at], value, tolerance), `${at}: ${String(actual[at])} vs ${value}`));
};

const TEN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100];
const SKEWED = [1.2, 2.5, 3.1, 4.8, 7.9, 12.4, 20.1, 33.0];
const SIGNED = [-2, -0.5, 0, 1, 3.5, 8];

describe("the issue's examples (scipy 1.18.1)", () => {
  it("WINSORIZE cuts floor(limit·n) from each tail, laid out as the data", () => {
    assert.deepEqual(down("=WINSORIZE(DATA, 0.1, 0.1)", TEN), [2, 2, 3, 4, 5, 6, 7, 8, 9, 9]);
    assert.deepEqual(down("=WINSORIZE(DATA, 0, 0.2)", TEN), [1, 2, 3, 4, 5, 6, 7, 8, 8, 8]);
    assert.deepEqual(down("=WINSORIZE(DATA, 0.1)", TEN), down("=WINSORIZE(DATA, 0.1, 0.1)", TEN));
    assert.deepEqual(spilledBeside("=WINSORIZE(A1:J1, 0.1)", [TEN]), [[2, 2, 3, 4, 5, 6, 7, 8, 9, 9]]);
  });

  it("BOXCOX finds scipy's lambda to its tolerance and transforms at a given one", () => {
    const [lambda] = down('=BOXCOX(DATA, , "lambda")', SKEWED);
    assert.ok(closeTo(lambda, -0.011387040305786467, 1e-7), String(lambda));
    assertClose(
      down("=BOXCOX(DATA)", SKEWED),
      [
        0.18213242854199485, 0.9115270987168735, 1.124145200748697, 1.5546897326033577, 2.0427301817957626, 2.4819488446919955, 2.9500324981792363,
        3.4278157289396805,
      ],
      1e-7,
    );
    assertClose(
      down("=BOXCOX(DATA, 0.5)", SKEWED),
      [
        0.1908902300206644, 1.1622776601683793, 1.5213633723318019, 2.381780460041329, 3.621387729022079, 5.042726744663604, 6.966604708583959,
        9.489125293076057,
      ],
      1e-15,
    );
    assert.deepEqual(down('=BOXCOX(DATA, 0.5, "LAMBDA")', SKEWED), [0.5]);
  });

  it("YEOJOHNSON finds scipy's lambda to its tolerance, over values of both signs", () => {
    const [lambda] = down('=YEOJOHNSON(DATA, , "lambda")', SIGNED);
    assert.ok(closeTo(lambda, 0.48539949996638626, 1e-7), String(lambda));
    assertClose(
      down("=YEOJOHNSON(DATA)", SIGNED),
      [-2.825941400161052, -0.5599003070342038, 0, 0.8240088458987349, 2.2151719033177897, 3.9251907680992497],
      1e-7,
    );
  });
});

describe("the arguments", () => {
  it("refuses limits outside [0, 1] and a lower limit of 1", () => {
    [", -0.1", ", 1", ", 1.5", ", 0.1, -0.1", ", 0.1, 1.1"].forEach((limits) => assert.deepEqual(down(`=WINSORIZE(DATA${limits})`, TEN), ["#NUM!"], limits));
    assert.deepEqual(down("=WINSORIZE(DATA, 0, 1)", [3, 1, 2]), [3, 3, 3]);
  });

  it("reads data as a series: a blank or text is #VALUE!, an error the answer", () => {
    assert.deepEqual(down("=BOXCOX(DATA)", [1, "", 3]), ["#VALUE!"]);
    assert.deepEqual(down("=YEOJOHNSON(DATA)", [1, "a", 3]), ["#VALUE!"]);
    assert.deepEqual(down("=WINSORIZE(DATA, 0.1)", [1, "=NA()", 3]), ["#N/A"]);
  });

  it("refuses Box-Cox's lambda for a value not above 0 or constant data, and an unknown part", () => {
    assert.deepEqual(down("=BOXCOX(DATA)", [0, 1, 2]), ["#NUM!"]);
    assert.deepEqual(down("=BOXCOX(DATA)", [-1, 1, 2]), ["#NUM!"]);
    assert.deepEqual(down("=BOXCOX(DATA)", [3, 3, 3]), ["#DIV/0!"]);
    assert.deepEqual(down("=YEOJOHNSON(DATA)", [3, 3, 3]), ["#DIV/0!"]);
    assert.deepEqual(down('=BOXCOX(DATA, 1, "x")', [1, 2]), ["#VALUE!"]);
  });

  it("answers a value scipy gives as NaN or infinite as #NUM! in its cell, and Yeo-Johnson of zeros at lambda 1", () => {
    assert.deepEqual(down("=BOXCOX(DATA, 0.5)", [0, -1, 4]), [-2, "#NUM!", 2]);
    assert.deepEqual(down("=BOXCOX(DATA, 0)", [0, 1]), ["#NUM!", 0]);
    assert.deepEqual(down('=YEOJOHNSON(DATA, , "lambda")', [0, 0, 0]), [1]);
  });
});

describe("the rules", () => {
  it("transform at lambda 0 and 2 by the logs, as scipy", () => {
    assert.equal(boxcox(Math.E, 0), 1);
    assert.equal(yeojohnson(Math.E - 1, 0), 1);
    assert.equal(yeojohnson(1 - Math.E, 2), -1);
  });

  it("winsorize leaves the data alone with no cut and refuses nothing itself", () => {
    assert.deepEqual(winsorize([3, 1, 2], 0, 0), [3, 1, 2]);
    assert.deepEqual(winsorize([3, 1, 2], 0.2, 0.2), [3, 1, 2]);
  });

  it("refuses a lambda where scipy raises", () => {
    assert.equal(boxcoxLambda([1]), DIV_ZERO_ERROR);
    assert.equal(boxcoxLambda([1, Number.POSITIVE_INFINITY]), NUM_ERROR);
    assert.equal(yeojohnsonLambda([2]), DIV_ZERO_ERROR);
    // scipy: "The lower bound exceeds the upper bound."
    assert.equal(yeojohnsonLambda([-1e200, 1e200]), NUM_ERROR);
    assert.equal(yeojohnsonLambda([-1e150, 2, 5e149]), NUM_ERROR);
  });
});

const TRIALS = 60;
const baseSeed = Number(process.env["POWER_TRANSFORMS_SEED"] ?? Date.now() % 1_000_000);
console.log(`POWER_TRANSFORMS_SEED=${baseSeed}`);

const drawnPositive = (random: Random): number[] => {
  const scale = pick(random, [1, 1e-4, 1e5]);
  return Array.from({ length: 3 + Math.floor(random() * 30) }, () => Math.exp(random() * 4) * scale);
};

/** Measured, not derived: the generated samples' rounding at a flat peak stays within a few ulps of its two parts' sizes. */
const LIKELIHOOD_ROUNDING_ULPS = 4;

/** A margin for rounding in a log-likelihood (λ − 1)·Σ logs − n/2 · log var at lambda, scaled by its two parts. */
const likelihoodRounding = (likelihood: number, lambda: number, logs: readonly number[]): number =>
  LIKELIHOOD_ROUNDING_ULPS * Number.EPSILON * (Math.abs(likelihood) + Math.abs(lambda - 1) * logs.reduce((total, log) => total + Math.abs(log), 0));

describe("the maximum-likelihood lambda over generated samples", () => {
  it("is a peak: the likelihood is no higher a little either side, beyond its rounding", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const values = drawnPositive(random);
      const signed = values.map((value) => (random() < 0.4 ? -value : value));
      [
        { lambda: boxcoxLambda(values), likelihood: (at: number) => boxcoxLogLikelihood(values, at), logs: values.map(Math.log) },
        {
          lambda: yeojohnsonLambda(signed),
          likelihood: (at: number) => yeojohnsonLogLikelihood(signed, at),
          logs: signed.map((value) => Math.log1p(Math.abs(value))),
        },
      ].forEach(({ lambda, likelihood, logs }) => {
        if (typeof lambda !== "number") return assert.fail(`seed ${baseSeed}: ${String(lambda)}`);
        const [step, peak] = [1e-4 * Math.max(1, Math.abs(lambda)), likelihood(lambda)];
        const sides = Math.max(likelihood(lambda - step), likelihood(lambda + step));
        assert.ok(peak >= sides - likelihoodRounding(peak, lambda, logs), `seed ${baseSeed}: ${values.join(",")} signed ${signed.join(",")}`);
      });
    });
  });

  it("does not move when the data are scaled, for Box-Cox", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const values = drawnPositive(random);
      const [lambda, scaled] = [boxcoxLambda(values), boxcoxLambda(values.map((value) => value * 8))];
      assert.ok(
        typeof lambda === "number" && typeof scaled === "number" && Math.abs(lambda - scaled) <= 1e-7 * Math.max(1, Math.abs(lambda)),
        `seed ${baseSeed}: ${String(lambda)} ${String(scaled)}`,
      );
    });
  });
});
