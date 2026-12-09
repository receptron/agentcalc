// CUMSUM, CUMPROD, FILLNA and INTERPOLATE against pandas, each rule both ways, and properties that
// hold for any series. Rerun a generated case with SERIES_FILL_SEED=<seed>.
//
// The expected values come from pandas 3.0.5:
//   python3 -c "import pandas as pd, numpy as np; s=pd.Series([np.nan,np.nan,2,np.nan,8,np.nan,np.nan]);
//     print(s.interpolate().tolist(), s.ffill().tolist(), s.bfill().tolist(), s.fillna(0).tolist());
//     print(pd.Series([1,np.nan,np.nan,4]).interpolate().tolist());
//     print(pd.Series([1,2,3,4]).cumsum().tolist(), pd.Series([2,-3,0.5]).cumprod().tolist())"
// NaN is #N/A here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cumulativeProduct, cumulativeSum, filledFrom, filledWith, interpolated, isMissing } from "../../src/engine/functions/series-fill-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const column = (values: StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const GAPPY = column(["", "", 2, "", 8, "", ""]);
const flat = (rows: CellValue[][]): CellValue[] => rows.map((row) => row[0] ?? "");

describe("CUMSUM and CUMPROD", () => {
  it("answer pandas' running sum and product, laid out as the series", () => {
    assert.deepEqual(spilledBeside("=CUMSUM({1,2,3,4})", [[""]]), [[1, 3, 6, 10]]);
    assert.deepEqual(spilledBeside("=CUMPROD({2,-3,0.5})", [[""]]), [[2, -6, -3]]);
    assert.deepEqual(spilledBeside("=CUMSUM(A1:A3)", column([1, 2, 3])), column([1, 3, 6]));
  });

  it("are #NUM! from the point where the total passes the largest number, where pandas writes inf", () => {
    assert.deepEqual(cumulativeSum([1e308, 1e308, -1e308]), [1e308, NUM_ERROR, NUM_ERROR]);
    assert.deepEqual(cumulativeProduct([]), []);
  });

  it("read a series as DIFF does: a blank or text is #VALUE!, an error is the answer", () => {
    assert.deepEqual(spilledBeside("=CUMSUM(A1:A3)", column([1, "", 3])), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=CUMSUM(A1:A3)", column([1, "x", 3])), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=CUMPROD({1,#DIV/0!})", [[""]]), [["#DIV/0!"]]);
    assert.deepEqual(
      spilledBeside("=CUMSUM(A1:B2)", [
        [1, 2],
        [3, 4],
      ]),
      [["#VALUE!"]],
    );
  });
});

describe("FILLNA", () => {
  it("answers pandas' ffill, bfill and fillna(value), the method in any case", () => {
    assert.deepEqual(flat(spilledBeside('=FILLNA(A1:A7,"ffill")', GAPPY)), [NA_ERROR.code, NA_ERROR.code, 2, 2, 8, 8, 8]);
    assert.deepEqual(flat(spilledBeside('=FILLNA(A1:A7,"BFill")', GAPPY)), [2, 2, 2, 8, 8, NA_ERROR.code, NA_ERROR.code]);
    assert.deepEqual(flat(spilledBeside("=FILLNA(A1:A7,0)", GAPPY)), [0, 0, 2, 0, 8, 0, 0]);
  });

  it("fills #N/A as a blank, keeps other errors and text, and fills with text or a logical value", () => {
    assert.deepEqual(filledFrom(["a", NA_ERROR, "", "b"], "ffill"), ["a", "a", "a", "b"]);
    assert.deepEqual(filledWith([1, DIV_ZERO_ERROR, NA_ERROR, "x"], "-"), [1, DIV_ZERO_ERROR, "-", "x"]);
    assert.deepEqual(spilledBeside('=FILLNA({1,#N/A,3},"none")', [[""]]), [[1, "none", 3]]);
    assert.deepEqual(spilledBeside("=FILLNA({1,#N/A},TRUE)", [[""]]), [[1, true]]);
  });

  it('fills nothing with a missing value, a blank cell or #N/A (not an error to answer), as pandas\' fillna(NaN); a typed "" fills empty text', () => {
    assert.deepEqual(spilledBeside("=FILLNA({1,#N/A,3},A1:A1)", [[""]]), [[1, "#N/A", 3]]);
    assert.deepEqual(spilledBeside("=FILLNA({1,#N/A,3},A1)", [[""]]), [[1, "#N/A", 3]]);
    assert.deepEqual(filledWith([1, "", NA_ERROR], NA_ERROR), [1, "", NA_ERROR]);
    assert.deepEqual(spilledBeside("=FILLNA({1,#N/A,3},NA())", [[""]]), [[1, "#N/A", 3]]);
    assert.deepEqual(spilledBeside('=FILLNA({1,#N/A,3},"")', [[""]]), [[1, "", 3]]);
    assert.deepEqual(spilledBeside("=FILLNA({1,#N/A,3},A1:B1)", [[5, 6]]), [["#VALUE!"]]);
  });

  it("is the fill argument's error, and #VALUE! for a table of more than one row and column", () => {
    assert.deepEqual(spilledBeside("=FILLNA({1,#N/A},1/0)", [[""]]), [["#DIV/0!"]]);
    assert.deepEqual(
      spilledBeside("=FILLNA(A1:B2,0)", [
        [1, ""],
        ["", 4],
      ]),
      [["#VALUE!"]],
    );
  });
});

describe("INTERPOLATE", () => {
  it("answers pandas' interpolate: linear inside, #N/A before the first known point, the last value after the last", () => {
    assert.deepEqual(flat(spilledBeside("=INTERPOLATE(A1:A7)", GAPPY)), [NA_ERROR.code, NA_ERROR.code, 2, 5, 8, 8, 8]);
    assert.deepEqual(spilledBeside("=INTERPOLATE({1,#N/A,#N/A,4})", [[""]]), [[1, 2, 3, 4]]);
  });

  it("is #VALUE! for text among the known points, and the first error other than #N/A", () => {
    assert.equal(interpolated([1, "x", 3]), VALUE_ERROR);
    assert.equal(interpolated([1, DIV_ZERO_ERROR, "", 3]), DIV_ZERO_ERROR);
    assert.deepEqual(interpolated(["", ""]), [NA_ERROR, NA_ERROR]);
    assert.deepEqual(interpolated([]), []);
  });

  it("takes a blank cell and #N/A as missing, nothing else", () => {
    assert.equal(isMissing(""), true);
    assert.equal(isMissing(NA_ERROR), true);
    [0, " ", false, DIV_ZERO_ERROR, "N/A"].forEach((cell) => assert.equal(isMissing(cell), false, String(cell)));
  });
});

const baseSeed = Number(process.env["SERIES_FILL_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const TOLERANCE = 1e-9;
const LONGEST = 12;

describe(`for generated series (seed ${baseSeed})`, () => {
  it("INTERPOLATE gives back a straight line with points removed, between its first and last known points", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const [start, step] = [random() * 100 - 50, random() * 10 - 5];
      const line = Array.from({ length: 2 + Math.floor(random() * LONGEST) }, (_, index) => start + step * index);
      const holed: StoredCellValue[] = line.map((value, index) => (index > 0 && index < line.length - 1 && random() < 0.5 ? "" : value));
      const filled = interpolated(holed);
      assert.ok(Array.isArray(filled));
      filled.forEach((value, index) =>
        assert.ok(typeof value === "number" && Math.abs(value - (line[index] ?? 0)) < TOLERANCE, `seed ${baseSeed}: ${JSON.stringify(holed)}`),
      );
    });
  });

  it("ffill leaves no point missing after the first known one, and keeps every known point", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const cells: StoredCellValue[] = Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => (random() < 0.4 ? "" : Math.floor(random() * 9)));
      const filled = filledFrom(cells, "ffill");
      const firstKnown = cells.findIndex((cell) => !isMissing(cell));
      filled.forEach((value, index) => {
        if (!isMissing(cells[index] ?? "")) assert.equal(value, cells[index], `seed ${baseSeed}`);
        assert.equal(isMissing(value), firstKnown < 0 || index < firstKnown, `seed ${baseSeed}: ${JSON.stringify(cells)}`);
      });
    });
  });

  it("each running total less the one before it is the value at that point", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach(() => {
      const values = Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => Math.floor(random() * 200) - 100);
      const totals = cumulativeSum(values);
      values.forEach((value, index) => assert.equal(Number(totals[index]) - (index === 0 ? 0 : Number(totals[index - 1])), value, `seed ${baseSeed}`));
    });
  });
});
