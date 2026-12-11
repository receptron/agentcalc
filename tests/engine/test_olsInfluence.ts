// OLS.INFLUENCE, which Excel does not have. Checked against statsmodels' OLSInfluence summary_frame
// (fixtures/ols-influence-reference.json, from tests/tools/generate_ols_influence_reference.py), the
// argument rules both ways, and generated properties checked by refitting without each observation
// (LINEST and TREND): Cook's distance is the fitted values' squared shift over p·s², and the
// externally studentized residual divides by the standard error of y of that refit.
// Generated cases print their seed; rerun one with OLS_INFLUENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { expectTable, isClose, summaryCases } from "./summaryTable.ts";
import { INFLUENCE_HEADER, influenceRow } from "../../src/engine/functions/ols-influence-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const cases = summaryCases("ols-influence-reference.json");
const SAMPLE = [1, 3, 4, 6, 8, 9, 11, 12].map((x, index) => [[2, 5, 4, 9, 7, 12, 10, 15][index] ?? 0, x]);
// The issue writes its figures to six decimals.
const ISSUE_DIGITS = 5e-7;
const PROPERTY_TOLERANCE = 1e-8;
const numbers = (row: CellValue[] | undefined): number[] => (row ?? []).map((cell) => (typeof cell === "number" ? cell : Number.NaN));

describe("against statsmodels", () => {
  it("answers summary_frame for every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected));
  });

  it("covers no constant, a collinear column and a row-wise known_y", () => {
    assert.ok(cases.some(({ formula }) => formula.endsWith(",FALSE)")));
    assert.ok(cases.some(({ formula }) => formula.includes("B1:D")));
    assert.ok(cases.some(({ formula }) => formula.includes("1,A2:")));
  });
});

describe("OLS.INFLUENCE's arguments", () => {
  it("answers the issue's first three Cook's distances under the header", () => {
    const [header, ...rows] = spilledBeside("=OLS.INFLUENCE(A1:A8,B1:B8)", SAMPLE);
    assert.deepEqual(header, INFLUENCE_HEADER);
    assert.equal(rows.length, SAMPLE.length);
    [0.005408, 0.041531, 0.061864].forEach((expected, index) => assert.ok(isClose(rows[index]?.[0], expected, 0, ISSUE_DIGITS), String(index)));
  });

  it("fits known_x 1, 2, 3, … when it is left out, as OLS", () => {
    const counted = SAMPLE.map(([y = 0], index) => [y, index + 1]);
    assert.deepEqual(spilledBeside("=OLS.INFLUENCE(A1:A8)", counted), spilledBeside("=OLS.INFLUENCE(A1:A8,B1:B8)", counted));
  });

  it("is #REF! for x of another shape and #VALUE! for a text cell", () => {
    assert.equal(spilledBeside("=OLS.INFLUENCE(A1:A8,B1:B7)", SAMPLE)[0]?.[0], "#REF!");
    const texted = SAMPLE.map((row, index) => (index === 3 ? ["a", row[1] ?? 0] : row));
    assert.equal(spilledBeside("=OLS.INFLUENCE(A1:A8,B1:B8)", texted)[0]?.[0], "#VALUE!");
  });

  it("is #NUM! where a perfect fit leaves nothing to studentize, keeping the leverage", () => {
    const exact = SAMPLE.map(([, x = 0]) => [2 * x + 1, x]);
    const [, first] = spilledBeside("=OLS.INFLUENCE(A1:A8,B1:B8)", exact);
    assert.deepEqual([first?.[0], first?.[1], first?.[4]], ["#NUM!", "#NUM!", "#NUM!"]);
    assert.equal(typeof first?.[2], "number");
  });
});

describe("the rules", () => {
  const plain = { residual: 1, leverage: 0.25, squaredResiduals: 12, df: 6, coefficientCount: 2 };

  it("answers each column from the residual, leverage and fit", () => {
    const internal = 1 / Math.sqrt(2 * 0.75);
    const external = 1 / Math.sqrt(((12 - 1 / 0.75) / 5) * 0.75);
    const expected = [(internal ** 2 * 0.25) / (2 * 0.75), internal, 0.25, internal / Math.sqrt(3), external, external / Math.sqrt(3)];
    numbers(influenceRow(plain)).forEach((value, index) => assert.ok(isClose(value, expected[index] ?? 0), String(index)));
  });

  it("is #NUM! at a leverage of 1, and where no degrees of freedom are left", () => {
    const atOne = influenceRow({ ...plain, leverage: 1 });
    assert.deepEqual([atOne[0], atOne[1], atOne[4], atOne[5]], [NUM_ERROR, NUM_ERROR, NUM_ERROR, NUM_ERROR]);
    assert.equal(atOne[2], 1);
    const oneLeft = influenceRow({ ...plain, df: 1 });
    assert.equal(typeof oneLeft[1], "number");
    assert.deepEqual([oneLeft[4], oneLeft[5]], [NUM_ERROR, NUM_ERROR]);
    assert.deepEqual(influenceRow({ ...plain, df: 0 }).slice(0, 2), [NUM_ERROR, NUM_ERROR]);
  });
});

const baseSeed = Number(process.env["OLS_INFLUENCE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 12;

/** n rows of y and `width` x columns, y linear in x plus noise. */
function generated(random: Random, n: number, width: number): number[][] {
  return Array.from({ length: n }, () => {
    const xs = Array.from({ length: width }, () => Math.round((random() * 60 - 20) * 10) / 10);
    return [xs.reduce((sum, x, index) => sum + x * (index + 1), 3) + (random() - 0.5) * 8, ...xs];
  });
}

const lastColumn = (width: number): string => String.fromCodePoint(("A".codePointAt(0) ?? 0) + width);
const rangeOf = (n: number, width: number): string => `A1:A${n},B1:${lastColumn(width)}${n}`;
const fittedAt = (rows: number[][], width: number, at: number[][]): number[] =>
  spilledBeside(`=TREND(${rangeOf(rows.length, width)},${lastColumn(width + 2)}1:${lastColumn(width + 1 + width)}${at.length})`, padded(rows, at)).map(
    (row) => numbers(row)[0] ?? Number.NaN,
  );
const padded = (rows: number[][], at: number[][]): (number | string)[][] =>
  Array.from({ length: Math.max(rows.length, at.length) }, (_, r) => [...(rows[r] ?? rows[0]?.map(() => "") ?? []), "", ...(at[r] ?? [])]);
const standardErrorOfY = (rows: number[][], width: number): number =>
  numbers(spilledBeside(`=INDEX(LINEST(${rangeOf(rows.length, width)},TRUE,TRUE),3,2)`, rows)[0])[0] ?? Number.NaN;

describe(`generated data (seed ${baseSeed}; rerun with OLS_INFLUENCE_SEED=${baseSeed})`, () => {
  it("agrees with refits that leave each observation out", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const width = 1 + Math.floor(random() * 2);
      const rows = generated(random, width + 5 + Math.floor(random() * 6), width);
      const table = spilledBeside(`=OLS.INFLUENCE(${rangeOf(rows.length, width)})`, rows)
        .slice(1)
        .map(numbers);
      const xs = rows.map((row) => row.slice(1));
      const full = fittedAt(rows, width, xs);
      const s = standardErrorOfY(rows, width);
      rows.forEach((row, index) => {
        const others = rows.filter((_, other) => other !== index);
        const shifted = fittedAt(others, width, xs);
        const cooks = shifted.reduce((sum, value, j) => sum + (value - (full[j] ?? 0)) ** 2, 0) / ((width + 1) * s * s);
        const [cooksD = 0, , leverage = 0, , studentResid = 0] = table[index] ?? [];
        assert.ok(isClose(cooksD, cooks, PROPERTY_TOLERANCE), `seed ${baseSeed} row ${index} cooks`);
        const residual = (row[0] ?? 0) - (full[index] ?? 0);
        const external = residual / (standardErrorOfY(others, width) * Math.sqrt(1 - leverage));
        assert.ok(isClose(studentResid, external, PROPERTY_TOLERANCE), `seed ${baseSeed} row ${index} student`);
      });
    });
  });
});
