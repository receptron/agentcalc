// POISSON.REG, MNLOGIT, MNLOGIT.PREDICT, ORDLOGIT, COXPH and COXPH.PREDICT in any units of an x: each fit is worked
// with every x column at a power of two near 1, so an x times s answers its coefficient divided by s and its standard
// error by |s|, and a prediction at points in the same units is unchanged.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import type { CellValue } from "../../src/engine/types.ts";

// x's units, from far below 1 to far above it, between the powers of ten, and negative; the second column's
// independent of the first's.
const SCALES: [number, number][] = [
  [1e-12, 1e12],
  [1e-3, 3],
  [3, 1e-3],
  [1e3, -1e-12],
  [1e12, 1e-12],
  [-2, 1e3],
];
const UNIT_SCALES: [number, number] = [1, 1];
// Each scaled fit is the unit one up to a few roundings and the optimiser's settling.
const RELATIVE_TOLERANCE = 1e-9;
// A value near 0 in the unit fit, as a constant can be, is compared by its distance instead.
const ABSOLUTE_TOLERANCE = 1e-12;
// A prediction carries only the roundings of the products x·β.
const PREDICTION_TOLERANCE = 1e-12;
const CLASSES = [0, 1, 2, 0, 1, 2, 1, 0, 2, 1, 0, 2];
const SCALED_X = [0.3, -1, 2, 0.5, -0.7, 1.1, 0.2, -0.4, 1.5, 0.9, -1.2, 0.1];
const OTHER_X = [1, 4, 2, 2, 5, 3, 1, 6, 2, 3, 4, 1];
const COUNTS = [1, 2, 1, 3, 4, 5];
const SECOND_COUNT_X = [2, 1, 3, 1, 2, 2];
const NEW_SCALED_X = [0.4, -0.8];
const NEW_OTHER_X = [2, 3];
// Every CENSORED_EVERY-th subject leaves the study without the event; durations are spread so few tie.
const CENSORED_EVERY = 4;
const DURATION_SPREAD = 0.5;
const DURATION_GROUPS = 3;
// #511's strata, two classes split by x = −s against +s, whose slope is ln 2 / s.
const STRATA_CLASSES = [0, 0, 1, 1, 1, 0];
// The issue's single covariates over durations 1 to 6, every subject with the event; the last one separates them.
const MIXED_COVARIATE = [0.3, -1, 2, 0.5, -0.7, 1.1];
const CURVED_COVARIATE = [6, 5, 4, 3, 2, 1].map((value) => 3.5 - value + 0.1 * value * value);
const SEPARATING_COVARIATE = [1, 2, 3, 4, 5, 6];
// Three later stratum durations tie, so Breslow and Efron part.
const TIED_DURATIONS = [1, 2, 2, 2, 3, 4, 2, 3, 3, 5, 1, 4];
const STRATUM_OF = (row: number): number => row % 2;

/** Where a table's cells sit: the columns holding coefficients, and those of the error, z and p if it has them. */
interface Layout {
  coefficients: number[];
  error?: number;
  z?: number;
  p?: number;
  ends?: [number, number];
}
const Z_TABLE: Layout = { coefficients: [1], error: 2, z: 3, p: 4, ends: [5, 6] };
const COX_TABLE: Layout = { coefficients: [1], error: 3, z: 4, p: 5 };
// COXPH's hazard ratio and its interval: e^coef and e^(coef ∓ z·SE).
const COX_RATIO = 2;
const COX_ENDS = [6, 7];
const NORMAL_QUANTILE = 1.959963984540054;
const COEF_PART: Layout = { coefficients: [1, 2] };

const isNear = (value: number, reference: number, tolerance: number): boolean =>
  Math.abs(value - reference) <= Math.max(tolerance * Math.abs(reference), ABSOLUTE_TOLERANCE);

/** A cell divided back by its factor against the unit answer's, text cells alike. */
function expectCell(cell: CellValue, reference: CellValue, factor: number, where: string): void {
  if (typeof cell !== "number" || typeof reference !== "number") return assert.equal(cell, reference, where);
  assert.ok(isNear(cell * factor, reference, RELATIVE_TOLERANCE), `${where}: ${cell * factor} against ${reference}`);
}

/** x_k's rows scale by the units s_k (an error by |s_k|, z by its sign); every other row is unchanged. */
function expectRowsUnitFree(scaled: CellValue[][], unit: CellValue[][], scales: [number, number], layout: Layout, where: string): void {
  assert.equal(scaled.length, unit.length, where);
  scaled.forEach((row, at) => {
    const reference = unit[at] ?? [];
    const scale = { x1: scales[0], x2: scales[1] }[String(row[0])] ?? 1;
    assert.equal(row.length, reference.length, `${where} row ${at}`);
    const factorOf = (column: number): number => {
      if (layout.coefficients.includes(column)) return scale;
      if (column === layout.error) return Math.abs(scale);
      return column === layout.z ? Math.sign(scale) : 1;
    };
    const compared = [0, ...layout.coefficients, layout.error, layout.z, layout.p].filter((column) => column !== undefined);
    compared.forEach((column) => expectCell(row[column] ?? "", reference[column] ?? "", factorOf(column), `${where} row ${at} column ${column}`));
    const [lower, upper] = scale < 0 ? [...(layout.ends ?? [])].reverse() : (layout.ends ?? []);
    if (lower !== undefined && upper !== undefined && layout.ends !== undefined) {
      expectCell(row[layout.ends[0]] ?? "", reference[lower] ?? "", scale, `${where} row ${at} lower end`);
      expectCell(row[layout.ends[1]] ?? "", reference[upper] ?? "", scale, `${where} row ${at} upper end`);
    }
  });
}

/** Each covariate row's hazard ratio and interval as e^coef and e^(coef ∓ z·SE) of its own cells. */
function expectCoxRatios(table: CellValue[][], where: string): void {
  table
    .filter((row) => typeof row[COX_TABLE.error ?? 0] === "number")
    .forEach((row) => {
      const [coefficient, error] = [Number(row[1]), Number(row[COX_TABLE.error ?? 0])];
      const expected = [coefficient, coefficient - NORMAL_QUANTILE * error, coefficient + NORMAL_QUANTILE * error].map((value): CellValue =>
        Number.isFinite(Math.exp(value)) ? Math.exp(value) : "#DIV/0!",
      );
      [COX_RATIO, ...COX_ENDS].forEach((column, k) => expectCell(row[column] ?? "", expected[k] ?? "", 1, `${where} ${row[0]} column ${column}`));
    });
}

/** The table at each pair of units against the unit one's, row by row. */
function expectUnitFree(formula: string, rowsAt: (scales: [number, number]) => number[][], layout: Layout): void {
  const unit = spilledBeside(formula, rowsAt(UNIT_SCALES));
  assert.ok(unit.flat().some((cell) => typeof cell === "number" && cell !== 0) && unit.length > 1, JSON.stringify(unit));
  SCALES.forEach((scales) => {
    const scaled = spilledBeside(formula, rowsAt(scales));
    expectRowsUnitFree(scaled, unit, scales, layout, `${formula} at ${scales.join(", ")}`);
    if (layout === COX_TABLE) expectCoxRatios(scaled, `${formula} at ${scales.join(", ")}`);
  });
}

const sameCell = (cell: CellValue, reference: CellValue): boolean =>
  typeof cell === "number" && typeof reference === "number" ? isNear(cell, reference, PREDICTION_TOLERANCE) : cell === reference;

/** Every cell of the answer at each pair of units against the unit answer's, which must hold numbers. */
function expectSamePrediction(formula: string, rowsAt: (scales: [number, number]) => number[][]): void {
  const unit = spilledBeside(formula, rowsAt(UNIT_SCALES)).flat();
  assert.ok(unit.some((cell) => typeof cell === "number" && cell !== 0) && unit.every((cell) => !String(cell).startsWith("#")), JSON.stringify(unit));
  SCALES.forEach((scales) => {
    const scaled = spilledBeside(formula, rowsAt(scales)).flat();
    assert.equal(scaled.length, unit.length, `${formula} at ${scales.join(", ")}`);
    scaled.forEach((cell, at) => assert.ok(sameCell(cell, unit[at] ?? ""), `${formula} at ${scales.join(", ")}: ${cell} against ${unit[at]}`));
  });
}

const strata = ([scale]: [number, number]): number[][] => STRATA_CLASSES.map((y, row) => [y, row < STRATA_CLASSES.length / 2 ? -scale : scale]);
const singleCovariate =
  (covariate: readonly number[]) =>
  ([scale]: [number, number]): number[][] =>
    covariate.map((x, row) => [row + 1, 1, x * scale]);
const scaledPair = (row: number, [first, second]: [number, number]): number[] => [(SCALED_X[row] ?? 0) * first, (OTHER_X[row] ?? 0) * second];
const classRows = (scales: [number, number]): number[][] => CLASSES.map((y, row) => [y, ...scaledPair(row, scales)]);
const newPoints = ([first, second]: [number, number], row: number): number[] => [(NEW_SCALED_X[row] ?? 0) * first, (NEW_OTHER_X[row] ?? 0) * second];
const duration = (row: number): number => row + 1 + (row % DURATION_GROUPS) * DURATION_SPREAD;
const event = (row: number): number => ((row + 1) % CENSORED_EVERY === 0 ? 0 : 1);
const subjects = (scales: [number, number]): number[][] => CLASSES.map((_, row) => [duration(row), event(row), ...scaledPair(row, scales)]);
const tiedStrata = (scales: [number, number]): number[][] =>
  CLASSES.map((_, row) => [TIED_DURATIONS[row] ?? 0, event(row), ...scaledPair(row, scales), STRATUM_OF(row)]);
/** Each row with the new points beside it, the first rows holding them and the rest 0. */
const withPoints = (rows: number[][], scales: [number, number]): number[][] =>
  rows.map((row, at) => [...row, ...(at < NEW_SCALED_X.length ? newPoints(scales, at) : [0, 0])]);

describe("the class regressions in any units of x", () => {
  it("answers the strata's slope ln 2 / s from MNLOGIT and ORDLOGIT at every scale", () => {
    ["=MNLOGIT(A1:A6,B1:B6)", "=ORDLOGIT(A1:A6,B1:B6)"].forEach((formula) => {
      const slope = spilledBeside(formula, strata(UNIT_SCALES)).find((row) => row[0] === "x1")?.[1];
      assert.ok(typeof slope === "number" && isNear(slope, Math.LN2, RELATIVE_TOLERANCE), `${formula}: ${slope}`);
      expectUnitFree(formula, strata, Z_TABLE);
    });
  });

  it("rescales each of MNLOGIT's and ORDLOGIT's columns by its own units, leaving the constants and thresholds", () => {
    expectUnitFree("=MNLOGIT(A1:A12,B1:C12)", classRows, Z_TABLE);
    expectUnitFree('=MNLOGIT(A1:A12,B1:C12,FALSE,"coef")', classRows, COEF_PART);
    expectUnitFree("=ORDLOGIT(A1:A12,B1:C12)", classRows, Z_TABLE);
  });

  it("predicts the same MNLOGIT probabilities at points in the same units", () => {
    expectSamePrediction("=MNLOGIT.PREDICT(A1:A12,B1:C12,D1:E2)", (scales) => withPoints(classRows(scales), scales));
  });
});

describe("POISSON.REG and COXPH in any units of x", () => {
  it("rescales POISSON.REG's slope without a constant only by the units", () => {
    expectUnitFree("=POISSON.REG(A1:A6,B1:B6,FALSE)", ([scale]) => COUNTS.map((y, row) => [y, (row + 1) * scale]), Z_TABLE);
    expectUnitFree(
      "=POISSON.REG(A1:A6,B1:C6,FALSE)",
      ([first, second]) => COUNTS.map((y, row) => [y, (row + 1) * first, (SECOND_COUNT_X[row] ?? 0) * second]),
      Z_TABLE,
    );
  });

  it("rescales each of COXPH's coefficients and errors by its own units, stratified and tied alike", () => {
    [MIXED_COVARIATE, CURVED_COVARIATE].forEach((covariate) => expectUnitFree("=COXPH(A1:A6,B1:B6,C1:C6)", singleCovariate(covariate), COX_TABLE));
    expectUnitFree("=COXPH(A1:A12,B1:B12,C1:D12)", subjects, COX_TABLE);
    ["breslow", "efron"].forEach((ties) => expectUnitFree(`=COXPH(A1:A12,B1:B12,C1:D12,"${ties}",FALSE,E1:E12)`, tiedStrata, COX_TABLE));
  });

  it("is #NUM! for a covariate that separates the events, whatever its units", () => {
    [UNIT_SCALES, ...SCALES].forEach((scales) =>
      assert.equal(spilledBeside("=COXPH(A1:A6,B1:B6,C1:C6)", singleCovariate(SEPARATING_COVARIATE)(scales))[0]?.[0], "#NUM!", `at ${scales.join(", ")}`),
    );
  });

  it("predicts the same hazard ratios and survival at points in the same units", () => {
    expectSamePrediction("=COXPH.PREDICT(A1:A12,B1:B12,C1:D12,E1:F2)", (scales) => withPoints(subjects(scales), scales));
    expectSamePrediction('=COXPH.PREDICT(A1:A12,B1:B12,C1:D12,E1:F2,"survival")', (scales) => withPoints(subjects(scales), scales));
  });
});

// A symmetric fit whose slope is 0: x = ±s over classes and durations that x does not order, and a point far out.
const symmetric = (scale: number, point: number): number[][] =>
  [-1, -1, 1, 1].map((sign, row) => [row % 2, sign * scale, (row % 2) + 1, 1, row === 0 ? point : 0]);
const FAR_POINTS: [number, number][] = [
  [0.5, 1.6e308],
  [0.25, 8e307],
];
// The survival at time 2 of a point whose hazard ratio is 1: e^−(1/4 + 1/4).
const SYMMETRIC_SURVIVAL = Math.exp(-0.5);
// The strata's z and p, which no units change.
const STRATA_Z = 0.8003774225686293;
const STRATA_P = 0.42349215792149253;
const TINY_UNITS = [8e-309, 4e-309];
const HUGE_X = 1e300;
const HUGE_COUNT = 1e100;

describe("the fitters' answers at the edge of the doubles", () => {
  it("predicts from a point however far out when its slope is 0", () => {
    FAR_POINTS.forEach(([scale, point]) => {
      const rows = symmetric(scale, point);
      assert.deepEqual(
        spilledBeside("=MNLOGIT.PREDICT(A1:A4,B1:B4,E1:E1)", rows),
        [
          [0, 1],
          [0.5, 0.5],
        ],
        `${point}`,
      );
      assert.deepEqual(spilledBeside("=COXPH.PREDICT(C1:C4,D1:D4,B1:B4,E1:E1)", rows), [[1]], `${point}`);
      const survival = spilledBeside('=COXPH.PREDICT(C1:C4,D1:D4,B1:B4,E1:E1,"survival")', rows)[2]?.[1];
      assert.ok(typeof survival === "number" && isNear(survival, SYMMETRIC_SURVIVAL, PREDICTION_TOLERANCE), `${point}: ${survival}`);
    });
  });

  it("keeps z, p and the finite interval end when a coefficient's error or its interval passes the doubles", () => {
    ["=MNLOGIT(A1:A6,B1:B6)", "=ORDLOGIT(A1:A6,B1:B6)"].forEach((formula) =>
      TINY_UNITS.forEach((scale) => {
        const row = spilledBeside(formula, strata([scale, 1])).find((cells) => cells[0] === "x1") ?? [];
        const [z, p] = [row[Z_TABLE.z ?? 0], row[Z_TABLE.p ?? 0]];
        assert.ok(
          typeof z === "number" && isNear(z, STRATA_Z, RELATIVE_TOLERANCE) && typeof p === "number" && isNear(p, STRATA_P, RELATIVE_TOLERANCE),
          `${formula} at ${scale}: ${row}`,
        );
      }),
    );
    const lower = spilledBeside("=MNLOGIT(A1:A6,B1:B6)", strata([TINY_UNITS[0] ?? 0, 1])).find((cells) => cells[0] === "x1")?.[5];
    assert.ok(typeof lower === "number" && Number.isFinite(lower), `${lower}`);
  });

  it("keeps z when an error underflows or overflows in the column's units", () => {
    const poisson = (x: number): CellValue | undefined =>
      spilledBeside(
        "=POISSON.REG(A1:A3,B1:B3,FALSE)",
        [0, 1, 2].map(() => [HUGE_COUNT, x]),
      )[1]?.[Z_TABLE.z ?? 0];
    const [unitZ, hugeZ] = [poisson(1), poisson(HUGE_X)];
    assert.ok(typeof unitZ === "number" && typeof hugeZ === "number" && isNear(hugeZ, unitZ, RELATIVE_TOLERANCE), `${unitZ} against ${hugeZ}`);
    const cox =
      spilledBeside(
        "=COXPH(A1:A4,B1:B4,C1:C4)",
        symmetric(1e-309, 0).map((row) => [row[2] ?? 0, 1, row[1] ?? 0]),
      )[1] ?? [];
    assert.deepEqual([cox[COX_TABLE.z ?? 0], cox[COX_TABLE.p ?? 0]], [0, 1], JSON.stringify(cox));
  });
});

// Two classes split by x = ±s at s = 4e−309: the slope ln 2 / s passes the doubles, so class 1 wins at x = 10.
const SPLIT_CLASSES = [0, 0, 1, 1, 1, 0];
const SPLIT_SIGNS = [-1, -1, -1, 1, 1, 1];
const SPLIT_UNIT = 4e-309;
const FAR_X = 10;
// Three classes whose predictors at x = 1e17 differ by more than the doubles hold beside them.
const THREE_CLASSES = [0, 0, 1, 2, 0, 1, 1, 2, 2];
const THREE_SIGNS = [-1, -1, -1, -1, 1, 1, 1, 1, 1];
const LARGE_POINTS = [1e17, 1e300];
const SUM_TOLERANCE = 1e-15;

const withPoint = (classes: readonly number[], signs: readonly number[], unit: number, point: number): number[][] =>
  classes.map((y, row) => [y, (signs[row] ?? 0) * unit, row === 0 ? point : 0]);

describe("the fitters' predictions and ratios past the doubles", () => {
  it("gives a class whose predictor alone passes the doubles the whole probability", () => {
    assert.deepEqual(spilledBeside("=MNLOGIT.PREDICT(A1:A6,B1:B6,C1:C1)", withPoint(SPLIT_CLASSES, SPLIT_SIGNS, SPLIT_UNIT, FAR_X)), [
      [0, 1],
      [0, 1],
    ]);
  });

  it("answers probabilities that add to 1 at a point far out", () => {
    LARGE_POINTS.forEach((point) => {
      const [, shares = []] = spilledBeside("=MNLOGIT.PREDICT(A1:A9,B1:B9,C1:C1)", withPoint(THREE_CLASSES, THREE_SIGNS, 1, point));
      const total = shares.reduce((sum: number, share) => sum + Number(share), 0);
      assert.ok(Math.abs(total - 1) <= SUM_TOLERANCE, `${point}: ${JSON.stringify(shares)}`);
    });
  });

  it("keeps COXPH's lower ratio bound of 0 when the upper one passes the doubles", () => {
    const rows = [-1, -1, 1, 1].map((sign, row) => [(row % 2) + 1, 1, sign * 4e-309]);
    const ratio = spilledBeside("=COXPH(A1:A4,B1:B4,C1:C4)", rows)[1] ?? [];
    assert.deepEqual([ratio[COX_ENDS[0] ?? 0], ratio[COX_ENDS[1] ?? 0]], [0, "#DIV/0!"], JSON.stringify(ratio));
    assert.ok(typeof ratio[COX_TABLE.error ?? 0] === "number", JSON.stringify(ratio));
  });
});

// A count so small its mean's information passes the doubles at every working scale near 1, while the SE fits.
const SUBNORMAL_COUNT = 2e-309;
const SUBNORMAL_UNITS = [0.5, 1, 1.5, 2, 4, 5, 16, 1000];
const IDENTICAL_COUNT = 1e-309;
const IDENTICAL_X = 16;
const IDENTICAL_ROWS = 3;

// Counts nearer the smallest double, whose weights only a row of zeros' mean would have made subnormal.
const DEEPER_COUNTS: [number, number[]][] = [
  [1e-316, [1, 5, 5242880]],
  [1e-320, [1, 1000]],
];
const TWO_COLUMN_UNITS = [1, 2, 3, 4, 5, 6, 16, 1e50];
const SECOND_UNITS = [1, 1e50];
// A second column of count c on its own row: the two columns' supports are disjoint, so each keeps its closed form.
const DISJOINT_COUNTS = [1, 1500];
const DISJOINT_UNIT = 1e9;
const SEPARATED_UNITS = [1, 1e12];
// ln 1 = 0 reached by iteration: within a few roundings of 0 in the column's units.
const ZERO_SLOPE_TOLERANCE = 1e-12;

/** POISSON.REG's slope and SE against the closed form ln(y)/s and 1/(s·√(n·y)) for n informative rows of count y. */
function expectSubnormalFit(rows: number[][], count: number, scale: number, informative: number): void {
  const last = rows[0]?.length === 3 ? "C" : "B";
  const table = spilledBeside(`=POISSON.REG(A1:A${rows.length},B1:${last}${rows.length},FALSE)`, rows);
  const row = table[1] ?? [];
  const [slope, error] = [Math.log(count) / scale, 1 / (scale * Math.sqrt(informative * count))];
  assert.ok(isNear(Number(row[1]), slope, RELATIVE_TOLERANCE), `${scale}: ${JSON.stringify(row)}`);
  assert.ok(isNear(Number(row[Z_TABLE.error ?? 0]), error, RELATIVE_TOLERANCE), `${scale}: ${JSON.stringify(row)} against ${error}`);
}

describe("POISSON.REG over counts whose information passes the doubles", () => {
  it("fits a subnormal count at every unit of x", () => {
    SUBNORMAL_UNITS.forEach((scale) =>
      expectSubnormalFit(
        [
          [SUBNORMAL_COUNT, scale],
          [1, 0],
          [1, 0],
        ],
        SUBNORMAL_COUNT,
        scale,
        1,
      ),
    );
  });
});

describe("POISSON.REG over counts nearer the smallest double", () => {
  it("fits counts nearer the smallest double, and beside a second column, at every unit of x", () => {
    DEEPER_COUNTS.forEach(([count, units]) =>
      units.forEach((scale) =>
        expectSubnormalFit(
          [
            [count, scale],
            [1, 0],
            [1, 0],
          ],
          count,
          scale,
          1,
        ),
      ),
    );
    TWO_COLUMN_UNITS.forEach((scale) =>
      SECOND_UNITS.forEach((unit) => {
        const rows = [
          [SUBNORMAL_COUNT, scale, 0],
          [1, 0, unit],
          [1, 0, 0],
        ];
        expectSubnormalFit(rows, SUBNORMAL_COUNT, scale, 1);
        const [, slope, error] = spilledBeside("=POISSON.REG(A1:A3,B1:C3,FALSE)", rows)[2] ?? [];
        const fits = Math.abs(Number(slope) * unit) <= ZERO_SLOPE_TOLERANCE && isNear(Number(error) * unit, 1, RELATIVE_TOLERANCE);
        assert.ok(fits, `${scale}, ${unit}: ${slope}, ${error}`);
      }),
    );
    DISJOINT_COUNTS.forEach((count) =>
      expectSubnormalFit(
        [
          [DEEPER_COUNTS[1]?.[0] ?? 0, DISJOINT_UNIT, 0],
          [count, 0, 1],
          [1, 0, 0],
        ],
        DEEPER_COUNTS[1]?.[0] ?? 0,
        DISJOINT_UNIT,
        1,
      ),
    );
  });

  it("is #NUM! for a count of 0 that only an infinite slope reaches, in any units", () => {
    SEPARATED_UNITS.forEach((scale) =>
      assert.equal(
        spilledBeside("=POISSON.REG(A1:A3,B1:B3,FALSE)", [
          [0, scale],
          [1, 0],
          [1, 0],
        ])[0]?.[0],
        "#NUM!",
        `${scale}`,
      ),
    );
  });

  it("answers the error of identical subnormal counts", () => {
    const rows = Array.from({ length: IDENTICAL_ROWS }, () => [IDENTICAL_COUNT, IDENTICAL_X]);
    expectSubnormalFit(rows, IDENTICAL_COUNT, IDENTICAL_X, IDENTICAL_ROWS);
  });
});
