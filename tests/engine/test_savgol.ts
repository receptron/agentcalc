// SAVGOL and CONVOLVE: worked examples from scipy 1.18.1 and numpy 2.5.2, the arguments, and
// generated properties (seed printed; SAVGOL_SEED reruns one).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { convolve, extendedIndex, savgol, savgolCoefficients } from "../../src/engine/functions/savgol-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { closeToPandas } from "./pandasReference.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const Y = [2, 4, 5, 4, 5, 7, 8, 9];

/** What `formula` spills with the first list down column A and the second down column B. */
const beside = (formula: string, first: readonly StoredCellValue[], second: readonly StoredCellValue[] = []): CellValue[] =>
  spilledBeside(
    formula,
    Array.from({ length: Math.max(first.length, second.length) }, (_, index) => [first[index] ?? "", second[index] ?? ""]),
  ).flat();

const assertClose = (actual: readonly CellValue[], expected: readonly number[]): void => {
  assert.equal(actual.length, expected.length, JSON.stringify(actual));
  expected.forEach((value, index) => {
    const answer = actual[index];
    assert.ok(typeof answer === "number" && closeToPandas(answer, value), `${index}: ${String(answer)} vs ${value}`);
  });
};

describe("worked examples (scipy 1.18.1, numpy 2.5.2)", () => {
  it("smooths with a quadratic over five points, the ends fitted to the first and last window", () => {
    assertClose(
      beside("=SAVGOL(A1:A8, 5, 2)", Y),
      [2.22857142857143, 3.685714285714286, 4.571428571428569, 4.428571428571426, 5.085714285714284, 6.74285714285714, 7.971428571428578, 9.057142857142862],
    );
  });

  it("extends the series by the mode instead, and takes a derivative over delta", () => {
    const nearest = beside('=SAVGOL(A1:A8, 5, 2, 0, 1, "nearest")', Y);
    const mirror = beside('=SAVGOL(A1:A8, 5, 2, 0, 1, "mirror")', Y);
    assert.notDeepEqual(nearest, mirror);
    assertClose(nearest.slice(2, 6), [4.571428571428569, 4.428571428571426, 5.085714285714284, 6.74285714285714]);
    assertClose(beside("=SAVGOL(A1:A8, 5, 1, 2)", Y), [0, 0, 0, 0, 0, 0, 0, 0]);
    assertClose(beside("=SAVGOL(A1:A8, 3, 1, 1, 0.5)", [1, 3, 5, 7, 9, 11, 13, 15]), [4, 4, 4, 4, 4, 4, 4, 4]);
  });

  it("convolves in numpy's three modes, along the first series", () => {
    assertClose(beside("=CONVOLVE(A1:A3, B1:B3)", [1, 2, 3], [0, 1, 0.5]), [0, 1, 2.5, 4, 1.5]);
    assertClose(beside('=CONVOLVE(A1:A3, B1:B3, "same")', [1, 2, 3], [0, 1, 0.5]), [1, 2.5, 4]);
    assertClose(beside('=CONVOLVE(A1:A3, B1:B3, "valid")', [1, 2, 3], [0, 1, 0.5]), [2.5]);
    assertClose(beside('=CONVOLVE(A1:A2, B1:B4, "same")', [1, 2], [3, 4, 5, 6]), [3, 10, 13, 16]);
    assert.deepEqual(spilledBeside("=CONVOLVE(A1:C1, {1;1})", [[1, 2, 3]]), [[1, 3, 5, 3]]);
  });
});

describe("the arguments", () => {
  it("keeps a row a row", () => {
    assert.deepEqual(spilledBeside("=SAVGOL(A1:H1, 5, 2)", [Y]), [beside("=SAVGOL(A1:A8, 5, 2)", Y)]);
  });

  it("truncates the window, order and derivative, and reads the mode in any case", () => {
    assert.deepEqual(beside("=SAVGOL(A1:A8, 5.9, 2.5)", Y), beside("=SAVGOL(A1:A8, 5, 2)", Y));
    assert.deepEqual(beside('=SAVGOL(A1:A8, 5, 2, , , "WRAP")', Y), beside('=SAVGOL(A1:A8, 5, 2, 0, 1, "wrap")', Y));
  });

  it("refuses a window outside 1 … the points, an order outside 0 … window − 1 and a negative derivative (#NUM!)", () => {
    ["0, 0", "9, 2", "5, 5", "5, -1", "5, 2, -1"].forEach((numbers) => assert.deepEqual(beside(`=SAVGOL(A1:A8, ${numbers})`, Y), ["#NUM!"], numbers));
    assert.deepEqual(beside('=SAVGOL(A1:A8, 9, 2, 0, 1, "mirror")', Y), ["#NUM!"]);
    assert.deepEqual(beside("=SAVGOL(A1:A8, 5, 2, 1, 0)", Y), ["#DIV/0!"]);
    assert.equal(beside("=SAVGOL(A1:A8, 5, 2, 0, 0)", Y).length, Y.length);
  });

  it("refuses another mode, a blank or text (#VALUE!), and passes an error on", () => {
    assert.deepEqual(beside('=SAVGOL(A1:A8, 5, 2, 0, 1, "reflect")', Y), ["#VALUE!"]);
    assert.deepEqual(beside('=CONVOLVE(A1:A3, B1:B3, "middle")', [1, 2, 3], [1, 2, 3]), ["#VALUE!"]);
    assert.deepEqual(beside("=SAVGOL(A1:A8, 5, 2)", [2, 4, "", 4, 5, 7, 8, 9]), ["#VALUE!"]);
    assert.deepEqual(beside("=CONVOLVE(A1:A3, B1:B3)", [1, 2, 3], [1, "x", 3]), ["#VALUE!"]);
    assert.deepEqual(beside("=SAVGOL(A1:A8, 5, 2)", [2, 4, "=1/0", 4, 5, 7, 8, 9]), ["#DIV/0!"]);
    assert.deepEqual(beside('=SAVGOL(A1:A8, "a", 2)', Y), ["#VALUE!"]);
  });
});

/** Where each position around a series of four points reads from in `mode`. */
const indicesOverFour = (mode: "mirror" | "nearest" | "constant" | "wrap"): (number | undefined)[] =>
  [-3, -2, -1, 0, 3, 4, 5, 6].map((index) => extendedIndex(index, 4, mode));
const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

describe("the rules", () => {
  it("gives the textbook weights for five points and a quadratic", () => {
    const weights = savgolCoefficients(5, 2, 0, 1, 2);
    [-3, 12, 17, 12, -3].forEach((numerator, index) => assert.ok(closeToPandas(weights[index] ?? 0, numerator / 35)));
  });

  it("extends past the ends as ndimage does in each mode", () => {
    assert.deepEqual(indicesOverFour("mirror"), [3, 2, 1, 0, 3, 2, 1, 0]);
    assert.deepEqual(indicesOverFour("nearest"), [0, 0, 0, 0, 3, 3, 3, 3]);
    assert.deepEqual(indicesOverFour("constant"), [undefined, undefined, undefined, 0, 3, undefined, undefined, undefined]);
    assert.deepEqual(indicesOverFour("wrap"), [1, 2, 3, 0, 3, 0, 1, 2]);
    assert.equal(extendedIndex(-5, 1, "mirror"), 0);
  });
});

const TRIALS = 150;
const baseSeed = Number(process.env["SAVGOL_SEED"] ?? Date.now() % 1_000_000);
console.log(`SAVGOL_SEED=${baseSeed}`);

const drawnSeries = (random: Random, least = 1): number[] =>
  Array.from({ length: least + Math.floor(random() * 40) }, () => Math.round((random() * 20 - 10) * 1000) / 1000);
const MODES = ["interp", "mirror", "nearest", "constant", "wrap"] as const;

describe("generated series", () => {
  it("keeps a polynomial of degree up to the order (an odd window, centred on its point)", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const window = 1 + 2 * Math.floor(random() * 6);
      const order = Math.floor(random() * Math.min(window, 4));
      const terms = Array.from({ length: order + 1 }, () => random() * 2 - 1);
      const values = Array.from({ length: window + Math.floor(random() * 30) }, (_, x) =>
        terms.reduce((sum, term, power) => sum + term * (x / 10) ** power, 0),
      );
      savgol(values, { window, order, deriv: 0, delta: 1, mode: "interp" }).forEach((value, index) =>
        assert.ok(Math.abs(value - (values[index] ?? 0)) < 1e-9, `seed ${baseSeed}: window ${window}, order ${order}, point ${index}`),
      );
    });
  });

  it("is linear: the smooth of a sum is the sum of the smooths", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const first = drawnSeries(random, 1);
      const second = first.map(() => random() * 10 - 5);
      const window = 1 + Math.floor(random() * first.length);
      const options = { window, order: Math.floor(random() * Math.min(window, 5)), deriv: Math.floor(random() * 2), delta: 1, mode: pick(random, MODES) };
      const [a, b, sum] = [first, second, first.map((value, index) => value + (second[index] ?? 0))].map((values) => savgol(values, options));
      (sum ?? []).forEach((value, index) => assert.ok(Math.abs(value - ((a?.[index] ?? 0) + (b?.[index] ?? 0))) < 1e-8, `seed ${baseSeed}`));
    });
  });

  it("convolves commutatively, with the full length and the sums of products", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const [a, v] = [drawnSeries(random), drawnSeries(random)];
      const full = convolve(a, v, "full");
      assert.equal(full.length, a.length + v.length - 1);
      convolve(v, a, "full").forEach((value, index) => assert.ok(Math.abs(value - (full[index] ?? 0)) < 1e-9, `seed ${baseSeed}`));
      assert.ok(Math.abs(total(full) - total(a) * total(v)) < 1e-6 * Math.max(1, Math.abs(total(a) * total(v))), `seed ${baseSeed}`);
    });
  });
});
