// VALUECOUNTS, DESCRIBE and CORRMATRIX against pandas, each rule both ways, and properties that hold
// for any table. Rerun a generated case with TABLE_PROFILE_SEED=<seed>.
//
// The expected values come from pandas 3.0.5:
//   python3 -c "import pandas as pd, numpy as np; s=pd.Series(['b','a','b','c','a','b',np.nan,'d']);
//     print(s.value_counts().to_dict(), s.value_counts(normalize=True).tolist());
//     df=pd.DataFrame({'a':[1,2,3,4,np.nan],'b':[2,4,5,4,5]});
//     print(df.describe()); print(df.corr()); print(df.corr(method='spearman'));
//     print(pd.DataFrame({'x':[1,2,3],'y':[5,5,5]}).corr().values.tolist());
//     print(pd.DataFrame({'x':[3.0]}).describe()['x'].tolist())"
// NaN is an error here: #DIV/0! for a mean, spread or correlation with nothing to divide by.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { correlationMatrix, describeColumns, valueCounts } from "../../src/engine/functions/table-profile-math.ts";
import { CALC_ERROR, DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const TOLERANCE = 1e-12;
const close = (actual: CellValue | undefined, expected: number, label: string): void =>
  assert.ok(typeof actual === "number" && Math.abs(actual - expected) < TOLERANCE, `${label}: ${String(actual)} vs ${String(expected)}`);

const LETTERS = [["b"], ["a"], ["b"], ["c"], ["a"], ["b"], [""], ["d"]];
const TABLE = [
  ["a", "b", "c"],
  [1, 2, "p"],
  [2, 4, "q"],
  [3, 5, "r"],
  [4, 4, "s"],
  ["", 5, "t"],
];

describe("VALUECOUNTS", () => {
  it("answers pandas' value_counts: most frequent first, ties in order of first appearance, blanks left out", () => {
    assert.deepEqual(spilledBeside("=VALUECOUNTS(A1:A8)", LETTERS), [
      ["b", 3],
      ["a", 2],
      ["c", 1],
      ["d", 1],
    ]);
    const shares = spilledBeside("=VALUECOUNTS(A1:A8, TRUE)", LETTERS).map((row) => row[1]);
    [3 / 7, 2 / 7, 1 / 7, 1 / 7].forEach((share, index) => close(shares[index], share, "normalize"));
  });

  it("groups text without regard to case, keeping the first spelling, and a number apart from its text", () => {
    assert.deepEqual(valueCounts(["A", "a", "b", 1, "1"], false), [
      ["A", 2],
      ["b", 1],
      [1, 1],
      ["1", 1],
    ]);
  });

  it("is #CALC! with nothing but blanks, the first error among the values, and the normalize argument's error", () => {
    assert.equal(valueCounts(["", ""], false), CALC_ERROR);
    assert.equal(valueBelow([[""]], "=VALUECOUNTS(A1)"), "#CALC!");
    assert.equal(valueCounts([1, NA_ERROR, NUM_ERROR], false), NA_ERROR);
    assert.equal(valueBelow([[1]], "=VALUECOUNTS(A1, NA())"), "#N/A");
  });
});

describe("DESCRIBE", () => {
  it("answers pandas' describe for each column, with the headers when asked", () => {
    const answer = spilledBeside("=DESCRIBE(A1:B6, TRUE)", TABLE);
    assert.deepEqual(answer[0], ["", "a", "b"]);
    assert.deepEqual(
      answer.slice(1).map((row) => row[0]),
      ["count", "mean", "std", "min", "25%", "50%", "75%", "max"],
    );
    const expected = [
      [4, 2.5, 1.2909944487358056, 1, 1.75, 2.5, 3.25, 4],
      [5, 4, 1.224744871391589, 2, 4, 4, 5, 5],
    ];
    expected.forEach((column, at) => column.forEach((value, row) => close(answer[row + 1]?.[at + 1], value, `column ${String(at)} row ${String(row)}`)));
  });

  it("leaves the header row out by default, so the first row is data", () => {
    const answer = spilledBeside("=DESCRIBE(A2:A6)", TABLE);
    assert.deepEqual(answer[0], ["count", 4]);
  });

  it("keeps a column without numbers (count 0), and one value has no spread, as pandas' NaN", () => {
    const text = describeColumns([["p", "q", ""]]);
    assert.ok(Array.isArray(text));
    assert.deepEqual(
      text.map((row) => row[1]),
      [0, DIV_ZERO_ERROR, DIV_ZERO_ERROR, NUM_ERROR, NUM_ERROR, NUM_ERROR, NUM_ERROR, NUM_ERROR],
    );
    const single = describeColumns([[3]]);
    assert.ok(Array.isArray(single));
    assert.deepEqual(
      single.map((row) => row[1]),
      [1, 3, DIV_ZERO_ERROR, 3, 3, 3, 3, 3],
    );
  });

  it("is the first error in the table or its headers", () => {
    assert.equal(describeColumns([[1, NA_ERROR]]), NA_ERROR);
    assert.equal(describeColumns([[1, 2]], [NUM_ERROR]), NUM_ERROR);
    assert.equal(valueBelow([[1]], "=DESCRIBE(A1, NA())"), "#N/A");
  });
});

describe("CORRMATRIX", () => {
  it("answers pandas' corr over the rows where both columns hold a number, Pearson or Spearman", () => {
    const pearson = spilledBeside("=CORRMATRIX(A1:B6, , TRUE)", TABLE);
    assert.deepEqual(pearson[0], ["", "a", "b"]);
    assert.deepEqual(
      pearson.map((row) => row[0]),
      ["", "a", "b"],
    );
    close(pearson[1]?.[2], 0.7181848464596079, "pearson");
    close(pearson[2]?.[1], 0.7181848464596079, "pearson mirrored");
    close(spilledBeside('=CORRMATRIX(A2:B6, "Spearman")', TABLE)[0]?.[1], 0.6324555320336759, "spearman");
  });

  it("is #DIV/0! for a column that never varies, where pandas writes NaN", () => {
    assert.deepEqual(
      correlationMatrix(
        [
          [1, 2, 3],
          [5, 5, 5],
        ],
        "pearson",
      ),
      [
        [1, DIV_ZERO_ERROR],
        [DIV_ZERO_ERROR, DIV_ZERO_ERROR],
      ],
    );
  });

  it("is #VALUE! for a method other than pearson, spearman or kendall, and the first error in the table", () => {
    assert.equal(valueBelow([[1, 2]], '=CORRMATRIX(A1:B1, "kendal")'), "#VALUE!");
    assert.equal(valueBelow([[1, 2]], "=CORRMATRIX(A1:B1, 1)"), "#VALUE!");
    assert.equal(correlationMatrix([[1, NA_ERROR]], "pearson"), NA_ERROR);
  });
});

const baseSeed = Number(process.env["TABLE_PROFILE_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const LONGEST = 10;
const WIDEST = 4;

describe(`for generated tables (seed ${baseSeed})`, () => {
  it("VALUECOUNTS' counts add up to the non-blank cells, never rising down the list", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const cells: CellValue[] = Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => ["", "x", "Y", 1, 2][Math.floor(random() * 5)] ?? "");
      const counts = valueCounts(cells, false);
      if (!Array.isArray(counts))
        return assert.equal(
          cells.every((cell) => cell === ""),
          true,
          `seed ${baseSeed}`,
        );
      const tallies = counts.map((row) => Number(row[1]));
      assert.equal(
        tallies.reduce((sum, count) => sum + count, 0),
        cells.filter((cell) => cell !== "").length,
        `seed ${baseSeed}`,
      );
      tallies.forEach((count, index) => assert.ok(index === 0 || count <= (tallies[index - 1] ?? 0), `seed ${baseSeed}`));
    });
  });

  it("CORRMATRIX is symmetric, each entry in [-1, 1] and the diagonal 1 for a column that varies", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const rows = 3 + Math.floor(random() * LONGEST);
      const columns = Array.from({ length: 1 + Math.floor(random() * WIDEST) }, (_, at) =>
        Array.from({ length: rows }, (_row, index): CellValue => index + at * random() * 10),
      );
      const matrix = correlationMatrix(columns, random() < 0.5 ? "pearson" : "spearman");
      assert.ok(Array.isArray(matrix));
      matrix.forEach((row, i) =>
        row.forEach((cell, j) => {
          assert.equal(cell, matrix[j]?.[i], `seed ${baseSeed}`);
          assert.ok(typeof cell === "number" && Math.abs(cell) <= 1 + TOLERANCE, `seed ${baseSeed}`);
          if (i === j) close(cell, 1, `seed ${baseSeed} diagonal`);
        }),
      );
    });
  });
});
