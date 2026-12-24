// LOGIT and LOGIT.PREDICT fit the same model whatever the units of x: a covariate scaled by s has
// its coefficient divided by s and every probability or mean unchanged, and separated data stays #NUM! (#511).
// Rerun the generated check with LOGIT_UNITS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { isClose } from "./summaryTable.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { scaledTerm } from "../../src/engine/functions/logit-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";

const SCALES = [1e-12, 1e-6, 1e-3, 1e3, 1e6, 1e12];
const SLOPE_ROW = 2;
const COEFFICIENT_COLUMN = 1;
const STRATUM_SIZE = 3;
const OUTCOMES = [0, 0, 1, 1, 1, 0];
const SEPARATED = [0, 0, 0, 1, 1, 1];
const SHARES = [1 / 3, 1 / 3, 1 / 3, 2 / 3, 2 / 3, 2 / 3];
// The strata's slope is ln((2/3)/(1/3)) over 2s and its standard error √(1/(3·(1/3)(2/3)) · 2)/(2s): ln 2 / s and √3/2 / s.
const STRATA_SLOPE = Math.LN2;
const STRATA_ERROR = Math.sqrt(3) / 2;
const ERROR_COLUMN = 2;
const FLAT_ROWS: StoredCellValue[][] = [
  [0, -0.125],
  [1, -0.125],
  [0, 0.125],
  [1, 0.125],
];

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

  it("fits LOGIT's slope and its standard error over s, and #NUM! for separated data, however large or small x is", () => {
    SCALES.forEach((scale) => {
      const table = spilledBeside("=LOGIT(A1:A6,B1:B6)", strata(OUTCOMES, scale));
      assert.ok(isClose(Number(table[SLOPE_ROW]?.[COEFFICIENT_COLUMN]) * scale, STRATA_SLOPE), `${scale}: slope`);
      assert.ok(isClose(Number(table[SLOPE_ROW]?.[ERROR_COLUMN]) * scale, STRATA_ERROR), `${scale}: error`);
      assert.deepEqual(spilledBeside("=LOGIT(A1:A6,B1:B6)", strata(SEPARATED, scale)), [["#NUM!"]], `${scale}: separated`);
    });
  });

  it("predicts a flat fit's probability at any finite new x", () => {
    ["1E308", "-1E308", "0"].forEach((newX) => {
      assert.deepEqual(spilledBeside(`=LOGIT.PREDICT(A1:A4,B1:B4,${newX})`, FLAT_ROWS), [[0.5]], newX);
    });
  });
});

const TERM_TRIALS = 20_000;
const WIDE_EXPONENT = 2000;
const NARROW_EXPONENT = 200;
const DESIGN_EXPONENT = 1100;
const binade = (value: number): number => Math.floor(Math.log2(Math.abs(value)));
// The binades of the normal doubles below the largest one, where a product is compared.
const NORMAL_BINADES = 1021;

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

describe(`a prediction's term x · coefficient · 2^−exponent (seed ${baseSeed})`, () => {
  /** A nonzero double whose binade is drawn from a wide or a narrow range about 1. */
  const drawn = (random: Random): number => {
    const reach = random() < 0.3 ? WIDE_EXPONENT : NARROW_EXPONENT;
    return ((random() - 0.5) * 4 || 1) * 2 ** Math.floor((random() - 0.5) * reach);
  };
  it("is the exact product rounded once wherever that is a normal double, and 0 for a zero factor", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TERM_TRIALS }).forEach(() => {
      const [x, coefficient] = [drawn(random), drawn(random)];
      const exponent = 2 * Math.floor((random() - 0.5) * DESIGN_EXPONENT);
      const mantissas = timesPowerOfTwo(x, -binade(x)) * timesPowerOfTwo(coefficient, -binade(coefficient));
      const power = binade(x) + binade(coefficient) - exponent;
      if (Math.abs(power + binade(mantissas)) > NORMAL_BINADES) return;
      const found = scaledTerm(x, coefficient, exponent);
      assert.equal(found, timesPowerOfTwo(mantissas, power), `seed ${baseSeed}: ${x} · ${coefficient} · 2^${-exponent}`);
      assert.equal(scaledTerm(0, coefficient, exponent), 0);
      assert.equal(scaledTerm(x, 0, exponent), 0);
    });
  });
});
