// POISSON.REG, MNLOGIT, MNLOGIT.PREDICT, ORDLOGIT, COXPH and COXPH.PREDICT in any units of an x: each fit is worked
// with every x column at a power of two near 1, so an x times s answers its coefficient divided by s and its standard
// error by |s|, and a prediction at points in the same units is unchanged.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import type { CellValue } from "../../src/engine/types.ts";

// x's units, from far below 1 to far above it, between the powers of ten, and negative.
const SCALES = [1e-12, 1e-3, 3, 1e3, 1e12, -2];
const UNIT_SCALE = 1;
// Each scaled fit is the unit one up to a few roundings and the optimiser's settling.
const RELATIVE_TOLERANCE = 1e-9;
// A prediction carries only the roundings of the products x·β.
const PREDICTION_TOLERANCE = 1e-12;
const CLASSES = [0, 1, 2, 0, 1, 2, 1, 0, 2, 1, 0, 2];
const SCALED_X = [0.3, -1, 2, 0.5, -0.7, 1.1, 0.2, -0.4, 1.5, 0.9, -1.2, 0.1];
const OTHER_X = [1, 4, 2, 2, 5, 3, 1, 6, 2, 3, 4, 1];
const COUNTS = [1, 2, 1, 3, 4, 5];
const NEW_SCALED_X = [0.4, -0.8];
const NEW_OTHER_X = [2, 3];
// Every CENSORED_EVERY-th subject leaves the study without the event; durations are spread so few tie.
const CENSORED_EVERY = 4;
const DURATION_SPREAD = 0.5;
const DURATION_GROUPS = 3;
const Z_ERROR_COLUMN = 2;
const COX_ERROR_COLUMN = 3;
// #511's strata, two classes split by x = −s against +s, whose slope is ln 2 / s.
const STRATA_CLASSES = [0, 0, 1, 1, 1, 0];
// The issue's single covariates over durations 1 to 6, every subject with the event; the last one separates them.
const MIXED_COVARIATE = [0.3, -1, 2, 0.5, -0.7, 1.1];
const CURVED_COVARIATE = [6, 5, 4, 3, 2, 1].map((value) => 3.5 - value + 0.1 * value * value);
const SEPARATING_COVARIATE = [1, 2, 3, 4, 5, 6];

/** Each row labelled `label`: its coefficient and its standard error in `errorColumn`. */
function labelled(table: CellValue[][], label: string, errorColumn: number): [number, number][] {
  const rows = table.filter((row) => row[0] === label).map((row): [number, number] => [Number(row[1]), Number(row[errorColumn])]);
  assert.ok(rows.length > 0 && rows.flat().every(Number.isFinite), JSON.stringify(table.slice(0, 3)));
  return rows;
}

const isNear = (value: number, reference: number, tolerance: number): boolean => Math.abs(value - reference) <= tolerance * Math.abs(reference);

/** Every x1 row's coefficient times s and error times |s| at each scale, against the unit fit's. */
function expectUnitFree(formula: string, rowsAt: (scale: number) => number[][], errorColumn: number): void {
  const unit = labelled(spilledBeside(formula, rowsAt(UNIT_SCALE)), "x1", errorColumn);
  SCALES.forEach((scale) => {
    const scaled = labelled(spilledBeside(formula, rowsAt(scale)), "x1", errorColumn);
    scaled.forEach(([coefficient, error], at) => {
      const [unitCoefficient = Number.NaN, unitError = Number.NaN] = unit[at] ?? [];
      const near = isNear(coefficient * scale, unitCoefficient, RELATIVE_TOLERANCE) && isNear(error * Math.abs(scale), unitError, RELATIVE_TOLERANCE);
      assert.ok(near, `${formula} at ${scale}: ${coefficient * scale}, ${error * Math.abs(scale)} against ${unitCoefficient}, ${unitError}`);
    });
  });
}

const sameCell = (cell: CellValue, reference: CellValue): boolean =>
  typeof cell === "number" && typeof reference === "number" ? isNear(cell, reference, PREDICTION_TOLERANCE) : cell === reference;

/** Every cell of the answer at each scale against the unit answer's, which must hold numbers. */
function expectSamePrediction(formula: string, rowsAt: (scale: number) => number[][]): void {
  const unit = spilledBeside(formula, rowsAt(UNIT_SCALE)).flat();
  assert.ok(unit.some((cell) => typeof cell === "number" && cell !== 0) && unit.every((cell) => !String(cell).startsWith("#")), JSON.stringify(unit));
  SCALES.forEach((scale) => {
    const scaled = spilledBeside(formula, rowsAt(scale)).flat();
    assert.equal(scaled.length, unit.length, `${formula} at ${scale}`);
    scaled.forEach((cell, at) => assert.ok(sameCell(cell, unit[at] ?? ""), `${formula} at ${scale}: ${cell} against ${unit[at]}`));
  });
}

const strata = (scale: number): number[][] => STRATA_CLASSES.map((y, row) => [y, row < STRATA_CLASSES.length / 2 ? -scale : scale]);
const singleCovariate =
  (covariate: readonly number[]) =>
  (scale: number): number[][] =>
    covariate.map((x, row) => [row + 1, 1, x * scale]);
const classRows = (scale: number): number[][] => CLASSES.map((y, row) => [y, (SCALED_X[row] ?? 0) * scale, OTHER_X[row] ?? 0]);
const newPoints = (scale: number, row: number): number[] => [(NEW_SCALED_X[row] ?? 0) * scale, NEW_OTHER_X[row] ?? 0];
const duration = (row: number): number => row + 1 + (row % DURATION_GROUPS) * DURATION_SPREAD;
const event = (row: number): number => ((row + 1) % CENSORED_EVERY === 0 ? 0 : 1);
const subjects = (scale: number): number[][] => CLASSES.map((_, row) => [duration(row), event(row), (SCALED_X[row] ?? 0) * scale, OTHER_X[row] ?? 0]);
/** Each row with the new points beside it, the first rows holding them and the rest 0. */
const withPoints = (rows: number[][], scale: number): number[][] =>
  rows.map((row, at) => [...row, ...(at < NEW_SCALED_X.length ? newPoints(scale, at) : [0, 0])]);

describe("the class regressions in any units of x", () => {
  it("answers the strata's slope ln 2 / s from MNLOGIT and ORDLOGIT at every scale", () => {
    ["=MNLOGIT(A1:A6,B1:B6)", "=ORDLOGIT(A1:A6,B1:B6)"].forEach((formula) => {
      const [[slope = Number.NaN] = []] = labelled(spilledBeside(formula, strata(UNIT_SCALE)), "x1", Z_ERROR_COLUMN);
      assert.ok(isNear(slope, Math.LN2, RELATIVE_TOLERANCE), `${formula}: ${slope}`);
      expectUnitFree(formula, strata, Z_ERROR_COLUMN);
    });
  });

  it("rescales MNLOGIT's and ORDLOGIT's coefficients and errors over two columns only by the units", () => {
    expectUnitFree("=MNLOGIT(A1:A12,B1:C12)", classRows, Z_ERROR_COLUMN);
    expectUnitFree("=ORDLOGIT(A1:A12,B1:C12)", classRows, Z_ERROR_COLUMN);
  });

  it("predicts the same MNLOGIT probabilities at points in the same units", () => {
    expectSamePrediction("=MNLOGIT.PREDICT(A1:A12,B1:C12,D1:E2)", (scale) => withPoints(classRows(scale), scale));
  });
});

describe("POISSON.REG and COXPH in any units of x", () => {
  it("rescales POISSON.REG's slope without a constant only by the units", () => {
    expectUnitFree("=POISSON.REG(A1:A6,B1:B6,FALSE)", (scale) => COUNTS.map((y, row) => [y, (row + 1) * scale]), Z_ERROR_COLUMN);
  });

  it("rescales COXPH's coefficients and errors only by the units", () => {
    [MIXED_COVARIATE, CURVED_COVARIATE].forEach((covariate) => expectUnitFree("=COXPH(A1:A6,B1:B6,C1:C6)", singleCovariate(covariate), COX_ERROR_COLUMN));
    expectUnitFree("=COXPH(A1:A12,B1:B12,C1:D12)", subjects, COX_ERROR_COLUMN);
  });

  it("is #NUM! for a covariate that separates the events, whatever its units", () => {
    [UNIT_SCALE, ...SCALES].forEach((scale) =>
      assert.equal(spilledBeside("=COXPH(A1:A6,B1:B6,C1:C6)", singleCovariate(SEPARATING_COVARIATE)(scale))[0]?.[0], "#NUM!", `at ${scale}`),
    );
  });

  it("predicts the same hazard ratios and survival at points in the same units", () => {
    expectSamePrediction("=COXPH.PREDICT(A1:A12,B1:B12,C1:D12,E1:F2)", (scale) => withPoints(subjects(scale), scale));
    expectSamePrediction('=COXPH.PREDICT(A1:A12,B1:B12,C1:D12,E1:F2,"survival")', (scale) => withPoints(subjects(scale), scale));
  });
});
