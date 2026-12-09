// SHIFT and RANKS against pandas, each rule both ways, and properties that hold for any series.
// Rerun a generated case with SERIES_ORDER_SEED=<seed>.
//
// The expected values come from pandas 3.0.5:
//   python3 -c "import pandas as pd, numpy as np; s=pd.Series([3,1,4,1,5]);
//     print(s.shift(1).tolist(), s.shift(-2).tolist(), s.shift(2, fill_value=0).tolist(), s.shift(9).tolist());
//     print(pd.Series(['a','b','c']).shift(1).tolist());
//     r=pd.Series([3,1,4,1,5,9,2,6,5,3]);
//     [print(m, r.rank(method=m).tolist(), r.rank(method=m, ascending=False).tolist())
//      for m in ['average','min','max','first','dense']];
//     g=pd.Series([2.0,np.nan,1.0,2.0]); print(g.rank().tolist(), g.rank(method='first').tolist(), g.rank(method='dense').tolist())"
// NaN is #N/A here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { RANK_METHODS, isRankMethod, ranked, shifted, type RankMethod } from "../../src/engine/functions/series-order-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const N = NA_ERROR;
const column = (values: StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const RANKED = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3];

describe("SHIFT", () => {
  it("answers pandas' shift, forward, backward and with a fill value", () => {
    assert.deepEqual(shifted([3, 1, 4, 1, 5], 1), [N, 3, 1, 4, 1]);
    assert.deepEqual(shifted([3, 1, 4, 1, 5], -2), [4, 1, 5, N, N]);
    assert.deepEqual(shifted([3, 1, 4, 1, 5], 2, 0), [0, 0, 3, 1, 4]);
    assert.deepEqual(shifted([3, 1, 4, 1, 5], 0), [3, 1, 4, 1, 5]);
    assert.deepEqual(shifted([3, 1, 4, 1, 5], 9), [N, N, N, N, N]);
    assert.deepEqual(shifted(["a", "b", "c"], 1), [N, "a", "b"]);
  });

  it("moves every kind of cell as it is, errors and blanks included", () => {
    assert.deepEqual(shifted(["", DIV_ZERO_ERROR, true], 1, "x"), ["x", "", DIV_ZERO_ERROR]);
  });

  it("is #NUM! for a distance that is not whole, and empty for no cells", () => {
    assert.equal(shifted([1, 2], 1.5), NUM_ERROR);
    assert.deepEqual(shifted([], 1), []);
  });

  it("spills along the series in a sheet, with the defaults and with every argument", () => {
    assert.deepEqual(spilledBeside("=SHIFT(A1:A3)", column([1, 2, 3])), column(["#N/A", 1, 2]));
    assert.deepEqual(spilledBeside("=SHIFT({1,2,3},-1,0)", [[""]]), [[2, 3, 0]]);
    assert.deepEqual(
      spilledBeside("=SHIFT(A1:B2)", [
        [1, 2],
        [3, 4],
      ]),
      [["#VALUE!"]],
    );
  });
});

describe("RANKS", () => {
  const PANDAS: Record<RankMethod, [number[], number[]]> = {
    average: [
      [4.5, 1.5, 6, 1.5, 7.5, 10, 3, 9, 7.5, 4.5],
      [6.5, 9.5, 5, 9.5, 3.5, 1, 8, 2, 3.5, 6.5],
    ],
    min: [
      [4, 1, 6, 1, 7, 10, 3, 9, 7, 4],
      [6, 9, 5, 9, 3, 1, 8, 2, 3, 6],
    ],
    max: [
      [5, 2, 6, 2, 8, 10, 3, 9, 8, 5],
      [7, 10, 5, 10, 4, 1, 8, 2, 4, 7],
    ],
    first: [
      [4, 1, 6, 2, 7, 10, 3, 9, 8, 5],
      [6, 9, 5, 10, 3, 1, 8, 2, 4, 7],
    ],
    dense: [
      [3, 1, 4, 1, 5, 7, 2, 6, 5, 3],
      [5, 7, 4, 7, 3, 1, 6, 2, 3, 5],
    ],
  };

  it("answers pandas' rank for every method, ascending and descending", () => {
    RANK_METHODS.forEach((method) => {
      assert.deepEqual(ranked(RANKED, method, true), PANDAS[method][0], method);
      assert.deepEqual(ranked(RANKED, method, false), PANDAS[method][1], method);
    });
  });

  it("ranks a blank or #N/A as #N/A and gives it no position, as pandas' na_option keep", () => {
    assert.deepEqual(ranked([2, "", 1, 2], "average", true), [2.5, N, 1, 2.5]);
    assert.deepEqual(ranked([2, N, 1, 2], "first", true), [2, N, 1, 3]);
    assert.deepEqual(ranked([2, "", 1, 2], "dense", true), [2, N, 1, 2]);
    assert.deepEqual(ranked(["", N], "min", true), [N, N]);
  });

  it("answers another error, and is #VALUE! for text or a logical among the values", () => {
    assert.equal(ranked([1, DIV_ZERO_ERROR, "a"], "min", true), DIV_ZERO_ERROR);
    assert.equal(ranked([1, "a"], "min", true), VALUE_ERROR);
    assert.equal(ranked([1, true], "min", true), VALUE_ERROR);
  });

  it("knows its methods and no others", () => {
    assert.ok(RANK_METHODS.every(isRankMethod));
    ["", "Average", "mean", "ordinal"].forEach((name) => assert.equal(isRankMethod(name), false, name));
  });

  it("spills in a sheet, reading the method in any case and FALSE as descending", () => {
    assert.deepEqual(spilledBeside("=RANKS(A1:A4)", column([2, "", 1, 2])), column([2.5, "#N/A", 1, 2.5]));
    assert.deepEqual(spilledBeside('=RANKS({3,1,3},"DENSE",FALSE)', [[""]]), [[1, 2, 1]]);
    assert.deepEqual(spilledBeside('=RANKS({3,1},"ordinal")', [[""]]), [["#VALUE!"]]);
  });
});

const baseSeed = Number(process.env["SERIES_ORDER_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const LONGEST = 15;
const DISTINCT = 6;

/** A series with ties and gaps. */
function generated(random: () => number): StoredCellValue[] {
  const length = Math.floor(random() * LONGEST);
  return Array.from({ length }, () => (random() < 0.15 ? "" : Math.floor(random() * DISTINCT) - 2));
}

/** The rank by its definition: 1 + how many present values come before, then the run's size and order. */
function rankByDefinition(cells: readonly CellValue[], index: number, method: RankMethod, ascending: boolean): CellValue {
  const value = cells[index];
  if (typeof value !== "number") return N;
  const numbers = cells.filter((cell): cell is number => typeof cell === "number");
  const before = numbers.filter((other) => (ascending ? other < value : other > value)).length;
  const ties = numbers.filter((other) => other === value).length;
  const earlierTies = cells.slice(0, index).filter((cell) => cell === value).length;
  const distinctBefore = new Set(numbers.filter((other) => (ascending ? other < value : other > value))).size;
  const byMethod: Record<RankMethod, number> = {
    min: before + 1,
    max: before + ties,
    average: before + (ties + 1) / 2,
    first: before + earlierTies + 1,
    dense: distinctBefore + 1,
  };
  return byMethod[method];
}

describe(`for generated series (seed ${baseSeed})`, () => {
  it("RANKS agrees with each method's definition, ascending and descending", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const cells = generated(random);
      RANK_METHODS.forEach((method) =>
        [true, false].forEach((ascending) =>
          assert.deepEqual(
            ranked(cells, method, ascending),
            cells.map((_cell, index) => rankByDefinition(cells, index, method, ascending)),
            `seed ${baseSeed}: ${method} ${ascending} ${JSON.stringify(cells)}`,
          ),
        ),
      );
    });
  });

  it("SHIFT by p then by −p gives back every point that stayed in the series", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const cells = generated(random);
      const periods = Math.floor(random() * 7) - 3;
      const forward = shifted(cells, periods);
      assert.ok(Array.isArray(forward));
      const back = shifted(forward, -periods);
      assert.ok(Array.isArray(back));
      back.forEach((cell, index) => {
        const stayed = index + periods >= 0 && index + periods < cells.length;
        assert.deepEqual(cell, stayed ? cells[index] : N, `seed ${baseSeed}: ${periods} ${JSON.stringify(cells)}`);
      });
    });
  });
});
