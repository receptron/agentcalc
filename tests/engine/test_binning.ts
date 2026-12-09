// CUT and QCUT against pandas, each rule both ways, and properties that hold for any column. Rerun a
// generated case with BINNING_SEED=<seed>.
//
// The expected values come from pandas 3.0.5 (its interval text rounds edges for display: 3.0 here is 3):
//   python3 -c "import pandas as pd; x=[1,7,5,4,6,3];
//     print(pd.cut(x,3).astype(str).tolist(), pd.cut(x,3,retbins=True)[1].tolist());
//     print(pd.cut(x,[0,3,6,9]).astype(str).tolist(), pd.cut(x,[0,3,6,9],right=False).astype(str).tolist());
//     print(pd.cut(x,[0,3,6,9],labels=['lo','mid','hi']).tolist(), pd.cut([0,10],[0,5,10]).astype(str).tolist());
//     print(pd.qcut(x,2,retbins=True)[1].tolist(), pd.qcut(x,4,labels=False).tolist(), pd.cut(x,3,labels=False).tolist());
//     print(pd.cut([0.1,0.7,0.35],3,retbins=True)[1].tolist(), pd.cut([5,5],2,retbins=True)[1].tolist());
//     print(pd.cut([0,0],2,retbins=True)[1].tolist(), pd.cut([1,7,5],3,right=False,retbins=True)[1].tolist());
//     print(pd.qcut([6],1,labels=False).tolist(), pd.qcut([1,2,3],[0.5,0.5],labels=False).tolist());
//     print(pd.cut([5,6],[5,5],labels=False).tolist(), pd.cut([1,2],[5]).tolist())"
// pandas raises on a repeated edge only among more than two, and keeps one bin whose two edges coincide.
// A single edge bounds no bin: pandas answers NaN for every value, and the engine refuses it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  acceptedEdges,
  binned,
  equalWidthEdges,
  evenFractions,
  intervalText,
  quantileEdges,
  type BinLabels,
  type BinSides,
} from "../../src/engine/functions/binning-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const X = [1, 7, 5, 4, 6, 3];
const RIGHT: BinSides = { right: true, includeLowest: false };
const LEFT: BinSides = { right: false, includeLowest: false };
const QUANTILE: BinSides = { right: true, includeLowest: true };
const INTERVALS: BinLabels = { kind: "intervals" };

describe("CUT's edges", () => {
  it("are pandas' for a number of bins: evenly spaced, the outer edge widened by a thousandth of the range", () => {
    assert.deepEqual(equalWidthEdges(X, 3, true), [0.994, 3, 5, 7]);
    assert.deepEqual(equalWidthEdges([1, 7, 5], 3, false), [1, 3, 5, 7.006]);
    assert.deepEqual(equalWidthEdges([0.1, 0.7, 0.35], 3, true), [0.0994, 0.3, 0.5, 0.7]);
  });

  it("are widened by a thousandth of the value either side when every value is the same, by 0.001 around 0", () => {
    assert.deepEqual(equalWidthEdges([5, 5], 2, true), [4.995, 5, 5.005]);
    assert.deepEqual(equalWidthEdges([0, 0], 2, true), [-0.001, 0, 0.001]);
  });

  it("are #NUM! for a number of bins below 1 or not whole, or no values", () => {
    [0, -1, 2.5].forEach((count) => assert.equal(equalWidthEdges(X, count, true), NUM_ERROR, String(count)));
    assert.equal(equalWidthEdges([], 2, true), NUM_ERROR);
  });
});

describe("binning", () => {
  it("names each value's bin as pandas does, right-closed by default or left-closed", () => {
    const edges = equalWidthEdges(X, 3, true);
    assert.ok(Array.isArray(edges));
    assert.deepEqual(binned(X, edges, RIGHT, INTERVALS), ["(0.994, 3]", "(5, 7]", "(3, 5]", "(3, 5]", "(5, 7]", "(0.994, 3]"]);
    assert.deepEqual(binned(X, [0, 3, 6, 9], RIGHT, INTERVALS), ["(0, 3]", "(6, 9]", "(3, 6]", "(3, 6]", "(3, 6]", "(0, 3]"]);
    assert.deepEqual(binned(X, [0, 3, 6, 9], LEFT, INTERVALS), ["[0, 3)", "[6, 9)", "[3, 6)", "[3, 6)", "[6, 9)", "[3, 6)"]);
  });

  it("answers a given label per bin, or the 0-based code as labels=False", () => {
    assert.deepEqual(binned(X, [0, 3, 6, 9], RIGHT, { kind: "given", labels: ["lo", "mid", "hi"] }), ["lo", "hi", "mid", "mid", "mid", "lo"]);
    const edges = equalWidthEdges(X, 3, true);
    assert.ok(Array.isArray(edges));
    assert.deepEqual(binned(X, edges, RIGHT, { kind: "codes" }), [0, 2, 1, 1, 2, 0]);
  });

  it("is #N/A for a value in no bin and for a blank, as pandas' NaN", () => {
    assert.deepEqual(binned([0, 10, "", 11], [0, 5, 10], RIGHT, INTERVALS), [NA_ERROR, "(5, 10]", NA_ERROR, NA_ERROR]);
  });

  it("is #VALUE! for edges that do not rise, labels not one per bin, or text among the values; the first error is the answer", () => {
    assert.equal(binned(X, [0, 3, 3, 9], RIGHT, INTERVALS), VALUE_ERROR);
    assert.equal(binned(X, [9, 0], RIGHT, INTERVALS), VALUE_ERROR);
    assert.equal(binned(X, [0], RIGHT, INTERVALS), VALUE_ERROR);
    assert.equal(binned(X, [0, 3, 9], RIGHT, { kind: "given", labels: ["one"] }), VALUE_ERROR);
    assert.equal(binned([1, "x"], [0, 3], RIGHT, INTERVALS), VALUE_ERROR);
    assert.equal(binned([1, DIV_ZERO_ERROR, NA_ERROR], [0, 3], RIGHT, INTERVALS), DIV_ZERO_ERROR);
  });

  it("writes an edge in full, as pandas' retbins holds it", () => {
    assert.equal(intervalText([0.1 + 0.2, 1], 0, RIGHT), "(0.30000000000000004, 1]");
    assert.equal(intervalText([0.12335678901234559, 0.2234567890123456], 0, RIGHT), "(0.12335678901234559, 0.2234567890123456]");
  });
});

const COLUMN = X.map((value) => [value]);
const flat = (rows: CellValue[][]): CellValue[] => rows.map((row) => row[0] ?? "");

describe("QCUT's edges", () => {
  it("are pandas' quantiles, the first bin holding its lowest edge", () => {
    const halves = quantileEdges(X, evenFractions(2));
    assert.deepEqual(halves, [1, 4.5, 7]);
    assert.ok(Array.isArray(halves));
    assert.deepEqual(binned(X, halves, QUANTILE, INTERVALS), ["[1, 4.5]", "(4.5, 7]", "(4.5, 7]", "[1, 4.5]", "(4.5, 7]", "[1, 4.5]"]);
    const quarters = quantileEdges(X, evenFractions(4));
    assert.ok(Array.isArray(quarters));
    assert.deepEqual(binned(X, quarters, QUANTILE, { kind: "codes" }), [0, 3, 2, 1, 3, 0]);
  });

  it("are #NUM! when a repeat is among more than two edges (pandas raises), for a fraction outside 0..1, or no values", () => {
    assert.equal(quantileEdges([1, 1, 1, 2], evenFractions(2)), NUM_ERROR);
    assert.equal(quantileEdges([5, 5, 5], evenFractions(2)), NUM_ERROR);
    assert.equal(quantileEdges(X, [0.5, 0.5, 1]), NUM_ERROR);
    assert.equal(quantileEdges(X, [0, 1.5]), NUM_ERROR);
    assert.equal(quantileEdges(X, [-0.5, 1]), NUM_ERROR);
    assert.equal(quantileEdges([], [0, 1]), NUM_ERROR);
  });

  it("keep one bin whose two edges coincide, as pandas does: its lowest edge belongs to it", () => {
    assert.deepEqual(quantileEdges([6], evenFractions(1)), [6, 6]);
    assert.deepEqual(binned([1, 2, 3], [2, 2], QUANTILE, { kind: "codes" }), [NA_ERROR, 0, NA_ERROR]);
    assert.deepEqual(binned([7, 7], [7, 7], QUANTILE, INTERVALS), ["[7, 7]", "[7, 7]"]);
  });
});

describe("Accepted edges", () => {
  it("rise strictly, or are two that do not fall", () => {
    [
      [0, 1],
      [-3, 0, 2.5, 9],
      [5, 5],
      [-1e308, 1e308],
    ].forEach((edges) => assert.equal(acceptedEdges(edges), true, JSON.stringify(edges)));
  });

  it("are refused when they fall, repeat among more than two, or are fewer than two", () => {
    [[1, 0], [0, 1, 1], [5, 5, 5], [0, 2, 1], [3, 3, 4], [], [5]].forEach((edges) => assert.equal(acceptedEdges(edges), false, JSON.stringify(edges)));
  });
});

describe("Coinciding edges in a formula", () => {
  it("are one bin of QCUT holding its edge, and one empty bin of CUT, as pandas", () => {
    assert.deepEqual(flat(spilledBeside("=QCUT(A1, 1, FALSE)", [[6]])), [0]);
    assert.deepEqual(flat(spilledBeside("=QCUT(A1:A3, {0.5,0.5}, FALSE)", [[1], [2], [3]])), ["#N/A", 0, "#N/A"]);
    assert.deepEqual(flat(spilledBeside("=CUT(A1:A2, {5,5}, FALSE)", [[5], [6]])), ["#N/A", "#N/A"]);
    assert.deepEqual(flat(spilledBeside("=CUT(A1:A2, {5,5}, FALSE, FALSE)", [[5], [6]])), ["#N/A", "#N/A"]);
  });

  it("are still refused among more edges, falling, or alone", () => {
    assert.equal(valueBelow(COLUMN, "=CUT(A1:A6, {0,5,5,9})"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=CUT(A1:A6, {9,0})"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=CUT(A1:A6, {5})"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=QCUT(A1:A6, {0.5})"), "#NUM!");
    assert.equal(valueBelow([[5], [5], [5]], "=QCUT(A1:A3, 2)"), "#NUM!");
  });
});

describe("CUT and QCUT as formulas", () => {
  it("answer pandas' bins along the column, with every labels form", () => {
    assert.deepEqual(flat(spilledBeside("=CUT(A1:A6, 3)", COLUMN)), ["(0.994, 3]", "(5, 7]", "(3, 5]", "(3, 5]", "(5, 7]", "(0.994, 3]"]);
    assert.deepEqual(flat(spilledBeside("=CUT(A1:A6, {0,3,6,9}, , FALSE)", COLUMN)), ["[0, 3)", "[6, 9)", "[3, 6)", "[3, 6)", "[6, 9)", "[3, 6)"]);
    assert.deepEqual(flat(spilledBeside('=CUT(A1:A6, {0,3,6,9}, {"lo","mid","hi"})', COLUMN)), ["lo", "hi", "mid", "mid", "mid", "lo"]);
    assert.deepEqual(flat(spilledBeside("=CUT(A1:A6, 3, FALSE)", COLUMN)), [0, 2, 1, 1, 2, 0]);
    assert.deepEqual(flat(spilledBeside("=QCUT(A1:A6, 4, FALSE)", COLUMN)), [0, 3, 2, 1, 3, 0]);
    assert.deepEqual(spilledBeside("=QCUT(A1:A6, {0,0.5,1})", COLUMN), spilledBeside("=QCUT(A1:A6, 2)", COLUMN));
    const close = [[0.1234567890123456], [0.2234567890123456]];
    assert.deepEqual(flat(spilledBeside("=CUT(A1:A2, 1)", close)), Array(2).fill("(0.12335678901234559, 0.2234567890123456]"));
  });

  it("are #NUM! for q below 1, #VALUE! for labels TRUE, a fraction list holding text, or edges, labels or values in a table of more than one row and column", () => {
    assert.equal(valueBelow(COLUMN, "=QCUT(A1:A6, 0)"), "#NUM!");
    assert.equal(valueBelow(COLUMN, "=QCUT(A1:A6, 2.5)"), "#NUM!");
    assert.equal(valueBelow(COLUMN, "=CUT(A1:A6, 2, TRUE)"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, '=CUT(A1:A6, {0,"x",9})'), "#VALUE!");
    assert.equal(
      valueBelow(
        [
          [1, 2],
          [3, 4],
        ],
        "=CUT(A1:B2, 2)",
      ),
      "#VALUE!",
    );
    assert.equal(valueBelow(COLUMN, "=CUT(A1:A6, NA())"), "#N/A");
    assert.equal(valueBelow(COLUMN, "=CUT(A1:A6, {1,3;5,7})"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, '=CUT(A1:A6, 1, "x")'), "#VALUE!");
    assert.equal(valueBelow(COLUMN, '=CUT("x", 2)'), "#VALUE!");
    assert.equal(valueBelow(COLUMN, '=QCUT("x", 2)'), "#VALUE!");
    assert.equal(valueBelow(COLUMN, '=CUT("", 2)'), "#N/A");
    assert.equal(valueBelow(COLUMN, "=QCUT(B1:B2, 2)"), "#N/A");
    assert.equal(valueBelow(COLUMN, "=QCUT(A1:A6, 1, 5)"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, '=CUT(A1:A6, {0,5,9}, {"a","b";"c","d"})'), "#VALUE!");
  });
});

const baseSeed = Number(process.env["BINNING_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const LONGEST = 20;
const MOST_BINS = 6;

describe(`for generated columns (seed ${baseSeed})`, () => {
  it("equal-width bins put every value in a bin, the code rising with the value", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const values = Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => Math.round(random() * 1000) / 10 - 50);
      const right = random() < 0.5;
      const edges = equalWidthEdges(values, 1 + Math.floor(random() * MOST_BINS), right);
      assert.ok(Array.isArray(edges));
      const codes = binned(values, edges, { right, includeLowest: false }, { kind: "codes" });
      assert.ok(Array.isArray(codes));
      const order = values.map((value, index) => ({ value, code: Number(codes[index]) })).toSorted((a, b) => a.value - b.value);
      order.forEach((point, index) => assert.ok(index === 0 || point.code >= (order[index - 1]?.code ?? 0), `seed ${baseSeed}: ${JSON.stringify(values)}`));
      assert.ok(
        codes.every((code: CellValue) => typeof code === "number"),
        `seed ${baseSeed}`,
      );
    });
  });

  it("quantile bins put every value in a bin, and q bins of distinct values hold nearly equal counts", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const values = Array.from({ length: 4 + Math.floor(random() * LONGEST) }, (_, index) => index * 3 + random());
      const count = 1 + Math.floor(random() * 3);
      const edges = quantileEdges(values, evenFractions(count));
      assert.ok(Array.isArray(edges));
      const codes = binned(values, edges, QUANTILE, { kind: "codes" });
      assert.ok(Array.isArray(codes));
      const sizes = Array.from({ length: count }, (_, bin) => codes.filter((code) => code === bin).length);
      assert.equal(
        sizes.reduce((sum, size) => sum + size, 0),
        values.length,
        `seed ${baseSeed}`,
      );
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 2, `seed ${baseSeed}: ${JSON.stringify(sizes)}`);
    });
  });
});
