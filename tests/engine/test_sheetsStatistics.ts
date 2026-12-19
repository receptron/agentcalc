// ISBETWEEN, AVERAGE.WEIGHTED and MARGINOFERROR, against the examples on Google's pages:
// ISBETWEEN https://support.google.com/docs/answer/10538337
// AVERAGE.WEIGHTED https://support.google.com/docs/answer/9084098
// MARGINOFERROR https://support.google.com/docs/answer/12487850
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isBetween, weightedAverage, weightedPairs } from "../../src/engine/functions/sheets-statistics-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const closed = { lowerInclusive: true, upperInclusive: true };

describe("isBetween", () => {
  it("counts each end only when it is inclusive", () => {
    assert.equal(isBetween(1, { lower: 1, upper: 2, ...closed }), true);
    assert.equal(isBetween(2, { lower: 1, upper: 2, ...closed }), true);
    assert.equal(isBetween(1, { lower: 1, upper: 2, lowerInclusive: false, upperInclusive: true }), false);
    assert.equal(isBetween(2, { lower: 1, upper: 2, lowerInclusive: true, upperInclusive: false }), false);
    assert.equal(isBetween(1.5, { lower: 1, upper: 2, lowerInclusive: false, upperInclusive: false }), true);
  });

  it("holds nothing outside, or between bounds the wrong way round", () => {
    assert.equal(isBetween(0.5, { lower: 1, upper: 2, ...closed }), false);
    assert.equal(isBetween(3, { lower: 1, upper: 2, ...closed }), false);
    assert.equal(isBetween(5, { lower: 10, upper: 1, ...closed }), false);
    assert.equal(isBetween(1, { lower: 1, upper: 1, lowerInclusive: true, upperInclusive: false }), false);
    assert.equal(isBetween(Number.NaN, { lower: 1, upper: 2, ...closed }), false);
  });
});

describe("weightedPairs", () => {
  it("pairs two tables of one shape cell by cell", () => {
    assert.deepEqual(weightedPairs([[2], [4]], [[1], [3]]), [
      { value: 2, weight: 1 },
      { value: 4, weight: 3 },
    ]);
  });

  it("leaves out a pair with a cell that is not a number", () => {
    assert.deepEqual(weightedPairs([[2, "x", null, true]], [[1, 5, 5, 5]]), [{ value: 2, weight: 1 }]);
    assert.deepEqual(weightedPairs([[2, 3]], [["", 4]]), [{ value: 3, weight: 4 }]);
    assert.deepEqual(weightedPairs([], []), []);
  });

  it("is #VALUE! for another shape, and an error cell's error", () => {
    assert.equal(weightedPairs([[1], [2]], [[1, 2]]), VALUE_ERROR);
    assert.equal(weightedPairs([[1]], [[1], [2]]), VALUE_ERROR);
    assert.equal(weightedPairs([[1, NA_ERROR]], [[1, 1]]), NA_ERROR);
    assert.equal(weightedPairs([[1, 2]], [[1, DIV_ZERO_ERROR]]), DIV_ZERO_ERROR);
  });

  it("leaves out text that spells an error code, as other text", () => {
    assert.deepEqual(weightedPairs([[1, 2]], [[1, "#DIV/0!"]]), [{ value: 1, weight: 1 }]);
  });
});

describe("weightedAverage", () => {
  it("weights each value", () => {
    assert.equal(
      weightedAverage([
        { value: 10, weight: 1 },
        { value: 20, weight: 3 },
      ]),
      17.5,
    );
    assert.equal(
      weightedAverage([
        { value: 4, weight: 0 },
        { value: 2, weight: 1 },
      ]),
      2,
    );
  });

  it("is #NUM! for a negative weight and #DIV/0! for no weight at all", () => {
    assert.equal(
      weightedAverage([
        { value: 1, weight: -1 },
        { value: 2, weight: 5 },
      ]),
      NUM_ERROR,
    );
    assert.equal(weightedAverage([{ value: 1, weight: 0 }]), DIV_ZERO_ERROR);
    assert.equal(weightedAverage([]), DIV_ZERO_ERROR);
  });
});

describe("ISBETWEEN", () => {
  it("answers Google's sample usages", () => {
    assert.equal(formulaValue("=ISBETWEEN(7.9, 1.2, 12.45)"), true);
    assert.equal(formulaValue("=ISBETWEEN(1.2, 1.2, 12.45, TRUE)"), true);
    assert.equal(formulaValue("=ISBETWEEN(1.2, 1.2, 12.45, FALSE)"), false);
    assert.equal(formulaValue("=ISBETWEEN(12.45, 1.2, 12.45, TRUE, TRUE)"), true);
    assert.equal(formulaValue("=ISBETWEEN(12.45, 1.2, 12.45, TRUE, FALSE)"), false);
    assert.equal(formulaValue("=ISBETWEEN(7.9, 1.2, 12.45, FALSE, FALSE)"), true);
  });

  it("reads its numbers as ROUND does, and its flags as IF reads a condition", () => {
    assert.equal(formulaValue('=ISBETWEEN("5", 1, 10)'), true);
    assert.equal(formulaValue('=ISBETWEEN("x", 1, 10)'), "#VALUE!");
    assert.equal(formulaValue("=ISBETWEEN(#N/A, 1, 10)"), "#N/A");
    assert.equal(formulaValue('=ISBETWEEN(1, 1, 10, "x")'), "#VALUE!");
    assert.equal(formulaValue("=ISBETWEEN(1, 1, 10, 0)"), false);
    assert.equal(formulaValue("=ISBETWEEN(1, 1, 10, , FALSE)"), true);
  });

  it("goes element by element over an array", () => {
    assert.deepEqual(spilledBeside("=ISBETWEEN(A1:A3, 2, 3)", [[1], [2], [3]]), [[false], [true], [true]]);
  });
});

describe("AVERAGE.WEIGHTED", () => {
  const SHEET = [
    [2, 1, 8],
    [4, 3, 6],
  ];

  it("answers Google's examples", () => {
    assert.equal(valueBelow(SHEET, "=AVERAGE.WEIGHTED(A1:A2, B1:B2)"), 3.5);
    assert.equal(valueBelow(SHEET, "=AVERAGE.WEIGHTED(2, 10, 4, 15)"), 3.2);
    assert.equal(valueBelow(SHEET, "=AVERAGE.WEIGHTED(A1:A2, B1:B2, C1, C2)"), 6.2);
    const grades = [
      [95, 0.25],
      [90, 0.1],
      [85, 0.15],
      [88, 0.2],
      [82, 0.3],
    ];
    assert.ok(Math.abs(Number(valueBelow(grades, "=AVERAGE.WEIGHTED(A1:A5, B1:B5)")) - 87.7) < 1e-9);
  });

  it("is an error for unmatched shapes, a bad weight or a text value", () => {
    assert.equal(valueBelow(SHEET, "=AVERAGE.WEIGHTED(A1:A2, B1:C2)"), "#VALUE!");
    assert.equal(formulaValue("=AVERAGE.WEIGHTED(1, -1)"), "#NUM!");
    assert.equal(formulaValue("=AVERAGE.WEIGHTED(1, 0)"), "#DIV/0!");
    assert.equal(formulaValue('=AVERAGE.WEIGHTED("x", 1)'), "#VALUE!");
    assert.equal(formulaValue('=AVERAGE.WEIGHTED("5", 1)'), 5);
    assert.equal(formulaValue("=AVERAGE.WEIGHTED(1, 2, 3)"), "#ERROR!");
  });

  it("reads a reference, one cell or more, leaving out a pair whose cell is text, logical or blank", () => {
    const rows = [["x", 1, true, "", 2]];
    assert.equal(valueBelow(rows, "=AVERAGE.WEIGHTED(A1, B1)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=AVERAGE.WEIGHTED(B1, C1)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=AVERAGE.WEIGHTED(D1, B1, E1, B1)"), 2);
    assert.equal(
      valueBelow(
        [
          ["", 1],
          [2, 1],
        ],
        "=AVERAGE.WEIGHTED(A1:A2, B1:B2)",
      ),
      2,
    );
    assert.equal(
      valueBelow(
        [
          [1, ""],
          [2, 1],
        ],
        "=AVERAGE.WEIGHTED(A1:A2, B1:B2)",
      ),
      2,
    );
  });

  it("is SUMPRODUCT over the weights' total, for generated numbers", () => {
    const seed = Number(process.env["AVERAGE_WEIGHTED_SEED"] ?? Date.now() % 1_000_000);
    const random = seededRandom(seed);
    Array.from({ length: 50 }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * 6) }, () => [Math.round(random() * 2000 - 1000) / 10, Math.round(random() * 100) / 10 + 0.1]);
      const weighted = Number(valueBelow(rows, `=AVERAGE.WEIGHTED(A1:A${rows.length}, B1:B${rows.length})`));
      const expected = Number(valueBelow(rows, `=SUMPRODUCT(A1:A${rows.length}, B1:B${rows.length})/SUM(B1:B${rows.length})`));
      assert.ok(Math.abs(weighted - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `seed ${seed}: ${JSON.stringify(rows)}`);
    });
  });
});

describe("MARGINOFERROR", () => {
  it("answers Google's example", () => {
    const margin = Number(valueBelow([[8], [4], [3], [6]], "=MARGINOFERROR(A1:A4, 0.95)"));
    assert.ok(Math.abs(margin - 3.528) < 5e-4, String(margin));
    assert.ok(Math.abs(Number(formulaValue("=MARGINOFERROR({8;4;3;6}, 0.95)")) - margin) < 1e-12);
  });

  it("is CONFIDENCE.T over the sample, as Google defines it", () => {
    const rows = [[1], [5], [2], [9], [4]];
    const expected = Number(valueBelow(rows, "=CONFIDENCE.T(1-0.9, STDEV(A1:A5), COUNT(A1:A5))"));
    assert.equal(valueBelow(rows, "=MARGINOFERROR(A1:A5, 0.9)"), expected);
  });

  it("is #NUM! for a confidence outside (0, 1) and #DIV/0! for one value", () => {
    assert.equal(formulaValue("=MARGINOFERROR({1,2,3}, 1)"), "#NUM!");
    assert.equal(formulaValue("=MARGINOFERROR({1,2,3}, 0)"), "#NUM!");
    assert.equal(formulaValue("=MARGINOFERROR({4}, 0.95)"), "#DIV/0!");
    assert.equal(formulaValue("=MARGINOFERROR({1,#N/A}, 0.95)"), "#N/A");
  });
});
