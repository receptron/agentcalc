// VECTOR.AUTOREG (statsmodels' VAR), COINT.TEST and JOHANSEN.TEST against statsmodels 0.15.0 (tests/tools/generate_vector_autoreg_reference.py):
// every number through the formulas, to a tight relative tolerance (VAR is least squares and both tests are
// closed form, so nothing is left to an optimiser). Then the argument rules both ways, and generated
// properties, which print their seed; rerun them with VAR_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { errorCodeOf, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { johansen } from "../../src/engine/functions/cointegration-math.ts";
import { fitVar, mostLags, orthogonalResponses, residualCovariance, selectedLags, varForecasts } from "../../src/engine/functions/vector-autoreg-math.ts";
import { COLUMN_LETTERS } from "./letterGridSheet.ts";
import { isObject } from "./referenceTableCase.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const TOLERANCE = 1e-9;
// p values far in the tail are compared absolutely below this.
const P_FLOOR = 1e-15;
const SEED = Number(process.env["VAR_SEED"] ?? 1595);
const TRIALS = 20;

interface VarCase {
  kind: "var";
  data: number[][];
  lags: number | string;
  trend: string;
  horizon: number;
  names: string[];
  params: number[][];
  bse: number[][];
  tvalues: number[][];
  pvalues: number[][];
  forecast: number[][];
  irf: number[][][] | null;
}

interface CointCase {
  kind: "coint";
  y: number[];
  x: number[][];
  trend: string;
  maxlag: number | null;
  autolag: string | null;
  statistic: number;
  pvalue: number;
  critical: (number | null)[];
}

interface JohansenCase {
  kind: "johansen";
  data: number[][];
  detOrder: number;
  kArDiff: number;
  eig: number[];
  trace: number[];
  maxEigen: number[];
  traceCritical: number[][];
  maxEigenCritical: number[][];
}

type ReferenceCase = VarCase | CointCase | JohansenCase;
const isKind = (value: unknown): value is ReferenceCase => isObject(value) && ["var", "coint", "johansen"].includes(String(Reflect.get(value, "kind")));
const cases = referenceCases("vector-autoreg-reference.json", isKind);
const isVar = (value: ReferenceCase): value is VarCase => value.kind === "var";
const isCoint = (value: ReferenceCase): value is CointCase => value.kind === "coint";
const isJohansen = (value: ReferenceCase): value is JohansenCase => value.kind === "johansen";

type Cells = readonly (readonly StoredCellValue[])[];
const sheetOf = (name: string, rows: Cells): SheetData => ({ name, data: rows.map((row) => row.map((value) => ({ v: value }))) });
const rangeOf = (sheet: string, rows: Cells, column = 0, width = rows[0]?.length ?? 1): string =>
  `${sheet}!${COLUMN_LETTERS.charAt(column)}1:${COLUMN_LETTERS.charAt(column + width - 1)}${rows.length}`;

function spillOf(formula: string, sheets: Record<string, Cells>): CellValue[][] {
  const data = Object.entries(sheets).map(([name, rows]) => sheetOf(name, rows));
  const answer = new SpreadsheetEngine().calculateWorkbook([...data, sheetOf("F", [[formula]])]).at(-1)?.data ?? [];
  return answer.map((row) => row.map((cell) => (isSpreadsheetErrorValue(cell) ? cell.code : cell))).filter((row) => row.some((cell) => cell !== ""));
}

const near = (actual: CellValue | undefined, expected: number, floor = 0): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= Math.max(TOLERANCE * Math.abs(expected), floor);
const allNear = (actual: readonly (CellValue | undefined)[], expected: readonly number[], floor = 0): boolean =>
  actual.length === expected.length && expected.every((value, i) => near(actual[i], value, floor));
const quoted = (value: number | string | null): string => (typeof value === "string" ? `"${value}"` : value === null ? "" : String(value));

interface StatisticColumn {
  column: number;
  field: "params" | "bse" | "tvalues" | "pvalues";
  name: string;
  floor: number;
}

/** The coefficients table's columns after the regressor name, in the order they are checked. */
const STATISTIC_COLUMNS: readonly StatisticColumn[] = [
  { column: 1, field: "params", name: "coefficients", floor: 0 },
  { column: 2, field: "bse", name: "errors", floor: 0 },
  { column: 3, field: "tvalues", name: "t", floor: 0 },
  { column: 4, field: "pvalues", name: "p", floor: P_FLOOR },
];

function assertEquations(reference: VarCase, table: CellValue[][], label: string): void {
  const block = reference.names.length + 1;
  reference.forecast[0]?.forEach((_, e) => {
    const rows = table.slice(e * block + 1, (e + 1) * block);
    assert.deepEqual(table[e * block]?.[0], `y${e + 1}`, label);
    assert.deepEqual(
      rows.map((row) => row[0]),
      reference.names,
      label,
    );
    STATISTIC_COLUMNS.forEach(({ column, field, name, floor }) => {
      const expected = reference[field].map((row) => row[e] ?? Number.NaN);
      assert.ok(
        allNear(
          rows.map((row) => row[column]),
          expected,
          floor,
        ),
        `${label} ${name}`,
      );
    });
  });
}

describe("VECTOR.AUTOREG against statsmodels", () => {
  cases.filter(isVar).forEach((reference) => {
    const range = rangeOf("D", reference.data);
    const lags = quoted(reference.lags);
    const label = `VECTOR.AUTOREG lags ${lags}, trend ${reference.trend}`;
    const formula = (part: string): string => `=VECTOR.AUTOREG(${range}, ${lags}, "${reference.trend}", ${reference.horizon}, "${part}")`;

    it(`${label}: each equation's coefficients, standard errors, t and p`, () => {
      assertEquations(reference, spillOf(formula("coefficients"), { D: reference.data }), label);
    });

    it(`${label}: the forecasts and orthogonalised impulse responses`, () => {
      const forecast = spillOf(formula("forecast"), { D: reference.data });
      assert.ok(allNear(forecast.slice(1).flat(), reference.forecast.flat()), `${label} forecast`);
      const responses = spillOf(formula("irf"), { D: reference.data });
      if (reference.irf === null) {
        assert.deepEqual(responses, [["#NUM!"]], label);
        return;
      }
      const series = reference.data[0]?.length ?? 0;
      const expected = reference.irf.map((step, period) => [
        period,
        ...Array.from({ length: series }, (_, impulse) => Array.from({ length: series }, (__, response) => step[response]?.[impulse] ?? 0)).flat(),
      ]);
      assert.ok(allNear(responses.slice(1).flat(), expected.flat(), TOLERANCE), `${label} irf`);
    });
  });
});

describe("COINT.TEST against statsmodels", () => {
  cases.filter(isCoint).forEach((reference) => {
    it(`${reference.x[0]?.length ?? 0} regressors, trend ${reference.trend}, autolag ${reference.autolag ?? "none"}`, () => {
      const rows = reference.y.map((value, i) => [value, ...(reference.x[i] ?? [])]);
      const width = rows[0]?.length ?? 1;
      const formula = `=COINT.TEST(${rangeOf("C", rows, 0, 1)}, ${rangeOf("C", rows, 1, width - 1)}, "${reference.trend}", ${quoted(reference.maxlag)}, "${reference.autolag ?? "none"}")`;
      const answers = spillOf(formula, { C: rows }).map((row) => row[1]);
      assert.ok(allNear(answers.slice(0, 2), [reference.statistic, reference.pvalue], P_FLOOR), formula);
      reference.critical.forEach((value, i) => assert.ok(value === null ? answers[2 + i] === "#N/A" : near(answers[2 + i], value), formula));
    });
  });
});

describe("JOHANSEN.TEST against statsmodels", () => {
  cases.filter(isJohansen).forEach((reference) => {
    it(`${reference.data[0]?.length ?? 0} series, det_order ${reference.detOrder}, k_ar_diff ${reference.kArDiff}`, () => {
      const table = spillOf(`=JOHANSEN.TEST(${rangeOf("J", reference.data)}, ${reference.detOrder}, ${reference.kArDiff})`, { J: reference.data });
      const rows = table.slice(1);
      assert.ok(
        allNear(
          rows.map((row) => row[1]),
          reference.eig,
        ),
      );
      assert.ok(
        allNear(
          rows.map((row) => row[2]),
          reference.trace,
        ),
      );
      assert.ok(
        allNear(
          rows.map((row) => row[6]),
          reference.maxEigen,
        ),
      );
      assert.deepEqual(
        rows.map((row) => row.slice(3, 6).concat(row.slice(7, 10))),
        reference.traceCritical.map((critical, rank) => critical.concat(reference.maxEigenCritical[rank] ?? [])),
      );
    });
  });
});

const POINTS = [
  [1.2, 0.4],
  [0.7, 1.1],
  [1.9, 0.3],
  [1.1, 1.4],
  [0.4, 0.9],
  [1.6, 1.8],
  [0.8, 0.2],
  [1.3, 1.2],
  [0.5, 0.6],
  [1.7, 1.5],
  [0.9, 0.1],
  [1.4, 1.3],
];
const D = rangeOf("D", POINTS);
const answerOf = (formula: string, rows: Cells = POINTS): CellValue => spillOf(formula, { D: rows })[0]?.[0] ?? "";

describe("the argument rules", () => {
  const rules: [string, string][] = [
    [`=VECTOR.AUTOREG(D!A1:A12)`, "#VALUE!"],
    [`=VECTOR.AUTOREG(${D}, -1)`, "#NUM!"],
    [`=VECTOR.AUTOREG(${D}, 1.5)`, "#NUM!"],
    [`=VECTOR.AUTOREG(${D}, "hqic")`, "#VALUE!"],
    [`=VECTOR.AUTOREG(${D}, 1, "x")`, "#VALUE!"],
    [`=VECTOR.AUTOREG(${D}, 1, , 0, "forecast")`, "#NUM!"],
    [`=VECTOR.AUTOREG(${D}, 1, , 10001, "forecast")`, "#NUM!"],
    [`=VECTOR.AUTOREG(${D}, 1, , , "nope")`, "#VALUE!"],
    [`=VECTOR.AUTOREG(${D}, 5)`, "#NUM!"],
    [`=VECTOR.AUTOREG(${D}, 0, , 2, "irf")`, "#NUM!"],
    [`=VECTOR.AUTOREG(${D}, "aic", , , , "maybe")`, "#VALUE!"],
    [`=COINT.TEST(D!A1:A12, D!B1:B11)`, "#N/A"],
    [`=COINT.TEST(D!A1:A12, D!B1:B12, "x")`, "#VALUE!"],
    [`=COINT.TEST(D!A1:A12, D!B1:B12, , 50)`, "#NUM!"],
    [`=COINT.TEST(D!A1:A12, D!A1:A12)`, "#NUM!"],
    [`=JOHANSEN.TEST(${D}, 2, 1)`, "#NUM!"],
    [`=JOHANSEN.TEST(${D}, 0, -1)`, "#NUM!"],
    [`=JOHANSEN.TEST(${D}, 0, 6)`, "#NUM!"],
  ];
  it("truncates the horizon to a whole number, as ARIMA's", () => {
    assert.deepEqual(
      spillOf(`=VECTOR.AUTOREG(${D}, 1, , 2.9, "forecast")`, { D: POINTS }),
      spillOf(`=VECTOR.AUTOREG(${D}, 1, , 2, "forecast")`, { D: POINTS }),
    );
    assert.equal(spillOf(`=VECTOR.AUTOREG(${D}, 1, , 2.9, "forecast")`, { D: POINTS }).length, 3);
  });

  rules.forEach(([formula, expected]) => {
    it(`${formula} is ${expected}`, () => {
      assert.equal(String(answerOf(formula)), expected);
    });
  });

  it("reads a blank or text inside the data as #VALUE! and passes an error cell through", () => {
    const withBlank = POINTS.map((row, i): StoredCellValue[] => (i === 5 ? [row[0] ?? 0, ""] : row));
    const withText = POINTS.map((row, i): StoredCellValue[] => (i === 5 ? ["x", row[1] ?? 0] : row));
    const withError = POINTS.map((row, i): StoredCellValue[] => (i === 5 ? ["=1/0", row[1] ?? 0] : row));
    [`=VECTOR.AUTOREG(${D})`, `=JOHANSEN.TEST(${D}, 0, 1)`, `=COINT.TEST(D!A1:A12, D!B1:B12)`].forEach((formula) => {
      assert.equal(answerOf(formula, withBlank), "#VALUE!", formula);
      assert.equal(answerOf(formula, withText), "#VALUE!", formula);
      assert.equal(answerOf(formula, withError), "#DIV/0!", formula);
    });
  });

  it("names the equations from a header row when has_header is TRUE", () => {
    const table = spillOf(`=VECTOR.AUTOREG(D!A1:B13, 1, , , , TRUE)`, { D: [["sales", "ads"], ...POINTS] });
    assert.deepEqual([table[0]?.[0], table[1]?.[0], table[2]?.[0], table[4]?.[0]], ["sales", "const", "L1.sales", "ads"]);
  });

  it("refuses more than five COINT.TEST regressors and more than 12 JOHANSEN.TEST series", () => {
    const wide = Array.from({ length: 40 }, (_, t) => Array.from({ length: 13 }, (__, j) => Math.sin(t * (j + 1)) + t * 0.01 * j));
    assert.equal(spillOf(`=COINT.TEST(W!A1:A40, W!B1:G40)`, { W: wide })[0]?.[0], "#NUM!");
    assert.equal(spillOf(`=JOHANSEN.TEST(W!A1:M40, 0, 0)`, { W: wide })[0]?.[0], "#NUM!");
  });
});

describe("the lag search's bounds", () => {
  it("tries statsmodels' default most lags, at most what the rows allow, and refuses an asked one past that", () => {
    assert.equal(mostLags(100, 2, null), 12);
    assert.equal(mostLags(20, 3, null), 4);
    assert.equal(mostLags(20, 3, 4), 4);
    assert.equal(errorCodeOf(mostLags(20, 3, 5)), "#NUM!");
    assert.equal(errorCodeOf(mostLags(3, 3, null)), "#NUM!");
  });

  it("refuses a search past the work budget rather than holding the calculation", () => {
    const wide = Array.from({ length: 2000 }, (_, t) => Array.from({ length: 6 }, (__, j) => Math.sin(t * 12.9898 + j * 78.233)));
    assert.equal(errorCodeOf(selectedLags(wide, "aic", null)), "#NUM!");
    assert.equal(errorCodeOf(fitVar(wide, 60, "c")), "#NUM!");
  });
});

const cointAnswers = (grid: number[][]): CellValue[] => spillOf(`=COINT.TEST(C!A1:A60, C!B1:B60)`, { C: grid }).map((row) => row[1]);

/** A random VAR(1) path of `points` rows over `series` series. */
function varPath(random: Random, series: number, points: number): number[][] {
  const coefficients = Array.from({ length: series }, () => Array.from({ length: series }, () => (random() - 0.5) * 0.6));
  const shock = (): number => random() + random() + random() - 1.5;
  const rows = [Array.from({ length: series }, shock)];
  Array.from({ length: points - 1 }).forEach(() => {
    const last = rows[rows.length - 1] ?? [];
    rows.push(coefficients.map((row) => row.reduce((sum, value, j) => sum + value * (last[j] ?? 0), shock())));
  });
  return rows;
}

describe(`generated properties (seed ${SEED})`, () => {
  it("permuting the series permutes the forecasts", () => {
    forTrials(SEED, TRIALS, (random) => {
      const data = varPath(random, 3, 40);
      const swapped = data.map(([a = 0, b = 0, c = 0]) => [c, a, b]);
      const fit = fitVar(data, 2, "c");
      const swappedFit = fitVar(swapped, 2, "c");
      assert.ok(!isSpreadsheetErrorValue(fit) && !isSpreadsheetErrorValue(swappedFit));
      const forecasts = varForecasts(fit, data, 3).map(([a = 0, b = 0, c = 0]) => [c, a, b]);
      assert.ok(allNear(varForecasts(swappedFit, swapped, 3).flat(), forecasts.flat(), 1e-12));
    });
  });

  it("the period-0 responses are the Cholesky factor of the residual covariance", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const data = varPath(random, 3, 50);
      const fit = fitVar(data, 1, "c");
      assert.ok(!isSpreadsheetErrorValue(fit));
      const responses = orthogonalResponses(fit, 3, 1);
      assert.ok(!isSpreadsheetErrorValue(responses));
      const factor = responses[0] ?? [];
      const rebuilt = factor.map((row) => factor.map((other) => row.reduce((sum, value, k) => sum + value * (other[k] ?? 0), 0)));
      assert.ok(allNear(rebuilt.flat(), residualCovariance(fit, 3).flat(), 1e-12));
      assert.ok(factor.every((row, i) => row.every((value, j) => (j > i ? value === 0 : j < i || value > 0))));
    });
  });

  it("Johansen's eigenvalues lie in [0, 1) and each trace statistic sums the maximum-eigenvalue ones from its rank", () => {
    forTrials(SEED + 2, TRIALS, (random) => {
      const rows = johansen(varPath(random, 3, 60), 0, 1);
      assert.ok(!isSpreadsheetErrorValue(rows));
      assert.ok(rows.every((row) => row.eigenvalue >= -1e-12 && row.eigenvalue < 1));
      rows.forEach((row, rank) => {
        const tail = rows.slice(rank).reduce((sum, later) => sum + later.maxEigen, 0);
        assert.ok(Math.abs(row.trace - tail) <= 1e-9 * Math.max(1, tail));
      });
    });
  });

  it("COINT.TEST does not change when y and x are scaled", () => {
    forTrials(SEED + 3, TRIALS, (random) => {
      const rows = varPath(random, 2, 60).map(([a = 0, b = 0], t) => [a + t * 0.1, b + t * 0.1]);
      const scale = 0.5 + random() * 100;
      const plain = cointAnswers(rows);
      const scaled = cointAnswers(rows.map((row) => row.map((value) => value * scale)));
      assert.ok(plain.every((value, i) => typeof value === "number" && near(scaled[i], value, 1e-12)));
    });
  });
});
