// FFT, IFFT and PERIODOGRAM, which Excel and Google Sheets do not have. Checked against numpy.fft and
// scipy.signal.periodogram (the fixture written by tests/tools/generate_fourier_reference.py), the
// argument rules both ways, and generated series against properties that need no reference: the
// inverse of the transform is the series, Parseval, a real series' transform is conjugate-symmetric,
// the transform is linear and agrees with the plain sum for short series, and the periodogram adds up
// to the variance. Generated cases print their seed; rerun one with FOURIER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { fourierTransform, type ComplexSeries, type TransformWork } from "../../src/engine/functions/fft-math.ts";
import { detrended, periodogram } from "../../src/engine/functions/periodogram-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

// Rounding allowed against the size of the series, for the lengths generated here.
const PROPERTY_TOLERANCE = 1e-11;
const GENERATED_CASES = 60;
const MAX_LENGTH = 300;
// The plain O(n²) sum is compared only up to this length, where its own rounding stays small.
const PLAIN_SUM_LENGTH = 64;
const SHORT_PRIME_LENGTH = 17;
const SHORT_POWER_LENGTH = 16;
const LARGE_PRIME_LENGTH = 65_537;
const LARGE_POWER_LENGTH = 65_536;
// Bluestein's method: the padded series, the chirp, and the inverse of their product.
const BLUESTEIN_TRANSFORMS = 3;
const NUM_ERROR = "#NUM!";
const VALUE_ERROR = "#VALUE!";

interface ReferenceCase {
  formula: string;
  column: (number | string)[];
  expected: number[][];
  tolerance: number;
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "tolerance") === "number" &&
  Array.isArray(Reflect.get(value, "column")) &&
  Array.isArray(Reflect.get(value, "expected"));

const largestDifference = (actual: unknown[][], expected: number[][]): number => {
  assert.equal(actual.length, expected.length, "the same number of rows");
  return actual.reduce<number>((largest, row, r) => {
    assert.equal(row.length, expected[r]?.length, "the same width");
    return row.reduce<number>((rowLargest, value, c) => Math.max(rowLargest, Math.abs(Number(value) - (expected[r]?.[c] ?? 0))), largest);
  }, 0);
};

describe("against numpy.fft and scipy.signal.periodogram", () => {
  it("answers every case of the fixture", () => {
    referenceCases("fourier-reference.json", isReferenceCase).forEach(({ formula, column, expected, tolerance }) => {
      const answer = spilledBeside(
        formula,
        column.map((value) => [value]),
      );
      assert.ok(
        answer.flat().every((value) => typeof value === "number"),
        `${formula}: ${JSON.stringify(answer.slice(0, 2))}`,
      );
      const difference = largestDifference(answer, expected);
      assert.ok(difference <= tolerance, `${formula} ${JSON.stringify(column)}: off by ${difference}, allowed ${tolerance}`);
    });
  });
});

describe("the complex text form", () => {
  it("writes each bin as the IM functions write a complex number, along the series", () => {
    assert.deepEqual(spilledBeside("=FFT(A1:A4)", [[1], [2], [3], [4]]), [["10"], ["-2+2i"], ["-2"], ["-2-2i"]]);
    assert.deepEqual(spilledBeside("=FFT(A1:D1)", [[1, 2, 3, 4]]), [["10", "-2+2i", "-2", "-2-2i"]]);
    assert.deepEqual(spilledBeside("=FFT(A1:D1,FALSE,TRUE)", [[1, 2, 3, 4]]), [
      [10, -2, -2, -2],
      [0, 2, 0, -2],
    ]);
  });

  it("reads complex text back, so IFFT(FFT(x)) is x, and the IM functions read the answer", () => {
    assert.deepEqual(spilledBeside("=IFFT(FFT(A1:A5))", [[1], [2], [3], [4], [5]]), [["1"], ["2"], ["3"], ["4"], ["5"]]);
    assert.deepEqual(spilledBeside("=IFFT(A1:A4)", [["10"], ["-2+2i"], ["-2"], ["-2-2j"]]), [["1"], ["2"], ["3"], ["4"]]);
    assert.deepEqual(
      spilledBeside("=IFFT(COMPLEX(A1:A4,B1:B4))", [
        [10, 0],
        [-2, 2],
        [-2, 0],
        [-2, -2],
      ]),
      [["1"], ["2"], ["3"], ["4"]],
    );
    assert.equal(formulaValue("=IMAGINARY(INDEX(FFT({1,2,3,4}),2))"), 2);
    assert.equal(formulaValue("=FFT(TRUE=TRUE)"), VALUE_ERROR);
  });

  it("answers parts below the transform's rounding as 0", () => {
    assert.deepEqual(spilledBeside("=FFT(A1:A3)", [[1], [1], [1]]), [["3"], ["0"], ["0"]]);
  });
});

describe("the arguments", () => {
  it("refuses a series that is not one row or column, a blank, a logical value and text that is not a complex number", () => {
    assert.deepEqual(
      spilledBeside("=FFT(A1:B2)", [
        [1, 2],
        [3, 4],
      ]),
      [[VALUE_ERROR]],
    );
    assert.deepEqual(spilledBeside("=FFT(A1:A3)", [[1], [""], [3]]), [[VALUE_ERROR]]);
    assert.deepEqual(spilledBeside("=FFT(A1:A3)", [[1], [true], [3]]), [[VALUE_ERROR]]);
    assert.deepEqual(spilledBeside("=FFT(A1:A3)", [[1], ["x"], [3]]), [[NUM_ERROR]]);
    assert.equal(formulaValue("=FFT({1,#N/A,3})"), "#N/A");
    assert.equal(formulaValue('=FFT({1,2},"x")'), VALUE_ERROR);
    assert.deepEqual(spilledBeside("=PERIODOGRAM(A1:A3)", [[1], ["x"], [3]]), [[VALUE_ERROR]]);
  });

  it("answers length 1", () => {
    assert.equal(formulaValue("=FFT(5)"), "5");
    assert.equal(formulaValue('=IFFT("1+i")'), "1+i");
    assert.deepEqual(spilledBeside("=FFT(A1,FALSE,TRUE)", [[-2]]), [[-2, 0]]);
    assert.deepEqual(spilledBeside("=PERIODOGRAM(A1)", [[7]]), [[0, 0]]);
  });

  it("reads fs, scaling and detrend, and refuses anything else", () => {
    assert.deepEqual(spilledBeside('=PERIODOGRAM(A1:A4,4,"SPECTRUM","None")', [[1], [0], [1], [0]]), [
      [0, 0.25],
      [1, 0],
      [2, 0.25],
    ]);
    [0, -1].forEach((fs) => assert.deepEqual(spilledBeside(`=PERIODOGRAM(A1:A4,${fs})`, [[1], [0], [1], [0]]), [[NUM_ERROR]], String(fs)));
    ['=PERIODOGRAM(A1:A4,1,"power")', '=PERIODOGRAM(A1:A4,1,"density","quadratic")', "=PERIODOGRAM(A1:A4,1,1)"].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, [[1], [0], [1], [0]]), [[VALUE_ERROR]], formula),
    );
  });

  it("takes off the mean, the least-squares line, or nothing", () => {
    assert.deepEqual(detrended([1, 2, 6], "constant"), [-2, -1, 3]);
    assert.deepEqual(detrended([1, 3, 5, 7], "linear"), [0, 0, 0, 0]);
    assert.deepEqual(detrended([1, 0, 0, 1], "linear"), [0.5, -0.5, -0.5, 0.5]);
    assert.deepEqual(detrended([4], "linear"), [0]);
    assert.deepEqual(detrended([1, 2], "none"), [1, 2]);
    assert.deepEqual(detrended([1e308, -1e308], "linear"), [0, 0]);
    assert.deepEqual(detrended([1e308, 1e308], "constant"), [0, 0]);
    assert.deepEqual(detrended([3e-320, 1e-320], "constant"), [1e-320, -1e-320]);
  });
});

describe("the arguments", () => {
  it("answers a series near the largest number whose detrended power is finite", () => {
    assert.deepEqual(spilledBeside('=PERIODOGRAM(A1:A2,1,"density","linear")', [[1e308], [-1e308]]), [
      [0, 0],
      [0.5, 0],
    ]);
  });

  it("answers a power whose square passes the largest number, or falls below the smallest, when the power itself does not", () => {
    const [high] = spilledBeside('=PERIODOGRAM(A1:A2,1E100,"density","none")', [[1e200], [-1e200]]).slice(1);
    assert.ok(Math.abs(Number(high?.[1]) / 2e300 - 1) < PROPERTY_TOLERANCE, JSON.stringify(high));
    const [low] = spilledBeside('=PERIODOGRAM(A1:A2,1E-100,"density","none")', [[1e-200], [-1e-200]]).slice(1);
    assert.ok(Math.abs(Number(low?.[1]) / 2e-300 - 1) < PROPERTY_TOLERANCE, JSON.stringify(low));
    assert.deepEqual(spilledBeside('=PERIODOGRAM(A1:A2,1,"spectrum","none")', [[1e160], [-1e160]]), [[NUM_ERROR]]);
    const [spectrumNear] = spilledBeside('=PERIODOGRAM(A1:A2,1,"spectrum","none")', [[1e150], [-1e150]]).slice(1);
    assert.ok(Math.abs(Number(spectrumNear?.[1]) / 1e300 - 1) < PROPERTY_TOLERANCE, JSON.stringify(spectrumNear));
  });

  it("keeps the digits of a subnormal series", () => {
    assert.deepEqual(
      spilledBeside("=FFT(A1:A3,FALSE,TRUE)", [[3e-320], [1e-320], [2e-320]]).map((row) => row[0]),
      [6e-320, 1.5e-320, 1.5e-320],
    );
  });

  it("answers #NUM! past the largest number", () => {
    assert.deepEqual(spilledBeside("=FFT(A1:A2,FALSE,TRUE)", [[1e308], [1e308]]), [[NUM_ERROR]]);
  });
});

const randomSeries = (random: Random, length: number): ComplexSeries => ({
  re: Array.from({ length }, () => random() * 20 - 10),
  im: Array.from({ length }, () => (random() < 0.5 ? 0 : random() * 20 - 10)),
});

const sizeOf = ({ re, im }: ComplexSeries): number => re.reduce((sum, value, k) => sum + Math.hypot(value, im[k] ?? 0), 0);

const assertSeriesClose = (actual: ComplexSeries, expected: ComplexSeries, tolerance: number, where: string): void => {
  const difference = actual.re.reduce(
    (largest, value, k) => Math.max(largest, Math.abs(value - (expected.re[k] ?? 0)), Math.abs((actual.im[k] ?? 0) - (expected.im[k] ?? 0))),
    0,
  );
  assert.equal(actual.re.length, expected.re.length, `${where}: length`);
  assert.ok(difference <= tolerance, `${where}: off by ${difference}, allowed ${tolerance}`);
};

/** Σ xⱼ·e^(−2πi·jk/n) summed plainly, the angle from jk mod n. */
const plainTransform = ({ re, im }: ComplexSeries): ComplexSeries => {
  const length = re.length;
  const terms = (k: number): { re: number; im: number }[] =>
    re.map((value, j) => {
      const angle = (-2 * Math.PI * ((j * k) % length)) / length;
      const imaginary = im[j] ?? 0;
      return { re: value * Math.cos(angle) - imaginary * Math.sin(angle), im: value * Math.sin(angle) + imaginary * Math.cos(angle) };
    });
  const bins = re.map((_, k) => terms(k).reduce((sum, term) => ({ re: sum.re + term.re, im: sum.im + term.im }), { re: 0, im: 0 }));
  return { re: bins.map((bin) => bin.re), im: bins.map((bin) => bin.im) };
};

function checkTransform(random: Random, where: string): void {
  const length = 1 + Math.floor(random() * MAX_LENGTH);
  const x = randomSeries(random, length);
  const tolerance = PROPERTY_TOLERANCE * Math.max(1, sizeOf(x));
  const spectrum = fourierTransform(x, false);
  assertSeriesClose(fourierTransform(spectrum, true), x, tolerance, `${where} n=${length}: IFFT(FFT(x)) = x`);
  const energy = x.re.reduce((sum, value, k) => sum + value ** 2 + (x.im[k] ?? 0) ** 2, 0);
  const spectralEnergy = spectrum.re.reduce((sum, value, k) => sum + value ** 2 + (spectrum.im[k] ?? 0) ** 2, 0) / length;
  assert.ok(Math.abs(energy - spectralEnergy) <= PROPERTY_TOLERANCE * Math.max(1, energy) * length, `${where} n=${length}: Parseval`);
  if (length <= PLAIN_SUM_LENGTH) assertSeriesClose(spectrum, plainTransform(x), tolerance, `${where} n=${length}: the plain sum`);
}

function checkRealAndLinear(random: Random, where: string): void {
  const length = 1 + Math.floor(random() * MAX_LENGTH);
  const x = { re: randomSeries(random, length).re, im: Array.from({ length }, () => 0) };
  const y = randomSeries(random, length);
  const [a, b] = [random() * 4 - 2, random() * 4 - 2];
  const tolerance = PROPERTY_TOLERANCE * Math.max(1, sizeOf(x) + sizeOf(y));
  const [fx, fy] = [fourierTransform(x, false), fourierTransform(y, false)];
  const mirrored = { re: fx.re.map((_, k) => fx.re[(length - k) % length] ?? 0), im: fx.im.map((_, k) => -(fx.im[(length - k) % length] ?? 0)) };
  assertSeriesClose(fx, mirrored, tolerance, `${where} n=${length}: conjugate symmetry`);
  const combined = fourierTransform(
    { re: x.re.map((value, k) => a * value + b * (y.re[k] ?? 0)), im: x.im.map((value, k) => a * value + b * (y.im[k] ?? 0)) },
    false,
  );
  const expected = { re: fx.re.map((value, k) => a * value + b * (fy.re[k] ?? 0)), im: fx.im.map((value, k) => a * value + b * (fy.im[k] ?? 0)) };
  assertSeriesClose(combined, expected, tolerance, `${where} n=${length}: linearity`);
}

const totalPower = (rows: number[][]): number => rows.reduce((sum, row) => sum + (row[1] ?? 0), 0);

function checkPeriodogram(random: Random, where: string): void {
  const length = 1 + Math.floor(random() * MAX_LENGTH);
  const values = randomSeries(random, length).re;
  const fs = 0.5 + random() * 100;
  const mean = values.reduce((sum, value) => sum + value, 0) / length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / length;
  const density = periodogram(values, fs, "density", "constant");
  const spectrum = periodogram(values, fs, "spectrum", "constant");
  assert.ok(!isSpreadsheetErrorValue(density) && !isSpreadsheetErrorValue(spectrum), where);
  const near = (actual: number, label: string): void =>
    assert.ok(Math.abs(actual - variance) <= PROPERTY_TOLERANCE * Math.max(1, variance), `${where} n=${length}: ${label} ${actual} vs ${variance}`);
  near((totalPower(density) * fs) / length, "density sum");
  near(totalPower(spectrum), "spectrum sum");
  assert.equal(density.length, Math.floor(length / 2) + 1, `${where}: bins`);
  assert.ok(
    density.every((row, bin) => Math.abs((row[0] ?? NaN) - (bin * fs) / length) <= PROPERTY_TOLERANCE * fs && (row[1] ?? -1) >= 0),
    `${where}: frequencies and powers`,
  );
}

const CHECKS = [checkTransform, checkRealAndLinear, checkPeriodogram];

describe("generated series", () => {
  const baseSeed = Number(process.env["FOURIER_SEED"] ?? Date.now() % 1_000_000);

  it(`transform, invert and measure power as the properties say (seed ${baseSeed})`, () => {
    console.log(`fourier seed ${baseSeed}`);
    Array.from({ length: GENERATED_CASES }, (_, offset) => baseSeed + offset).forEach((seed) => {
      const random = seededRandom(seed);
      CHECKS.forEach((check) => check(random, `seed ${seed} ${check.name}`));
    });
  });
});

/** The butterflies one transform of `length` runs, worked out here rather than read from the source: a
 *  power of two is one radix-2 transform, (n/2)·log₂n butterflies; any other length is Bluestein's three
 *  radix-2 transforms of the smallest power of two at or above 2n − 1. */
function expectedButterflies(length: number): number {
  if (Number.isInteger(Math.log2(length))) return radix2Butterflies(length);
  const padded = 2 ** Math.ceil(Math.log2(2 * length - 1));
  return BLUESTEIN_TRANSFORMS * radix2Butterflies(padded);
}

const radix2Butterflies = (size: number): number => (size / 2) * Math.log2(size);

/** The transform of `x` (or its inverse) with the butterflies it ran. */
function countedTransform(x: ComplexSeries, inverse: boolean): { series: ComplexSeries; butterflies: number } {
  const work: TransformWork = { butterflies: 0 };
  return { series: fourierTransform(x, inverse, work), butterflies: work.butterflies };
}

describe("the work a transform does", () => {
  it(`is the butterflies of n·log n transforms, for every length up to ${MAX_LENGTH}`, () => {
    const random = seededRandom(MAX_LENGTH);
    Array.from({ length: MAX_LENGTH }, (_, index) => index + 1).forEach((length) => {
      const x = randomSeries(random, length);
      [false, true].forEach((inverse) => assert.equal(countedTransform(x, inverse).butterflies, expectedButterflies(length), `n=${length} inverse=${inverse}`));
    });
  });
});

describe("a long series", () => {
  it(`transforms a prime length ${LARGE_PRIME_LENGTH} and a power of two ${LARGE_POWER_LENGTH} in n·log n butterflies`, () => {
    const random = seededRandom(LARGE_PRIME_LENGTH);
    // A short length of each kind first: a transform that is not n·log n fails here rather than running for minutes.
    [SHORT_PRIME_LENGTH, SHORT_POWER_LENGTH, LARGE_PRIME_LENGTH, LARGE_POWER_LENGTH].forEach((length) => {
      const x = randomSeries(random, length);
      const forward = countedTransform(x, false);
      const back = countedTransform(forward.series, true);
      assert.deepEqual([forward.butterflies, back.butterflies], [expectedButterflies(length), expectedButterflies(length)], `n=${length}`);
      assertSeriesClose(back.series, x, PROPERTY_TOLERANCE * sizeOf(x), `n=${length}`);
    });
  });
});
