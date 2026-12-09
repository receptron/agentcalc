// COVMATRIX, each rule both ways, and properties that hold for any table. Rerun a generated case with
// COVMATRIX_SEED=<seed>.
//
// The expected values come from pandas 3.0.5:
//   python3 -c "import pandas as pd; df=pd.DataFrame({'x':[1,2,3,4],'y':[2,None,5,4]}); print(df.cov());
//     print(df.dropna().cov(ddof=0))"
// NaN is #DIV/0! here: fewer than two shared numbers (one shared number for the population form, none).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { covarianceMatrix } from "../../src/engine/functions/table-profile-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { closeToPandas } from "./pandasReference.ts";
import { seededRandom } from "./seededRandom.ts";

/** A covariance matches its expected value at pandas' relative error. */
function close(actual: CellValue | undefined, expected: number, label: string): void {
  assert.ok(typeof actual === "number" && closeToPandas(actual, expected), `${label}: ${String(actual)} vs ${String(expected)}`);
}

const TABLE: StoredCellValue[][] = [
  ["x", "y"],
  [1, 2],
  [2, ""],
  [3, 5],
  [4, 4],
];

describe("COVMATRIX", () => {
  it("answers pandas' cov (ddof=1) over the rows where both columns hold a number, with the headers when asked", () => {
    const answer = spilledBeside("=COVMATRIX(A1:B5, , TRUE)", TABLE);
    assert.deepEqual(answer[0], ["", "x", "y"]);
    assert.deepEqual(
      answer.map((row) => row[0]),
      ["", "x", "y"],
    );
    close(answer[1]?.[1], 5 / 3, "var x");
    close(answer[1]?.[2], 11 / 6, "cov x y");
    close(answer[2]?.[1], 11 / 6, "cov y x mirrored");
    close(answer[2]?.[2], 7 / 3, "var y");
  });

  it("divides by n when sample is FALSE, as COVARIANCE.P", () => {
    const answer = spilledBeside("=COVMATRIX(A2:B5, FALSE)", TABLE);
    close(answer[0]?.[0], 1.25, "population var x");
    close(answer[0]?.[1], 11 / 9, "population cov x y");
  });

  it("agrees with COVARIANCE.S and COVARIANCE.P pair by pair", () => {
    close(spilledBeside("=COVMATRIX(A2:B5)", TABLE)[0]?.[1], Number(spilledBeside("=COVARIANCE.S(A2:A5, B2:B5)", TABLE)[0]?.[0]), "sample");
    close(spilledBeside("=COVMATRIX(A2:B5, FALSE)", TABLE)[0]?.[1], Number(spilledBeside("=COVARIANCE.P(A2:A5, B2:B5)", TABLE)[0]?.[0]), "population");
  });

  it("is #DIV/0! with fewer than two shared numbers (none, for the population form), where pandas writes NaN", () => {
    assert.deepEqual(covarianceMatrix([[1]], true), [[DIV_ZERO_ERROR]]);
    assert.deepEqual(covarianceMatrix([[1]], false), [[0]]);
    assert.deepEqual(
      covarianceMatrix(
        [
          [1, ""],
          ["", 2],
        ],
        false,
      ),
      [
        [0, DIV_ZERO_ERROR],
        [DIV_ZERO_ERROR, 0],
      ],
    );
  });

  it("feeds MMULT for a portfolio variance", () => {
    close(formulaValue("=MMULT(MMULT({0.5,0.5}, COVMATRIX({1,2;2,4;3,5;4,9})), {0.5;0.5})"), 53 / 12, "w'Σw");
  });

  it("is the first error in the table or its arguments, and #VALUE! for a sample flag that is not one", () => {
    assert.equal(covarianceMatrix([[1, NA_ERROR]], true), NA_ERROR);
    assert.equal(valueBelow([[1, 2]], "=COVMATRIX(A1:B1, NA())"), "#N/A");
    assert.equal(valueBelow([[1, 2]], '=COVMATRIX(A1:B1, "x")'), "#VALUE!");
  });
});

const baseSeed = Number(process.env["COVMATRIX_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const LONGEST = 10;
const WIDEST = 4;

describe(`COVMATRIX over generated tables (seed ${baseSeed})`, () => {
  it("is symmetric, its diagonal never negative, and the population form (n-1)/n of the sample form", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const rows = 2 + Math.floor(random() * LONGEST);
      const columns = Array.from({ length: 1 + Math.floor(random() * WIDEST) }, () =>
        Array.from({ length: rows }, (): StoredCellValue => Math.round((random() - 0.5) * 100)),
      );
      const [sample, population] = [covarianceMatrix(columns, true), covarianceMatrix(columns, false)];
      assert.ok(Array.isArray(sample) && Array.isArray(population));
      sample.forEach((row, i) =>
        row.forEach((cell, j) => {
          assert.equal(cell, sample[j]?.[i], `seed ${baseSeed}`);
          if (i === j) assert.ok(Number(cell) >= 0, `seed ${baseSeed}`);
          close(population[i]?.[j], (Number(cell) * (rows - 1)) / rows, `seed ${baseSeed}`);
        }),
      );
    });
  });
});
