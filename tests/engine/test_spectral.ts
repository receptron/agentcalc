// WELCH, CSD, COHERENCE, WINDOW, RFFT, FFTFREQ, RFFTFREQ, HILBERT and CORRELATE: their argument rules both
// ways, and properties over generated series. The generated cases print their seed; rerun one with
// SPECTRAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { correlation } from "../../src/engine/functions/spectral-math.ts";
import { crossSpectrum, MAX_SEGMENT_POINTS, type SegmentPlan } from "../../src/engine/functions/welch-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["SPECTRAL_SEED"] ?? 20261212);
const TRIALS = 20;
const TOLERANCE = 1e-10;
// More products than a direct correlation takes, so the transform computes it.
const TRANSFORM_SIZES = [4000, 2600];

const column = (values: readonly number[]): StoredCellValue[][] => values.map((value) => [value]);
const columns = (left: readonly number[], right: readonly number[]): StoredCellValue[][] =>
  Array.from({ length: Math.max(left.length, right.length) }, (_, r) => [left[r] ?? "", right[r] ?? ""]);
const drawn = (random: Random, length: number): number[] => Array.from({ length }, () => Math.round((random() - 0.5) * 2000) / 100);
const near = (actual: CellValue | undefined, expected: number, scale = 1): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= TOLERANCE * Math.max(1, scale);

describe("spectral arguments", () => {
  const sixteen = Array.from({ length: 16 }, (_, i) => Math.sin(i) + i / 4);
  const firstCell = (formula: string, rows: StoredCellValue[][] = column(sixteen)): CellValue => spilledBeside(formula, rows)[0]?.[0] ?? "";
  const cases: [string, CellValue, StoredCellValue[][]?][] = [
    ["=WELCH(A1:A16, 1, 17)", "#NUM!"],
    ["=WELCH(A1:A16, 1, 0)", "#NUM!"],
    ["=WELCH(A1:A16, 1, 8, 8)", "#NUM!"],
    ["=WELCH(A1:A16, 0)", "#NUM!"],
    ['=WELCH(A1:A16, 1, 8, , "nosuch")', "#VALUE!"],
    ['=WELCH(A1:A16, 1, 8, , , "quadratic")', "#VALUE!"],
    ['=WELCH(A1:A16, 1, 8, , , , "power")', "#VALUE!"],
    ["=WELCH(A1:A3)", "#VALUE!", [[1], ["a"], [3]]],
    ["=WELCH(A1:A3)", "#N/A", [[1], ["=NA()"], [3]]],
    ["=CSD(A1:A4, B1:B3)", "#N/A", columns([1, 2, 3, 4], [1, 2, 3])],
    ["=COHERENCE(A1:A4, B1:B3)", "#N/A", columns([1, 2, 3, 4], [1, 2, 3])],
    ["=WINDOW(, 4)", "#VALUE!"],
    ['=WINDOW("hann", 0)', "#NUM!"],
    ['=WINDOW("hann", 2.5)', "#NUM!"],
    ['=WINDOW("hann", 2000000)', "#NUM!"],
    ['=WINDOW("nosuch", 4)', "#VALUE!"],
    ["=FFTFREQ(0)", "#NUM!"],
    ["=FFTFREQ(4.5)", "#NUM!"],
    ["=FFTFREQ(4, 0)", "#DIV/0!"],
    ["=RFFTFREQ(4, 0)", "#DIV/0!"],
    ['=HILBERT(A1:A16, "phase")', "#VALUE!"],
    ['=CORRELATE(A1:A16, A1:A16, "circular")', "#VALUE!"],
    ["=RFFT(A1:A3)", "#VALUE!", [[1], [""], [3]]],
  ];
  cases.forEach(([formula, expected, rows]) => {
    it(`${formula} is ${String(expected)}`, () => assert.equal(firstCell(formula, rows), expected));
  });

  it("answers #DIV/0! for COHERENCE at a bin where a series has no power", () =>
    assert.deepEqual(
      spilledBeside("=COHERENCE(A1:A4, B1:B4, 1, 4)", columns([5, 5, 5, 5], [1, 2, 4, 3])).map((row) => row[1]),
      ["#DIV/0!", "#DIV/0!", "#DIV/0!"],
    ));

  it("reads window names in any case, periodic by default and symmetric with FALSE", () => {
    assert.deepEqual(spilledBeside('=WINDOW("HANN", 4)', [[0]]), [[0], [0.5], [1], [0.5]]);
    const symmetric = spilledBeside('=WINDOW("hann", 4, FALSE)', [[0]]).flat();
    [0, 0.75, 0.75, 0].forEach((value, i) => assert.ok(near(symmetric[i], value), String(symmetric[i])));
  });

  it("answers numpy's bin frequencies, negative past the middle", () => {
    assert.deepEqual(spilledBeside("=FFTFREQ(4)", [[0]]), [[0], [0.25], [-0.5], [-0.25]]);
    assert.deepEqual(spilledBeside("=RFFTFREQ(4)", [[0]]), [[0], [0.25], [0.5]]);
  });

  it("answers each lag beside its correlation", () =>
    assert.deepEqual(spilledBeside("=CORRELATE({1,2,3}, {0,1,0.5})", [[0]]), [
      [-2, 0.5],
      [-1, 2],
      [0, 3.5],
      [1, 3],
      [2, 0],
    ]));

  it("keeps a row series a row, and lays one point out as a column as FFT does", () => {
    assert.equal(spilledBeside("=RFFT(A1:D1, TRUE)", [[1, 2, 3, 4]]).length, 2);
    assert.equal(spilledBeside('=HILBERT(A1:D1, "envelope")', [[1, 2, 3, 4]]).length, 1);
    assert.deepEqual(spilledBeside("=RFFT(A1, TRUE)", [[3]]), [[3, 0]]);
  });

  it("reads a number as Kaiser's beta: 0 is the boxcar", () => {
    assert.equal(formulaValue("=ROWS(WINDOW(8.6, 11))"), 11);
    assert.deepEqual(spilledBeside("=WINDOW(0, 3)", [[0]]), [[1], [1], [1]]);
  });

  it("refuses a segment plan past its budget of points", () => {
    const plan: SegmentPlan = { length: 4, overlap: 3, window: [1, 1, 1, 1], detrend: "none", fs: 1, scaling: "density" };
    const long = Array.from({ length: MAX_SEGMENT_POINTS / plan.length + plan.length }, () => 1);
    assert.equal(crossSpectrum(long, long, plan), NUM_ERROR);
  });
});

describe(`spectral properties (seed ${SEED})`, () => {
  it("WELCH over one boxcar segment the length of the series is PERIODOGRAM", () =>
    forTrials(SEED, TRIALS, (random) => {
      const n = 2 + Math.floor(random() * 60);
      const x = drawn(random, n);
      const welch = spilledBeside(`=WELCH(A1:A${n}, 3, ${n}, 0, "boxcar")`, column(x));
      const periodogram = spilledBeside(`=PERIODOGRAM(A1:A${n}, 3)`, column(x));
      const largest = Math.max(...periodogram.map((row) => Math.abs(Number(row[1]))));
      periodogram.forEach((row, r) => row.forEach((value, c) => assert.ok(near(welch[r]?.[c], Number(value), largest), `${r},${c}`)));
    }));

  it("COHERENCE of a series with a multiple of itself is 1", () =>
    forTrials(SEED + 1, TRIALS, (random) => {
      const n = 8 + Math.floor(random() * 60);
      const x = drawn(random, n);
      const coherence = spilledBeside(
        `=COHERENCE(A1:A${n}, B1:B${n}, 1, 8)`,
        columns(
          x,
          x.map((value) => -3 * value),
        ),
      );
      coherence.forEach((row) => assert.ok(row[1] === "#DIV/0!" || near(row[1], 1), String(row[1])));
    }));

  it("HILBERT's envelope of a whole number of cosine cycles is the amplitude", () =>
    forTrials(SEED + 2, TRIALS, (random) => {
      const n = 8 + Math.floor(random() * 60);
      const cycles = 1 + Math.floor(random() * (n / 2 - 1));
      const amplitude = 0.5 + random() * 5;
      const x = Array.from({ length: n }, (_, t) => amplitude * Math.cos((2 * Math.PI * cycles * t) / n));
      spilledBeside(`=HILBERT(A1:A${n}, "envelope")`, column(x)).forEach((row) => assert.ok(near(row[0], amplitude, amplitude), String(row[0])));
    }));

  it("RFFT is FFT's first n/2 + 1 bins", () =>
    forTrials(SEED + 3, TRIALS, (random) => {
      const n = 1 + Math.floor(random() * 50);
      const x = drawn(random, n);
      const half = spilledBeside(`=RFFT(A1:A${n}, TRUE)`, column(x));
      const full = spilledBeside(`=FFT(A1:A${n}, FALSE, TRUE)`, column(x));
      assert.deepEqual(half, full.slice(0, Math.floor(n / 2) + 1));
    }));

  it("CORRELATE through the transform agrees with the sums written out", () =>
    forTrials(SEED + 4, 1, (random) => {
      const [a, b] = TRANSFORM_SIZES.map((size) => drawn(random, size));
      const rows = correlation(a ?? [], b ?? [], "valid");
      const largest = Math.max(...rows.map((row) => Math.abs(row[1] ?? 0)));
      rows.forEach(([lag = 0, value = 0]) => {
        const direct = (b ?? []).reduce((sum, term, n) => sum + (a?.[n + lag] ?? 0) * term, 0);
        assert.ok(Math.abs(value - direct) <= 1e-9 * largest, `lag ${lag}: ${value} vs ${direct}`);
      });
    }));
});
