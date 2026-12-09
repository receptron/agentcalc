// Regression edges (#861): COVARIANCE.P/COVAR read a value written as an argument as that one value,
// FREQUENCY leaves an error out of its bins, and MODE leaves out written text that reads as no number.
// The exact-fit statistics of LINEST and STEYX are pinned as the exact answers, not Excel's rounding.
// The generated check: over sheets of exact, near-exact, constant and single-point data with text,
// logicals and errors mixed in, each of the three rules holds. Rerun with REGRESSION_EDGES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { frequencyOverBins } from "../../src/engine/functions/matrix-math.ts";
import { modeWrittenNumbers, writtenValueNumber } from "../../src/engine/functions/statistical-math.ts";
import { DIV_ZERO_ERROR, errorCodeOf, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Written = string | number | boolean;
const FORMULA_COL = 6;
const SPILL_ROOM = 8;

/** The cells a formula at row 1 of column G answers, down `height` rows, with `columns` from column A. */
function spilled(columns: Written[][], formula: string, height = 1): (CellValue | string)[] {
  const data = Array.from({ length: SPILL_ROOM }, (_, row) =>
    Array.from({ length: FORMULA_COL + 1 }, (_cell, col): { v: Written } => ({
      v: col === FORMULA_COL ? (row === 0 ? formula : "") : (columns[col]?.[row] ?? ""),
    })),
  );
  const grid = new SpreadsheetEngine().calculate({ name: "S", data }).data;
  return Array.from({ length: height }, (_, row) => {
    const value = grid[row]?.[FORMULA_COL] ?? "";
    return errorCodeOf(value) ?? value;
  });
}

const one = (formula: string, columns: Written[][] = []): CellValue | string => spilled(columns, formula)[0] ?? "";

describe("frequencyOverBins", () => {
  it("counts by the number bins, an error bin left out as text is", () => {
    assert.deepEqual(frequencyOverBins([1, 2, 3], [2, NA_ERROR]), [2, 1]);
    assert.deepEqual(frequencyOverBins([1, 2, 4], [VALUE_ERROR, 2, 5]), [2, 1, 0]);
    assert.deepEqual(frequencyOverBins([1, 2, 3], ["a", 2, true]), [2, 1]);
  });
  it("answers {0; count} for bins that are all errors", () => {
    assert.deepEqual(frequencyOverBins([1, 2, 3], [DIV_ZERO_ERROR]), [0, 3]);
    assert.deepEqual(frequencyOverBins([], [NA_ERROR, DIV_ZERO_ERROR]), [0, 0]);
  });
  it("keeps the single count for bins with no number and no error, and for no bins", () => {
    assert.deepEqual(frequencyOverBins([1, 2, 3], ["a", ""]), [3]);
    assert.deepEqual(frequencyOverBins([1, 2, 3], []), [3]);
  });
});

describe("modeWrittenNumbers", () => {
  it("leaves out written text that reads as no number", () => {
    ["x", "", "1/2/x"].forEach((text) => assert.deepEqual(modeWrittenNumbers(text, false), [], text));
  });
  it("reads every other written value as the other aggregates do", () => {
    const values: CellValue[] = [3, -1.5, true, false, "10", " 2 ", VALUE_ERROR, NA_ERROR];
    values.forEach((value) => assert.deepEqual(modeWrittenNumbers(value, false), writtenValueNumber(value, false), String(value)));
  });
  it("is the aggregates' reading, #VALUE! for text, where MODE's rule does not apply", () => {
    assert.deepEqual(writtenValueNumber("x", false), [VALUE_ERROR]);
    assert.deepEqual(writtenValueNumber(true, false), [1]);
  });
});

describe("covariance of values written as arguments", () => {
  it("pairs two written numbers: COVARIANCE.P 0, COVARIANCE.S #DIV/0! (n − 1 is 0)", () => {
    assert.equal(one("=COVARIANCE.P(1,2)"), 0);
    assert.equal(one("=COVAR(3,3)"), 0);
    assert.equal(one("=COVARIANCE.S(1,2)"), "#DIV/0!");
  });
  it("drops the pair when one side is text or a logical, written or in a cell", () => {
    assert.equal(one("=COVAR(A1,2)", [["a"]]), "#DIV/0!");
    assert.equal(one("=COVARIANCE.P(TRUE,2)"), "#DIV/0!");
    assert.equal(one('=COVARIANCE.P("3",2)'), "#DIV/0!");
  });
  it("answers a written error, and #N/A beside a range of another size", () => {
    assert.equal(one("=COVARIANCE.P(1/0,2)"), "#DIV/0!");
    assert.equal(one("=COVARIANCE.P(5,A1:A3)", [[1, 2, 3]]), "#N/A");
  });
  it("leaves the other paired functions as they were: one written point has no spread", () => {
    assert.equal(one("=CORREL(1,2)"), "#DIV/0!");
    assert.equal(one("=STEYX(7,A1:A3)", [[1, 2, 3]]), "#N/A");
  });
});

describe("FREQUENCY and MODE in the engine", () => {
  it("FREQUENCY leaves an error bin out, and errors in the data still answer first", () => {
    assert.deepEqual(spilled([], "=FREQUENCY({1;2;3},{2;#N/A})", 3), [2, 1, ""]);
    assert.deepEqual(spilled([], "=FREQUENCY({1,2,3},1/0)", 3), [0, 3, ""]);
    assert.deepEqual(spilled([], "=FREQUENCY({1;#N/A;3},{#DIV/0!})", 1), ["#N/A"]);
  });
  it('MODE leaves written text out: MODE(1,2,"x") is #N/A, MODE(1,1,"x") is 1', () => {
    assert.equal(one('=MODE(1,2,"x")'), "#N/A");
    assert.equal(one('=MODE.SNGL(1,1,"x")'), 1);
    assert.deepEqual(spilled([], '=MODE.MULT(1,1,2,2,"")', 2), [1, 2]);
    assert.equal(one('=AVERAGE(1,2,"x")'), "#VALUE!");
  });
});

describe("exact fits: the exact statistics, not Excel's rounding", () => {
  it("LINEST of an exact fit with a constant: ss_resid 0, se 0, r² 1, F #NUM!", () => {
    const rows = spilled([], "=LINEST({1;2;3;4;5},{1;2;3;4;5},TRUE,TRUE)", 5);
    assert.deepEqual(rows, [1, 0, 1, "#NUM!", 10]);
  });
  it("LINEST through the origin, as Excel records it: se 0, r² 1, sey 0, F #NUM!, ss_resid 0", () => {
    const data = Array.from({ length: SPILL_ROOM }, (_, row) =>
      Array.from({ length: 2 }, (_cell, col): { v: Written } => ({ v: row === 0 && col === 0 ? "=LINEST({1;2;3;4;5},{1;2;3;4;5},FALSE,TRUE)" : "" })),
    );
    const grid = new SpreadsheetEngine().calculate({ name: "S", data }).data;
    const table = grid.slice(0, 5).map((row) => row.slice(0, 2).map((value) => errorCodeOf(value) ?? value));
    assert.deepEqual(table, [
      [1, 0],
      [0, "#N/A"],
      [1, 0],
      ["#NUM!", 4],
      [55, 0],
    ]);
  });
  it("STEYX of a near-exact fit is close to the exact residual's root, not #NUM!", () => {
    const steyx = one(
      "=STEYX({-0.0000173197305596877;-0.00000214182844105983;0.0000125663272194983},{-0.00000865986527984385;-0.00000107091422052992;0.00000628316360974913})",
    );
    const EXACT = 7.857292558761247e-21;
    const RELATIVE_SLACK = 0.1;
    assert.ok(typeof steyx === "number" && Math.abs(steyx - EXACT) <= RELATIVE_SLACK * EXACT, String(steyx));
  });
});

describe("regression edges, against Excel's recorded answers", () => {
  recordedCases("regression-edges-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

// ---- generated: mixed data, each rule checked against an independent reading of the cells ----

const INTRUDERS: Written[] = ["a", true, false, "=1/0", "=NA()", "", '=""', 0, -2.5];
const DATA_KINDS = ["exact", "near", "constant", "noise"] as const;
const WRITTEN_VALUES = ["1", "2", "0", "-1.5", '"x"', '""', "TRUE", "1/0"];
const MAX_POINTS = 6;
const INTRUDE_SHARE = 0.15;
const NEAR_OFFSET = 1e-15;
const CASES = 300;
const baseSeed = Number(process.env["REGRESSION_EDGES_SEED"] ?? Date.now() % 1_000_000);

function dataColumn(random: Random, xs: number[]): Written[] {
  const kind = pick(random, DATA_KINDS);
  const values = xs.map((x, index): number => {
    if (kind === "exact") return 2 * x + 1;
    if (kind === "near") return 2 * x + 1 + (index % 2 === 0 ? NEAR_OFFSET : -NEAR_OFFSET) * x;
    return kind === "constant" ? 5 : Math.floor(random() * 15) - 5;
  });
  return values.map((value) => (random() < INTRUDE_SHARE ? pick(random, INTRUDERS) : value));
}

function generatedSheet(random: Random): { columns: Written[][]; points: number } {
  const points = 1 + Math.floor(random() * MAX_POINTS);
  const xs = Array.from({ length: points }, (_, index) => (random() < INTRUDE_SHARE ? 3 : index));
  return { columns: [dataColumn(random, xs), dataColumn(random, xs), dataColumn(random, xs)], points };
}

/** What a generated cell holds, read without the engine: an error formula as its code. */
const cellReading = (cell: Written | undefined): Written | null => {
  if (cell === "=1/0") return "#DIV/0!";
  if (cell === "=NA()") return "#N/A";
  if (cell === '=""') return "";
  return cell === "" || cell === undefined ? null : cell;
};
const isErrorCode = (value: unknown): value is string => typeof value === "string" && errorCodeOf(value) !== null;

/** FREQUENCY counted directly: the first data error, else each number at its smallest bin ≥ it. */
function expectedFrequency(data: (Written | null)[], bins: (Written | null)[]): (number | string)[] {
  const dataError = data.find(isErrorCode);
  if (dataError !== undefined) return [dataError];
  const numbers = data.filter((value): value is number => typeof value === "number");
  if (bins.length > 0 && bins.every(isErrorCode)) return [0, numbers.length];
  const numberBins = bins.filter((value): value is number => typeof value === "number");
  const order = numberBins.map((bin, index) => ({ bin, index })).toSorted((left, right) => left.bin - right.bin || left.index - right.index);
  const counts = Array.from({ length: numberBins.length + 1 }, () => 0);
  numbers.forEach((value) => {
    const place = order.find(({ bin }) => value <= bin)?.index ?? numberBins.length;
    counts[place] = (counts[place] ?? 0) + 1;
  });
  return counts;
}

const trimmed = (values: (CellValue | string)[]): (CellValue | string)[] => {
  const last = values.findLastIndex((value) => value !== "" && value !== null);
  return values.slice(0, last + 1);
};

function checkFrequency(random: Random, { columns, points }: { columns: Written[][]; points: number }): void {
  const [dataColumnCells = [], binColumnCells = []] = columns;
  const binLength = 1 + Math.floor(random() * points);
  const formula = `=FREQUENCY(A1:A${points},B1:B${binLength})`;
  const expected = expectedFrequency(dataColumnCells.map(cellReading), binColumnCells.slice(0, binLength).map(cellReading));
  assert.deepEqual(trimmed(spilled(columns, formula, SPILL_ROOM)), expected, `${formula} ${JSON.stringify(columns)}`);
}

/** A written value gives a covariance what the same value in a cell of its own gives. */
function checkCovariance(random: Random, { columns, points }: { columns: Written[][]; points: number }): void {
  const name = pick(random, ["COVARIANCE.P", "COVARIANCE.S", "COVAR"]);
  const written = pick(random, WRITTEN_VALUES);
  const other = random() < 0.5 ? "B1" : `B1:B${points}`;
  const inCell = one(`=${name}(D1,${other})`, [...columns, [`=${written}`]]);
  assert.deepEqual(one(`=${name}(${written},${other})`, columns), inCell, `${name}(${written},${other}) ${JSON.stringify(columns)}`);
}

/** Written text that reads as no number is as if it were not written. */
function checkMode(random: Random, { columns, points }: { columns: Written[][]; points: number }): void {
  const name = pick(random, ["MODE", "MODE.SNGL"]);
  const kept = [`A1:A${points}`, pick(random, ["1", "2", "TRUE", "C1"])];
  const at = Math.floor(random() * (kept.length + 1));
  const withText = [...kept.slice(0, at), pick(random, ['"x"', '""']), ...kept.slice(at)];
  const label = `${name}(${withText.join(",")}) ${JSON.stringify(columns)}`;
  assert.deepEqual(one(`=${name}(${withText.join(",")})`, columns), one(`=${name}(${kept.join(",")})`, columns), label);
}

describe("generated sheets of exact, near-exact, constant and single-point data with text and errors", () => {
  it(`FREQUENCY, the covariances and MODE follow their rules (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    const checks = [checkFrequency, checkCovariance, checkMode];
    Array.from({ length: CASES }).forEach(() => pick(random, checks)(random, generatedSheet(random)));
  });
});
