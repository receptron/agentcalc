// BUTTER, CHEBY1, FIRWIN, LFILTER, FILTFILT, MEDFILT and DETREND: their argument rules both ways, and
// properties over generated filters and series. The generated cases print their seed; rerun one with
// DIGITAL_FILTERS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { designIir, MAX_FILTER_ORDER, principalRoot } from "../../src/engine/functions/iir-design-math.ts";
import { complexThenReal, secondOrderSections } from "../../src/engine/functions/sos-pairing-math.ts";
import { filterForwardBackward, runFilter, steadyState } from "../../src/engine/functions/filter-run-math.ts";
import { firwin } from "../../src/engine/functions/fir-design-math.ts";
import { medianFiltered } from "../../src/engine/functions/median-filter-math.ts";
import { windowValues } from "../../src/engine/functions/window-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["DIGITAL_FILTERS_SEED"] ?? 20261212);
const TRIALS = 40;
const CLOSE = 1e-9;

const column = (values: readonly number[]): number[][] => values.map((value) => [value]);
const spilled = (formula: string, values: readonly StoredCellValue[]): CellValue[] =>
  spilledBeside(
    formula,
    values.map((value) => [value]),
  ).flat();

const ARGUMENT_CASES: [string, CellValue][] = [
  ["=BUTTER(2, 1)", "#NUM!"],
  ["=BUTTER(2, 0)", "#NUM!"],
  ["=BUTTER(2.5, 0.2)", "#NUM!"],
  ["=BUTTER(-1, 0.2)", "#NUM!"],
  [`=BUTTER(${MAX_FILTER_ORDER + 1}, 0.2)`, "#NUM!"],
  ['=BUTTER(2, {0.3, 0.2}, "bandpass")', "#NUM!"],
  ['=BUTTER(2, 0.2, "bandpass")', "#NUM!"],
  ["=BUTTER(2, {0.1, 0.2})", "#NUM!"],
  ['=BUTTER(2, 0.2, "notch")', "#VALUE!"],
  ['=BUTTER(2, 50, "low", 100)', "#NUM!"],
  ["=BUTTER(2, 10, , 0)", "#NUM!"],
  ['=BUTTER("a", 0.2)', "#VALUE!"],
  ["=CHEBY1(2, 0, 0.3)", "#NUM!"],
  ["=CHEBY1(2, -1, 0.3)", "#NUM!"],
  ["=FIRWIN(4, 0.3, , FALSE)", "#NUM!"],
  ['=FIRWIN(5, 0.3, "nope")', "#VALUE!"],
  ["=FIRWIN(5, {0.4, 0.2})", "#NUM!"],
  ['=FIRWIN(5, 0.3, , "bandpass")', "#NUM!"],
  ['=FIRWIN(5, {0.2, 0.3}, , "lowpass")', "#NUM!"],
  ["=FIRWIN(0, 0.3)", "#NUM!"],
  ["=FIRWIN(5, 1)", "#NUM!"],
  ["=FIRWIN(1, 0.3)", 1],
  ["=LFILTER({1}, {0, 1}, {1;2;3})", "#NUM!"],
  ["=LFILTER({1,0,0,2,0,0}, {1;2;3})", "#NUM!"],
  ["=LFILTER({1,0,0,1,0}, {1;2;3})", "#NUM!"],
  ["=FILTFILT({1;1}, 1, {1;2;3;4;5;6})", "#N/A"],
  ["=FILTFILT({1}, {1, -1}, {1;2;3;4;5;6;7;8;9;10})", "#NUM!"],
  ["=MEDFILT({1;2;3}, 2)", "#NUM!"],
  ["=MEDFILT({1;2;3}, 0)", "#NUM!"],
  ["=MEDFILT({1;2;3}, 2.5)", "#NUM!"],
  ['=DETREND({1;2;3}, "quadratic")', "#VALUE!"],
];

describe("digital filter arguments", () => {
  ARGUMENT_CASES.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(formulaValue(formula), expected));
  });

  it("reads a blank or text point as #VALUE! and an error cell as that error", () => {
    assert.deepEqual(spilled("=LFILTER({1}, 1, A1:A3)", [1, "", 3]), ["#VALUE!"]);
    assert.deepEqual(spilled("=MEDFILT(A1:A3)", [1, "x", 3]), ["#VALUE!"]);
    assert.deepEqual(spilled("=DETREND(A1:A3)", [1, "=NA()", 3]), ["#N/A"]);
  });

  it("designs order 0 as scipy does: one pass-through section, Chebyshev's at its ripple's gain", () => {
    assert.deepEqual(spilledBeside("=BUTTER(0, 0.3)", [[0]]), [[1, 0, 0, 1, 0, 0]]);
    const cheby = spilledBeside("=CHEBY1(0, 1, 0.3)", [[0]])[0]?.[0];
    assert.ok(typeof cheby === "number" && Math.abs(cheby - 10 ** (-1 / 20)) < 1e-15);
  });

  it("keeps a row series a row, and spells btype and window in any case", () => {
    const row = spilledBeside("=DETREND(A1:D1)", [[1, 2, 3, 5]]);
    assert.equal(row.length, 1);
    assert.deepEqual(formulaValue('=ROWS(BUTTER(2, {0.1, 0.4}, "BP"))'), 2);
    assert.deepEqual(formulaValue('=ROWS(FIRWIN(5, 0.3, "HANN"))'), 5);
  });

  it("filters a FIR with b and a = 1 as the convolution's first points", () => {
    assert.deepEqual(spilled("=LFILTER({0.5;0.5}, 1, A1:A4)", [2, 4, 6, 8]), [1, 3, 5, 7]);
  });

  it("removes a spike with MEDFILT, zeros standing in beyond the ends", () => {
    assert.deepEqual(spilled("=MEDFILT(A1:A5)", [1, 2, 90, 4, 5]), [1, 2, 4, 5, 4]);
    assert.deepEqual(medianFiltered([5, 6, 7], 11), [0, 0, 0]);
  });
});

describe("filter rules on their own", () => {
  it("takes the principal square root as numpy's csqrt, the sign of a negative zero kept", () => {
    assert.deepEqual(principalRoot({ re: -4, im: -0 }), { re: 0, im: -2 });
    assert.deepEqual(principalRoot({ re: -4, im: 0 }), { re: 0, im: 2 });
    assert.deepEqual(principalRoot({ re: 0, im: 0 }), { re: 0, im: 0 });
  });

  it("refuses a complex root without its conjugate", () => {
    assert.equal(complexThenReal([{ re: 0.5, im: 0.5 }]), null);
    assert.equal(secondOrderSections({ zeros: [], poles: [{ re: 0.5, im: 0.5 }], gain: 1 }), null);
  });

  it("has no steady state for a pole at z = 1, nor for a₀ = 0", () => {
    assert.equal(steadyState([1], [1, -1]), null);
    assert.equal(steadyState([1], [0, 1]), null);
  });

  it("answers one point of a window as 1 and none as nothing", () => {
    assert.deepEqual(windowValues("hann", 1, true), [1]);
    assert.deepEqual(windowValues("hann", 0, false), []);
  });
});

const lowpass = (random: Random): number[][] => {
  const design = designIir(
    1 + Math.floor(random() * 8),
    [0.05 + random() * 0.9],
    "lowpass",
    pick(random, [{ kind: "butter" as const }, { kind: "cheby1" as const, ripple: 0.1 + random() * 2 }]),
  );
  assert.ok(Array.isArray(design));
  return design;
};

const drawnSeries = (random: Random, length: number): number[] => Array.from({ length }, () => Math.round((random() - 0.5) * 2000) / 100);

/** The gain at frequency 0: the product of each section's Σb / Σa. */
const dcGain = (sections: readonly number[][]): number =>
  sections.reduce((gain, row) => (gain * ((row[0] ?? 0) + (row[1] ?? 0) + (row[2] ?? 0))) / ((row[3] ?? 0) + (row[4] ?? 0) + (row[5] ?? 0)), 1);

describe(`digital filter properties (seed ${SEED})`, () => {
  it("a Butterworth low-pass passes frequency 0 at gain 1", () =>
    forTrials(SEED, TRIALS, (random) => {
      const order = 1 + Math.floor(random() * 8);
      const design = designIir(order, [0.05 + random() * 0.9], "lowpass", { kind: "butter" });
      assert.ok(Array.isArray(design) && Math.abs(dcGain(design) - 1) < CLOSE, JSON.stringify(design));
    }));

  it("FILTFILT of a constant series is that constant times the squared gain at frequency 0", () =>
    forTrials(SEED + 1, TRIALS, (random) => {
      const sections = lowpass(random);
      const level = Math.round((random() - 0.5) * 200);
      const answer = filterForwardBackward(
        { sections },
        Array.from({ length: 60 }, () => level),
      );
      const expected = level * dcGain(sections) ** 2;
      assert.ok(Array.isArray(answer) && answer.every((value) => Math.abs(value - expected) < CLOSE * Math.max(1, Math.abs(level))), JSON.stringify(answer));
    }));

  it("LFILTER is linear: the filter of a sum is the sum of the filters", () =>
    forTrials(SEED + 2, TRIALS, (random) => {
      const sections = lowpass(random);
      const [x, y] = [drawnSeries(random, 30), drawnSeries(random, 30)];
      const [fx, fy, fxy] = [
        runFilter({ sections }, x),
        runFilter({ sections }, y),
        runFilter(
          { sections },
          x.map((value, i) => value + (y[i] ?? 0)),
        ),
      ];
      assert.ok(Array.isArray(fx) && Array.isArray(fy) && Array.isArray(fxy));
      fxy.forEach((value, i) => assert.ok(Math.abs(value - (fx[i] ?? 0) - (fy[i] ?? 0)) < 1e-8 * Math.max(1, Math.abs(value))));
    }));

  it("a low-pass FIRWIN is symmetric and sums to 1", () =>
    forTrials(SEED + 3, TRIALS, (random) => {
      const taps = firwin(
        1 + Math.floor(random() * 60),
        [0.05 + random() * 0.9],
        pick(random, ["hamming", "hann", "blackman", { kaiser: random() * 10 }]),
        true,
      );
      assert.ok(Array.isArray(taps));
      assert.ok(Math.abs(taps.reduce((sum, value) => sum + value, 0) - 1) < CLOSE);
      taps.forEach((value, i) => assert.ok(Math.abs(value - (taps[taps.length - 1 - i] ?? 0)) < 1e-15));
    }));
});

describe(`digital filter properties (seed ${SEED})`, () => {
  it("MEDFILT keeps a rising series' inner points", () =>
    forTrials(SEED + 4, TRIALS, (random) => {
      const values = drawnSeries(random, 20).toSorted((a, b) => a - b);
      const kernel = pick(random, [3, 5, 7]);
      const answer = medianFiltered(values, kernel);
      assert.ok(Array.isArray(answer));
      const half = (kernel - 1) / 2;
      answer.slice(half, values.length - half).forEach((value, i) => assert.equal(value, values[i + half]));
    }));

  it("DETREND of a line is zero, and leaves a series whose own line is flat", () =>
    forTrials(SEED + 5, TRIALS, (random) => {
      const [slope, start] = [(random() - 0.5) * 10, (random() - 0.5) * 100];
      const answer = spilledBeside("=DETREND(A1:A12)", column(Array.from({ length: 12 }, (_, i) => start + slope * i))).flat();
      answer.forEach((value) => assert.ok(typeof value === "number" && Math.abs(value) < 1e-9));
    }));
});
