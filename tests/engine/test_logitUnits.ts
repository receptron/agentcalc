// LOGIT and LOGIT.PREDICT fit the same model whatever the units of x: a covariate scaled by s has
// its coefficient divided by s and every probability or mean unchanged, and separated data stays #NUM! (#511).
// Rerun the generated check with LOGIT_UNITS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { isClose } from "./summaryTable.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const SCALES = [1e-12, 1e-6, 1e-3, 1e3, 1e6, 1e12];
const SLOPE_ROW = 2;
const COEFFICIENT_COLUMN = 1;
const STRATUM_SIZE = 3;
const OUTCOMES = [0, 0, 1, 1, 1, 0];
const SEPARATED = [0, 0, 0, 1, 1, 1];
const SHARES = [1 / 3, 1 / 3, 1 / 3, 2 / 3, 2 / 3, 2 / 3];

/** Rows of an outcome and x = −s in the first stratum, +s in the second. */
const strata = (ys: readonly number[], scale: number): StoredCellValue[][] => ys.map((y, row) => [y, (row < STRATUM_SIZE ? -1 : 1) * scale]);

const predicted = (rows: StoredCellValue[][]): CellValue[] =>
  spilledBeside(`=LOGIT.PREDICT(A1:A${rows.length},B1:B${rows.length})`, rows).map((row) => row[0] ?? "");

const MODELS = [(last: number): string => `=LOGIT(A1:A${last},B1:B${last})`];

/** The slope and constant each model fits to `rows`, the slope multiplied by `scale`. */
const coefficientsAt = (rows: StoredCellValue[][], scale: number): CellValue[] =>
  MODELS.flatMap((model) => {
    const table = spilledBeside(model(rows.length), rows);
    return [Number(table[SLOPE_ROW]?.[COEFFICIENT_COLUMN]) * scale, table[SLOPE_ROW - 1]?.[COEFFICIENT_COLUMN] ?? ""];
  });

describe("a covariate in other units", () => {
  it("answers each stratum's share however large or small x is", () => {
    SCALES.forEach((scale) => {
      const answers = predicted(strata(OUTCOMES, scale));
      answers.forEach((answer, row) => assert.ok(isClose(answer, SHARES[row] ?? 0), `${scale}: ${String(answer)}`));
    });
  });

  it("stays #NUM! for separated data however large or small x is", () => {
    SCALES.forEach((scale) => assert.deepEqual(predicted(strata(SEPARATED, scale)), ["#NUM!"], String(scale)));
  });
});

const seedText = process.env["LOGIT_UNITS_SEED"];
const baseSeed = seedText === undefined ? Math.floor(Math.random() * 1e6) : Number(seedText);
const TRIALS = 20;
const SHORTEST = 8;
const LONGEST = 16;
const SPREAD = 4;
const OVERLAP_PATTERN = [1, 0, 0, 1];

/** Rows of a 0/1 outcome over x in ascending order, the outcomes 1, 0, 0, 1 repeating: a 0 lies between two 1s,
 *  so no x separates them. */
function overlapping(random: Random): StoredCellValue[][] {
  const length = SHORTEST + Math.floor(random() * (LONGEST - SHORTEST));
  const xs = Array.from({ length }, () => (random() - 0.5) * SPREAD).sort((left, right) => left - right);
  return xs.map((x, row) => [OVERLAP_PATTERN[row % OVERLAP_PATTERN.length] ?? 0, x]);
}

describe(`generated data in other units (seed ${baseSeed}; rerun with LOGIT_UNITS_SEED=${baseSeed})`, () => {
  it("fits the slope over s and the same constant for x times s", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const rows = overlapping(random);
      const scale = pick(random, SCALES);
      const expected = coefficientsAt(rows, 1);
      const scaled = coefficientsAt(
        rows.map(([y, x]) => [y ?? 0, Number(x) * scale]),
        scale,
      );
      scaled.forEach((value, index) =>
        assert.ok(isClose(value, Number(expected[index])), `scale ${scale}, model ${index}: ${String(value)} vs ${String(expected[index])}`),
      );
    });
  });
});
