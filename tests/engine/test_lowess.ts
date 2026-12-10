// LOWESS: worked examples from statsmodels 0.15.0, the arguments, and generated properties (seed
// printed; LOWESS_SEED reruns one).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lowess, neighbourCount, robustnessWeights } from "../../src/engine/functions/lowess-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { closeToPandas } from "./pandasReference.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const X = [1, 2, 3, 4, 5, 6, 7, 8];
const Y = [2, 4, 5, 4, 5, 7, 8, 9];

/** What `formula` spills with y down column A and x down column B. */
const beside = (formula: string, ys: readonly StoredCellValue[], xs: readonly StoredCellValue[] = X): CellValue[] =>
  spilledBeside(
    formula,
    ys.map((y, index) => [y, xs[index] ?? ""]),
  ).flat();

const assertClose = (actual: readonly CellValue[], expected: readonly number[]): void => {
  assert.equal(actual.length, expected.length);
  expected.forEach((value, index) => {
    const answer = actual[index];
    assert.ok(typeof answer === "number" && closeToPandas(answer, value), `${index}: ${String(answer)} vs ${value}`);
  });
};

describe("worked examples (statsmodels 0.15.0)", () => {
  it("fits each point with frac 2/3 and three robustness iterations by default", () => {
    assertClose(
      beside("=LOWESS(A1:A8, B1:B8)", Y),
      [2.375874082453306, 3.491148209800381, 4.423532998797457, 4.590494427044236, 5.276993725663045, 6.711063209276686, 7.933214609197885, 9.089628150586723],
    );
  });

  it("reads iterations 0 as the plain local fit, and interpolates within delta", () => {
    assertClose(
      beside("=LOWESS(A1:A8, B1:B8, 2/3, 0)", Y),
      [2.401367545230133, 3.503591192237669, 4.427378964941569, 4.572621035058431, 5.286310517529215, 6.713689482470786, 7.934358928641401, 9.09123098650033],
    );
    assertClose(
      beside("=LOWESS(A1:A8, B1:B8, 2/3, 3, 2.5)", Y),
      [2.347010823843418, 3.401153908746795, 4.4552969936501725, 4.860314143788171, 5.265331293926171, 6.598369931847611, 7.931408569769051, 9.090369246686905],
    );
  });

  it("answers in the order the points came, each tied x fitted once", () => {
    assertClose(beside("=LOWESS(A1:A6, B1:B6, 0.5)", [10, 2, 7, 4, 15, 5], [5, 1, 4, 2, 8, 3]), [10, 2, 7, 4, 15, 5]);
    assertClose(beside("=LOWESS(A1:A8, B1:B8)", [3, 1, 4, 1, 5, 9, 2, 6], [1, 1, 2, 2, 3, 5, 5, 8]), [2, 2, 2.5, 2.5, 5, 5.5, 5.5, 6.006457702259194]);
  });
});

describe("the arguments", () => {
  it("takes known_x as 1, 2, 3, … when left out, and keeps a row a row", () => {
    assert.deepEqual(beside("=LOWESS(A1:A8)", Y), beside("=LOWESS(A1:A8, B1:B8)", Y));
    assert.deepEqual(beside("=LOWESS(A1:A8, , 0.5)", Y), beside("=LOWESS(A1:A8, B1:B8, 0.5)", Y));
    const row = spilledBeside("=LOWESS(A1:H1)", [Y]);
    assert.equal(row.length, 1);
    assert.deepEqual(row[0], beside("=LOWESS(A1:A8)", Y));
  });

  it("answers one point and two points with their own y", () => {
    assert.deepEqual(beside("=LOWESS(A1:A1, B1:B1)", [7], [3]), [7]);
    assert.deepEqual(beside("=LOWESS(A1:A2, B1:B2)", [5, 1], [1, 2]), [5, 1]);
  });

  it("refuses a frac outside [0, 1], iterations outside [0, 100] and a negative delta (#NUM!)", () => {
    ["1.01", "-0.1"].forEach((frac) => assert.deepEqual(beside(`=LOWESS(A1:A8, B1:B8, ${frac})`, Y), ["#NUM!"]));
    ["-1", "101"].forEach((iterations) => assert.deepEqual(beside(`=LOWESS(A1:A8, B1:B8, 0.5, ${iterations})`, Y), ["#NUM!"]));
    assert.deepEqual(beside("=LOWESS(A1:A8, B1:B8, 0.5, 1, -1)", Y), ["#NUM!"]);
    assert.equal(beside("=LOWESS(A1:A8, B1:B8, 0, 100.7)", Y).length, Y.length);
    assert.equal(beside("=LOWESS(A1:A8, B1:B8, 1, 0, 0)", Y).length, Y.length);
  });

  it("refuses known_x of another length (#N/A), a blank or text (#VALUE!), and passes an error on", () => {
    assert.deepEqual(beside("=LOWESS(A1:A8, B1:B7)", Y), ["#N/A"]);
    assert.deepEqual(beside("=LOWESS(A1:A8, B1:B8)", [2, 4, "", 4, 5, 7, 8, 9]), ["#VALUE!"]);
    assert.deepEqual(beside("=LOWESS(A1:A8, B1:B8)", Y, [1, 2, 3, "x", 5, 6, 7, 8]), ["#VALUE!"]);
    assert.deepEqual(beside("=LOWESS(A1:A8, B1:B8)", [2, 4, "=1/0", 4, 5, 7, 8, 9]), ["#DIV/0!"]);
    assert.deepEqual(beside('=LOWESS(A1:A8, B1:B8, "a")', Y), ["#VALUE!"]);
    assert.deepEqual(beside("=LOWESS(A1:B8)", Y), ["#VALUE!"]);
  });
});

describe("the rules", () => {
  it("uses frac·n points, at least 2 and at most n", () => {
    assert.equal(neighbourCount(2 / 3, 8), 5);
    assert.equal(neighbourCount(0.3, 10), 3);
    assert.equal(neighbourCount(0, 10), 2);
    assert.equal(neighbourCount(1, 10), 10);
    assert.equal(neighbourCount(0.5, 1), 1);
  });

  it("weights residuals by the bisquare of six median residuals, all or nothing when the median is 0", () => {
    assert.deepEqual(robustnessWeights([0, 0, 0], [0, 0, 0]), [1, 1, 1]);
    assert.deepEqual(robustnessWeights([0, 0, 0, 5], [0, 0, 0, 0]), [1, 1, 1, 0]);
    const weights = robustnessWeights([1, 2, 3, 100], [0, 0, 0, 0]);
    assert.ok(closeToPandas(weights[0] ?? 0, (1 - (1 / 15) ** 2) ** 2));
    assert.equal(weights[3], 0);
  });
});

const TRIALS = 150;
const baseSeed = Number(process.env["LOWESS_SEED"] ?? Date.now() % 1_000_000);
console.log(`LOWESS_SEED=${baseSeed}`);

/** Distinct x in random order, at least three of them. */
const drawnXs = (random: Random): number[] => {
  const n = 3 + Math.floor(random() * 40);
  const sorted = Array.from({ length: n }, (_, index) => index * 2 + random());
  return sorted.toSorted(() => random() - 0.5);
};

const drawnOptions = (random: Random) => ({ frac: 0.3 + random() * 0.7, iterations: Math.floor(random() * 4), delta: random() < 0.5 ? 0 : random() * 10 });

describe("generated points", () => {
  // Only the local fit: robustness passes over an exact line weight the points by residuals of rounding size.
  it("reproduces a straight line with the local fit", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const xs = drawnXs(random);
      const [intercept, slope] = [random() * 20 - 10, random() * 4 - 2];
      const line = xs.map((x) => intercept + slope * x);
      lowess(xs, line, { ...drawnOptions(random), iterations: 0 }).forEach((fit, index) =>
        assert.ok(Math.abs(fit - (line[index] ?? 0)) < 1e-9 * Math.max(1, Math.abs(line[index] ?? 0)), `seed ${baseSeed}: ${xs.join(",")}`),
      );
    });
  });

  it("does not depend on the order the points come in", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const xs = drawnXs(random);
      const ys = xs.map((x) => Math.sin(x / 5) * 10 + random() * 3);
      const options = drawnOptions(random);
      const fit = lowess(xs, ys, options);
      const order = xs.map((_, index) => index).toSorted(() => random() - 0.5);
      const shuffled = lowess(
        order.map((index) => xs[index] ?? 0),
        order.map((index) => ys[index] ?? 0),
        options,
      );
      order.forEach((index, rank) => assert.equal(shuffled[rank], fit[index], `seed ${baseSeed}`));
    });
  });

  it("keeps every robustness weight in [0, 1]", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const ys = Array.from({ length: 1 + Math.floor(random() * 30) }, () => random() * 100 - 50);
      const fit = ys.map((y) => y + (random() - 0.5) * 20);
      robustnessWeights(ys, fit).forEach((weight) => assert.ok(weight >= 0 && weight <= 1, `seed ${baseSeed}`));
    });
  });
});
