// SPECTROGRAM, DWT, IDWT, WAVEDEC and WAVEREC: their refusals and bounds, the pure rules behind them, and
// properties over generated series. The properties run on TIME_FREQUENCY_SEED when it is set.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { MAX_TABLE_CELLS, MAX_TABLE_COLUMNS } from "../../src/engine/cellArray.ts";
import { coefficientColumns, coefficientGrid, paddedColumns, seriesSpill } from "../../src/engine/functions/coefficient-columns-math.ts";
import { unroundedFourierTransform } from "../../src/engine/functions/fft-math.ts";
import { unwrapped } from "../../src/engine/functions/phase-unwrap-math.ts";
import { scaledBinAngle } from "../../src/engine/functions/scaled-angle-math.ts";
import { spectrogram } from "../../src/engine/functions/spectrogram-math.ts";
import { WAVELET_NAMES } from "../../src/engine/functions/wavelet-filters.ts";
import { dwt, idwt, maxLevel, wavedec, waveletFilters, waverec } from "../../src/engine/functions/wavelet-math.ts";
import { crossSpectrum, type SegmentPlan } from "../../src/engine/functions/welch-math.ts";
import { windowValues } from "../../src/engine/functions/window-math.ts";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { complexOf } from "./complexAnswer.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const TRIALS = 40;
const CLOSE = 1e-9;
/** scipy 1.18.1: each density-scaled magnitude bin of [MIN_VALUE, 0, 0] at fs 1E-300, MIN_VALUE·√(1/(fs·3)). */
const SCIPY_SUBNORMAL_DENSITY = 2.8524893362379e-174;
/** mpmath at 200 bits: the angle of bin 1 of [-4E306, 1.6E308, 2.2E307], which scipy 1.18.1 answers NaN at fs 0.1, density. */
const MPMATH_OVERFLOW_ANGLE = -2.242421326537513;
/** mpmath: the angle of bin 1 of [2E307, 6E307, -2E307, -4E307]; scipy 1.18.1 at fs 0.0625, density, answers −π/2, the angle of its overflowed scaling. */
const MPMATH_SCALED_OVERFLOW_ANGLE = -1.1902899496825317;
const column = (values: readonly StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const series = (random: Random, length: number): number[] => Array.from({ length }, () => Math.round((random() * 20 - 10) * 1e4) / 1e4);
// 16 columns of 65,536 rows fill the sheet exactly; a 17th column passes the width bound but not the cell bound.
const SHEET_BOUND_COLUMNS = 16;
// 16,128 points in 128-point segments a step apart: 16,001 segments, a grid of 66 by 16,002, too many cells.
const CELL_BOUND_SERIES = 16128;
const CELL_BOUND_SEGMENT = 128;
const plan = (length: number, overlap: number, window: number[]): SegmentPlan => ({ length, overlap, window, detrend: "constant", fs: 1, scaling: "density" });

function assertClose(actual: readonly number[], expected: readonly number[], what: string): void {
  const scale = Math.max(1, ...expected.map(Math.abs));
  assert.equal(actual.length, expected.length, what);
  actual.forEach((value, at) => assert.ok(Math.abs(value - (expected[at] ?? Number.NaN)) <= CLOSE * scale, `${what} at ${at}: ${value} vs ${expected[at]}`));
}

const sineColumn = column(Array.from({ length: 40 }, (_, at) => Math.sin(at)));
const answer = (args: string): CellValue[][] => spilledBeside(`=SPECTROGRAM(A1:A40${args})`, sineColumn);

describe("SPECTROGRAM refusals", () => {
  it("refuses a segment longer than the series, an overlap not below it, and fs not above 0", () => {
    [",,41", ",,8,8", ",,8,9", ",0", ",-2"].forEach((args) => assert.deepEqual(answer(args), [["#NUM!"]], args));
  });
  it("refuses a word it does not know", () => {
    [',,8,,"nosuchwindow"', ',,8,,,"quadratic"', ',,8,,,,"power"', ',,8,,,,,"stft"', ",,8,,,,,1"].forEach((args) =>
      assert.deepEqual(answer(args), [["#VALUE!"]], args),
    );
  });
});

describe("SPECTROGRAM modes", () => {
  it('reads mode in any case, and a left-out mode as "psd"', () => {
    assert.deepEqual(answer(',,8,,,,,"PSD"'), answer(",,8"));
    assert.deepEqual(answer(",,8,,,,,"), answer(",,8"));
    assert.deepEqual(answer(',,8,,,,,"Magnitude"'), answer(',,8,,,,,"magnitude"'));
  });
  it("lays every mode on the same grid: the same times and frequencies, a body cell per bin and segment", () => {
    const psd = answer(",,8");
    ["complex", "magnitude", "angle", "phase"].forEach((mode) => {
      const grid = answer(`,,8,,,,,"${mode}"`);
      assert.deepEqual(grid[0], psd[0], mode);
      assert.deepEqual(
        grid.map((row) => row[0]),
        psd.map((row) => row[0]),
        mode,
      );
      assert.ok(
        grid.every((row) => row.length === psd[0]?.length),
        mode,
      );
    });
  });
  it("writes complex text, and its parts' modulus and angle are the magnitude and angle modes", () => {
    const [complex, magnitude, angle] = ["complex", "magnitude", "angle"].map((mode) => answer(`,,8,,,,"spectrum","${mode}"`).slice(1));
    assert.ok(complex.length > 1 && complex.every((row) => row.length > 1), "a grid of bins");
    complex.forEach((row, r) =>
      row.slice(1).forEach((cell, c) => {
        assert.equal(typeof cell, "string");
        const part = complexOf(cell);
        assertClose(
          [Math.hypot(part.re, part.im), Math.atan2(part.im, part.re)],
          [Number(magnitude[r]?.[c + 1]), Number(angle[r]?.[c + 1])],
          `bin ${r}, segment ${c}`,
        );
      }),
    );
  });
});

describe("SPECTROGRAM segments", () => {
  it("answers an error cell or text in the series as the series functions do", () => {
    assert.deepEqual(spilledBeside("=SPECTROGRAM(A1:A3)", [[1], ["a"], [3]]), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=SPECTROGRAM(A1:A3)", [[1], ["=1/0"], [3]]), [["#DIV/0!"]]);
  });
  it("overlaps nperseg÷8 by default, rounded down, so 0 below 8", () => {
    assert.deepEqual(answer(",1,4")[0], ["", ...Array.from({ length: 10 }, (_, at) => 2 + 4 * at)]);
    assert.deepEqual(answer(",1,16")[0], ["", 8, 22]);
  });
  it("truncates a fractional nperseg and noverlap toward 0, and steps past a negative overlap", () => {
    assert.deepEqual(answer(",1,8.9,-1.9"), answer(",1,8,-1"));
    assert.deepEqual(answer(",1,8,-1")[0], ["", 4, 13, 22, 31]);
  });
  it("spills the corner blank, the times along the top and the frequencies down the side", () => {
    const grid = answer(",4,8,0");
    assert.deepEqual(grid[0]?.slice(0, 3), ["", 1, 3]);
    assert.deepEqual(
      grid.slice(1).map((row) => row[0]),
      [0, 0.5, 1, 1.5, 2],
    );
  });
});

describe("SPECTROGRAM bounds", () => {
  it("refuses a grid wider than the sheet, before any transform", () => {
    const values = Array.from({ length: 2 * MAX_TABLE_COLUMNS }, (_, at) => at % 3);
    assert.equal(spectrogram(values, plan(2, 0, [1, 1])), NUM_ERROR);
    assert.ok(Array.isArray(spectrogram(values.slice(0, 2 * (MAX_TABLE_COLUMNS - 1)), plan(2, 0, [1, 1]))));
  });
  it("refuses a power past the largest number", () => {
    assert.equal(spectrogram([1e300, -1e300, 1e300, -1e300], plan(4, 0, [1, 1, 1, 1])), NUM_ERROR);
  });
});

describe("Tukey's window as scipy builds it", () => {
  it("is all ones for α 0 and hann for α 1", () => {
    assert.deepEqual(windowValues({ tukey: 0 }, 9, true), windowValues("boxcar", 9, true));
    assert.deepEqual(windowValues({ tukey: 1 }, 9, false), windowValues("hann", 9, false));
  });
  it("tapers only its ends at α 0.25, a zero first", () => {
    const values = windowValues({ tukey: 0.25 }, 16, false) ?? [];
    assert.equal(values[0], 0);
    assert.deepEqual(
      values.slice(3, 14),
      Array.from({ length: 11 }, () => 1),
    );
    assert.ok(values.every((value) => value >= 0 && value <= 1));
  });
});

describe("wavelet refusals", () => {
  const x = column([1, 2, 3, 4, 5, 6, 7, 8]);
  it("refuses a wavelet it does not know or an empty one, and reads one in any case", () => {
    ['"db11"', '"bior1.3"', "4", '""', ""].forEach((name) => assert.deepEqual(spilledBeside(`=DWT(A1:A8,${name})`, x), [["#VALUE!"]], name));
    assert.deepEqual(spilledBeside('=DWT(A1:A8,"HAAR")', x), spilledBeside('=DWT(A1:A8,"haar")', x));
  });
  it("answers a left-out wavelet as too few arguments", () => {
    ["=DWT(A1:A8)", "=IDWT(A1:A4,A5:A8)", "=WAVEDEC(A1:A8)", "=WAVEREC(A1:A8)"].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, x), [["#ERROR!"]], formula),
    );
  });
  it("refuses halves of different lengths (#N/A) or too short for the filter (#NUM!)", () => {
    assert.deepEqual(
      spilledBeside('=IDWT(A1:A3,B1:B2,"haar")', [
        [1, 1],
        [2, 2],
        [3, ""],
      ]),
      [["#N/A"]],
    );
    assert.deepEqual(
      spilledBeside('=IDWT(A1:A3,B1:B3,"db4")', [
        [1, 1],
        [2, 2],
        [3, 3],
      ]),
      [["#NUM!"]],
    );
    assert.deepEqual(
      spilledBeside('=IDWT(A1:A4,B1:B4,"db4")', [
        [1, 1],
        [2, 2],
        [3, 3],
        [4, 4],
      ]).length,
      2,
    );
  });
  it("refuses a level below 0, not whole, or past the sheet's columns", () => {
    ["-1", "1.5", String(MAX_TABLE_COLUMNS)].forEach((level) => assert.deepEqual(spilledBeside(`=WAVEDEC(A1:A8,"haar",${level})`, x), [["#NUM!"]], level));
    assert.deepEqual(spilledBeside('=WAVEDEC(A1:A8,"haar",0)', x), x);
    assert.deepEqual(spilledBeside('=WAVEDEC(A1:C1,"haar",0)', [[1, 2, 3]]), [[1], [2], [3]]);
    // From column B a sheet-wide grid cannot spill, so the highest level accepted answers #SPILL!, not #NUM!.
    assert.deepEqual(spilledBeside(`=WAVEDEC(A1:A1,"haar",${MAX_TABLE_COLUMNS - 1})`, [[0]]), [["#SPILL!"]]);
  });
});

describe("a row series", () => {
  const values = [3, 1, 4, 1, 5, 9, 2, 6];
  const asRow = (formula: string): CellValue[][] => spilledBeside(formula.replace("RANGE", "A1:H1"), [values]);
  const asColumn = (formula: string): CellValue[][] => spilledBeside(formula.replace("RANGE", "A1:A8"), column(values));
  it("spills SPECTROGRAM, DWT and WAVEDEC exactly as the same series in a column", () => {
    ["=SPECTROGRAM(RANGE,1,4,2)", '=DWT(RANGE,"haar")', '=WAVEDEC(RANGE,"haar",2)', '=WAVEDEC(RANGE,"db2")'].forEach((formula) => {
      const expected = asColumn(formula);
      assert.ok(expected.length > 1 && (expected[0]?.length ?? 0) > 1, formula);
      assert.deepEqual(asRow(formula), expected, formula);
    });
  });
});

describe("IDWT's sum and layout", () => {
  it("sums the approximation's part and the detail's apart, so large terms that cancel stay finite", () => {
    const values = idwt({ approximation: [1e308, 1.78e308], detail: [0, -1.6e308] }, "db2");
    assert.ok(Array.isArray(values));
    assertClose(values, [1.2908730895213007e308, 1.7182196869692592e308], "db2 near the largest number, as pywt answers");
  });
  it("lays the series out as cA is laid out, whatever cD's shape", () => {
    const asColumn = spilledBeside('=IDWT(A1:A2,B1:B2,"haar")', [
      [1, 3],
      [2, 4],
    ]);
    const asRow = spilledBeside('=IDWT(A1:B1,C1:C2,"haar")', [
      [1, 2, 3],
      ["", "", 4],
    ]);
    assert.deepEqual(asRow, [asColumn.map((row) => row[0] ?? "")]);
  });
});

describe("coefficient column refusals", () => {
  it("refuses coefficient columns it cannot read back, and lengths that do not pair", () => {
    assert.deepEqual(
      spilledBeside('=WAVEREC(A1:B3,"haar")', [
        [1, 1],
        ["", 2],
        [3, 3],
      ]),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilledBeside('=WAVEREC(A1:B3,"haar")', [
        [1, 1],
        [2, 2],
        [3, "x"],
      ]),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilledBeside('=WAVEREC(A1:B3,"haar")', [
        [1, 3],
        [2, 4],
        ["", 5],
      ]),
      [["#N/A"]],
    );
    assert.deepEqual(
      spilledBeside('=WAVEREC(A1:B3,"haar")', [
        [1, 1],
        [2, ""],
        [3, ""],
      ]),
      [["#N/A"]],
    );
    assert.deepEqual(spilledBeside('=WAVEREC(A1:A3,"haar")', [[1], [2], [3]]), [[1], [2], [3]]);
    const firstStepTrimmed = idwt({ approximation: [1], detail: [3] }, "haar");
    assert.ok(Array.isArray(firstStepTrimmed));
    assert.deepEqual(
      spilledBeside('=WAVEREC(A1:B2,"haar")', [
        [1, 3],
        [2, ""],
      ]),
      column(firstStepTrimmed),
    );
  });
});

describe("coefficient columns", () => {
  it("pads shorter arrays with blanks and reads them back", () => {
    const arrays = [[1], [2, 3, 4], [5, 6]];
    const grid = paddedColumns(arrays);
    assert.deepEqual(grid, [
      [1, 2, 5],
      ["", 3, 6],
      ["", 4, ""],
    ]);
    assert.deepEqual(coefficientColumns(grid), arrays);
  });
  it("refuses an empty column, a blank above a number, text, and answers an error cell", () => {
    assert.equal(coefficientColumns([[1, ""]]), VALUE_ERROR);
    assert.equal(coefficientColumns([[""], [1]]), VALUE_ERROR);
    assert.equal(coefficientColumns([["a"]]), VALUE_ERROR);
    assert.equal(coefficientColumns([[NA_ERROR]]), NA_ERROR);
    assert.deepEqual(coefficientColumns([]), []);
    assert.deepEqual(coefficientColumns([["2.5"], [""]]), [[2.5]]);
  });
});

describe("spill bounds", () => {
  const zeros = (length: number): number[] => Array.from({ length }, () => 0);
  it("refuses a coefficient grid with more cells than a sheet, though its columns fit", () => {
    const rows = MAX_TABLE_CELLS / SHEET_BOUND_COLUMNS;
    assert.equal(coefficientGrid([...Array.from({ length: SHEET_BOUND_COLUMNS }, () => [0]), zeros(rows)]), NUM_ERROR);
    assert.ok(Array.isArray(coefficientGrid([...Array.from({ length: SHEET_BOUND_COLUMNS - 1 }, () => [0]), zeros(rows)])));
  });
  it("refuses coefficients past the largest number", () => {
    assert.equal(coefficientGrid([[Infinity], [0]]), NUM_ERROR);
    assert.deepEqual(spilledBeside('=DWT(A1:A2,"haar")', column([1.5e308, 1.5e308])), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=WAVEDEC(A1:A2,"haar",1)', column([1.5e308, 1.5e308])), [["#NUM!"]]);
  });
  it("refuses a DWT pair longer than half the sheet's cells", () => {
    const half = MAX_TABLE_CELLS / 2;
    assert.equal(coefficientGrid([zeros(half + 1), zeros(half + 1)]), NUM_ERROR);
    assert.ok(Array.isArray(coefficientGrid([zeros(half), zeros(half)])));
  });
  it("bounds a row spill by the sheet's columns and a column spill by its cells", () => {
    assert.equal(seriesSpill(zeros(MAX_TABLE_COLUMNS + 1), true), NUM_ERROR);
    assert.deepEqual(seriesSpill(zeros(MAX_TABLE_COLUMNS), true), [zeros(MAX_TABLE_COLUMNS)]);
    assert.deepEqual(seriesSpill(zeros(MAX_TABLE_COLUMNS + 1), false), column(zeros(MAX_TABLE_COLUMNS + 1)));
    assert.equal(seriesSpill(zeros(MAX_TABLE_CELLS + 1), false), NUM_ERROR);
    assert.equal(seriesSpill([1, Infinity], false), NUM_ERROR);
  });
  it("refuses a spectrogram with more cells than a sheet, though its columns fit", () => {
    const values = zeros(CELL_BOUND_SERIES);
    const segment = plan(
      CELL_BOUND_SEGMENT,
      CELL_BOUND_SEGMENT - 1,
      zeros(CELL_BOUND_SEGMENT).map(() => 1),
    );
    assert.equal(spectrogram(values, segment), NUM_ERROR);
  });
});

const ones = (length: number, value: number): SegmentPlan => ({
  ...plan(
    length,
    0,
    Array.from({ length }, () => value),
  ),
});

describe("SPECTROGRAM at the ends of the number line", () => {
  it("refuses a complex or magnitude bin past the largest number, as scipy's inf", () => {
    const huge = Array.from({ length: 8 }, (_, at) => (at % 2 === 0 ? 1e308 : -1e308));
    ["complex", "magnitude"].forEach((mode) =>
      assert.equal(spectrogram(huge, { ...ones(8, 1), detrend: "none", scaling: "spectrum" }, mode === "complex" ? "complex" : "magnitude"), NUM_ERROR, mode),
    );
  });
  it("keeps a frequency whose bin·fs would overflow, as numpy's rfftfreq does", () => {
    const grid = spectrogram([0, 0, 0, 0], { ...ones(4, 1), fs: 1e308, scaling: "spectrum" });
    assert.ok(Array.isArray(grid));
    assertClose(
      grid.slice(1).map((row) => Number(row[0])),
      [0, 2.5e307, 5e307],
      "frequencies",
    );
  });
  it("refuses a centre time past the largest number", () => {
    assert.equal(
      spectrogram(
        Array.from({ length: 512 }, () => 0),
        { ...ones(512, 1), fs: 1e-306 },
      ),
      NUM_ERROR,
    );
  });
  it("scales before doubling, so a scale whose double overflows still answers 0 power", () => {
    const grid = spectrogram([0, 0, 0], { ...ones(3, 0.3), fs: 4e-308 });
    assert.ok(Array.isArray(grid));
    assert.deepEqual(
      grid.slice(1).map((row) => row[1]),
      [0, 0],
    );
  });
});

describe("SPECTROGRAM modes at numpy's edges", () => {
  it("gives the edge bins of a negative series the angle π, as numpy's rfft does", () => {
    const grid = spectrogram([-2, -1, -2, -1], { ...ones(4, 1), detrend: "none" }, "angle");
    assert.ok(Array.isArray(grid));
    assert.deepEqual([grid[1]?.[1], grid[3]?.[1]], [Math.PI, Math.PI]);
  });
  it("gives them π where the transform of a length that is not a power of two leaves a negative rounding there", () => {
    const grid = spectrogram([-4.75, -0.25, -4.25, -3.75, -5.5, -3.5], { ...ones(6, 1), detrend: "none" }, "angle");
    assert.ok(Array.isArray(grid));
    assert.deepEqual([grid[1]?.[1], grid[4]?.[1]], [Math.PI, Math.PI]);
  });
  it("keeps a small part that is exact beside large ones, as scipy does", () => {
    const formula = (mode: string): string => `=SPECTROGRAM(A1:A4,1,4,0,"boxcar","none","spectrum","${mode}")`;
    const column = [[1e15], [1], [1e15], [0]];
    const atBinOne = (mode: string): CellValue | undefined => spilledBeside(formula(mode), column)[2]?.[1];
    assert.deepEqual(["complex", "magnitude", "angle"].map(atBinOne), ["-0.25i", 0.25, -Math.PI / 2]);
    assert.deepEqual(
      spilledBeside(formula("phase"), column)
        .slice(1)
        .map((row) => row[1]),
      [0, -Math.PI / 2, 0],
    );
  });
  it("keeps a tiny exact part beside parts near overflow, as scipy does without scaling", () => {
    [1e100, 1e300].forEach((large) => {
      const column = [[large], [1e-300], [large], [0]];
      const atBinOne = (mode: string): CellValue | undefined => spilledBeside(`=SPECTROGRAM(A1:A4,1,4,0,"boxcar","none","spectrum","${mode}")`, column)[2]?.[1];
      assert.deepEqual(["complex", "magnitude", "angle"].map(atBinOne), ["-2.5E-301i", 2.5e-301, -Math.PI / 2], String(large));
    });
  });
  it("leaves a series near overflow unscaled while numpy's sums stay finite, keeping a subnormal part", () => {
    const column = [[2 ** 1022], [2 ** -1070], [2 ** 1022], [0]];
    const atBinOne = (mode: string): CellValue | undefined => spilledBeside(`=SPECTROGRAM(A1:A4,1,4,0,"boxcar","none","spectrum","${mode}")`, column)[2]?.[1];
    assert.deepEqual(["magnitude", "angle", "phase"].map(atBinOne), [2 ** -1072, -Math.PI / 2, -Math.PI / 2]);
  });
  it("takes an overflowing bin from the series worked divided down, and NaN where it overflows there too", () => {
    const { re } = unroundedFourierTransform({ re: [1e308, -1e308, 1e308, -1e308], im: [0, 0, 0, 0] });
    assert.equal(re[0], 0);
    assert.equal(re[1], 0);
    assert.ok(Number.isNaN(re[2]));
  });
  it("is #NUM! where scipy's own answer overflows, never a finite angle of an overflowed bin", () => {
    [
      [[1e308], [-1e308], [1e308], [-1e308]],
      [[1e308], [1e308], [-1e308], [0]],
      [[1e308], [2 ** -1070], [1e308], [0]],
    ].forEach((column) => assert.deepEqual(spilledBeside('=SPECTROGRAM(A1:A4,1,4,0,"boxcar","none","spectrum","angle")', column), [["#NUM!"]], String(column)));
  });
});

describe("SPECTROGRAM angles where the scaling overflows", () => {
  it("answers the exact angle where only the density scaling overflows a part, where scipy answers NaN", () => {
    const column = [[-4e306], [1.6e308], [2.2e307]];
    ["angle", "phase"].forEach((mode) => {
      const angles = spilledBeside(`=SPECTROGRAM(A1:A3,0.1,3,0,"boxcar","none","density","${mode}")`, column)
        .slice(1)
        .map((row) => row[1]);
      assert.equal(angles.length, 2, mode);
      assert.equal(angles[0], 0, mode);
      assert.ok(typeof angles[1] === "number" && Math.abs(angles[1] - MPMATH_OVERFLOW_ANGLE) < 1e-12, `${mode}: ${String(angles[1])}`);
    });
  });
  it("answers the exact angle, not scipy's angle of an infinity, where numpy's sums stay finite and the scaling overflows", () => {
    const column = [[2e307], [6e307], [-2e307], [-4e307]];
    const atBins = (mode: string): CellValue[] =>
      spilledBeside(`=SPECTROGRAM(A1:A4,0.0625,4,0,"boxcar","none","density","${mode}")`, column)
        .slice(1)
        .map((row) => row[1] ?? "");
    [
      ["angle", Math.PI],
      ["phase", -Math.PI],
    ].forEach(([mode, last]) => {
      const angles = atBins(String(mode));
      assert.equal(angles.length, 3, String(mode));
      assert.equal(angles[0], 0, String(mode));
      assert.ok(typeof angles[1] === "number" && Math.abs(angles[1] - MPMATH_SCALED_OVERFLOW_ANGLE) < 1e-12, `${String(mode)}: ${String(angles[1])}`);
      assert.equal(angles[2], last, String(mode));
    });
  });
  it("takes a scaled bin's angle after scaling, and the unscaled bin's where scaling overflows a part", () => {
    assert.equal(scaledBinAngle({ re: 3, im: -4 }, 2), Math.atan2(-8, 6));
    assert.equal(scaledBinAngle({ re: -1e308, im: -6.9e307 }, 2), Math.atan2(-6.9e307, -1e308));
    assert.equal(scaledBinAngle({ re: 1e308, im: 1e307 }, Number.POSITIVE_INFINITY), Math.atan2(1e307, 1e308));
    assert.ok(Object.is(scaledBinAngle({ re: -1, im: -0 }, 1e-300), -Math.PI));
    assert.equal(scaledBinAngle({ re: Number.MIN_VALUE, im: Number.MIN_VALUE }, 0.5), 0);
    [Number.NaN, Number.POSITIVE_INFINITY].forEach((part) => assert.ok(Number.isNaN(scaledBinAngle({ re: part, im: 1e308 }, 10)), String(part)));
  });
});

describe("SPECTROGRAM modes near the smallest double", () => {
  it("keeps a subnormal series' digits through Bluestein's chirps, as scipy does", () => {
    const magnitudes = spilledBeside('=SPECTROGRAM(A1:A3,1E-300,3,0,"boxcar","none","density","magnitude")', [[Number.MIN_VALUE], [0], [0]])
      .slice(1)
      .map((row) => row[1]);
    assert.equal(magnitudes.length, 2);
    magnitudes.forEach((magnitude) => assert.ok(typeof magnitude === "number" && Math.abs(magnitude / SCIPY_SUBNORMAL_DENSITY - 1) < 1e-12, String(magnitude)));
  });
  it("unwraps keeping the first phase as given, a −0 included, as numpy does", () => {
    assert.ok(Object.is(unwrapped([-0])[0], -0));
    assert.deepEqual(unwrapped([-0, 4]), [-0, 4 - 2 * Math.PI]);
  });
});

describe("pywt's level and lengths", () => {
  it("takes dwt_max_level as ⌊log₂(n/(F − 1))⌋, 0 below F − 1", () => {
    assert.deepEqual([maxLevel(100, 8), maxLevel(7, 8), maxLevel(6, 8), maxLevel(1024, 2), maxLevel(1, 2)], [3, 0, 0, 10, 0]);
  });
  it("answers an empty waverec as pywt refuses it", () => assert.equal(waverec([], "haar"), NA_ERROR));
});

const envSeed = Number(process.env["TIME_FREQUENCY_SEED"]);
const baseSeed = Number.isInteger(envSeed) ? envSeed : 20261214;

describe(`time-frequency properties over generated series (seed ${baseSeed})`, () => {
  it("reconstructs a series from one level of its transform", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const values = series(random, 1 + Math.floor(random() * 80));
      const name = pick(random, WAVELET_NAMES);
      const back = idwt(dwt(values, name), name);
      assert.ok(Array.isArray(back), name);
      assertClose(back.slice(0, values.length), values, `${name} n ${values.length}`);
    });
  });
  it("reconstructs a series from its multilevel decomposition, at any level", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const values = series(random, 1 + Math.floor(random() * 120));
      const name = pick(random, WAVELET_NAMES);
      const level = Math.floor(random() * (maxLevel(values.length, waveletFilters(name).decLow.length) + 3));
      const back = waverec(wavedec(values, name, level), name);
      assert.ok(Array.isArray(back), `${name} level ${level}`);
      assertClose(back.slice(0, values.length), values, `${name} level ${level} n ${values.length}`);
    });
  });
  it("averages its segments' powers to WELCH's over the same plan", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const values = series(random, 8 + Math.floor(random() * 200));
      const length = 1 + Math.floor(random() * values.length);
      const segmentPlan = plan(length, Math.floor(random() * length), windowValues({ tukey: 0.25 }, length, false) ?? []);
      const grid = spectrogram(values, segmentPlan);
      const welch = crossSpectrum(values, values, segmentPlan);
      assert.ok(Array.isArray(grid) && !isSpreadsheetErrorValue(welch), `n ${values.length} nperseg ${length}`);
      const means = grid
        .slice(1)
        .map((row) => row.slice(1).reduce<number>((sum, cell) => sum + (typeof cell === "number" ? cell : Number.NaN), 0) / (row.length - 1));
      assertClose(means, welch.re, `n ${values.length} nperseg ${length}`);
    });
  });
});
