// PACF, CCF, ADFULLER, KPSS.TEST and GRANGER.TEST: against statsmodels itself (tests/tools/generate_time_series_diagnostics_reference.py),
// against the argument rules, and over generated series against references written here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SpreadsheetEngine, type CellValue } from "../../src/engine/index.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";
import { augmentedDickeyFuller } from "../../src/engine/functions/adf-math.ts";
import { mackinnonCriticalValues, mackinnonProbability, type AdfRegression } from "../../src/engine/functions/mackinnon-math.ts";
import { crossCorrelation, partialAutocorrelation, type PacfMethod } from "../../src/engine/functions/time-series-diagnostics-math.ts";
import { autocorrelation } from "../../src/engine/functions/time-series-math.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const RELATIVE_TOLERANCE = 1e-9;
const REGRESSIONS: AdfRegression[] = ["c", "ct", "ctt", "n"];

interface ReferenceCase {
  fn: "PACF" | "CCF" | "ADFULLER" | "MACKINNONP" | "MACKINNONCRIT" | "KPSS" | "GRANGER";
  values?: number[];
  x?: number[];
  y?: number[];
  nlags?: number | string | null;
  method?: string;
  adjusted?: boolean;
  maxlag?: number | null;
  regression?: AdfRegression;
  bound?: "smaller" | "greater" | null;
  error?: string;
  autolag?: string | null;
  stat?: number;
  nobs?: number;
  expected: number | number[];
}

const isReferenceCase = (value: unknown): value is ReferenceCase => typeof value === "object" && value !== null && "fn" in value && "expected" in value;
const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/time-series-diagnostics-reference.json", import.meta.url), "utf8"));
const REFERENCE: ReferenceCase[] = Array.isArray(parsed) ? parsed.filter(isReferenceCase) : [];

const columnLetter = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);

/** What `formula` spills from G1, with each of `columns` written down a column from A1. */
function spilled(formula: (ranges: string[]) => string, columns: StoredCellValue[][]): CellValue[][] {
  const height = Math.max(...columns.map((column) => column.length), 1);
  const ranges = columns.map((column, index) => `${columnLetter(index)}1:${columnLetter(index)}${column.length}`);
  const data = Array.from({ length: height }, (_, row) => [
    ...columns.map((column) => ({ v: column[row] ?? "" })),
    ...Array.from({ length: 6 - columns.length }, () => ({ v: "" })),
    { v: row === 0 ? formula(ranges) : "" },
  ]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data ?? []).map((row) => row.slice(6)).filter((row) => row.some((cell) => cell !== ""));
}

/** What `formula` spills beside a row of `values` in row 1, answered in row 3. */
function spilledFromRow(formula: (range: string) => string, values: StoredCellValue[]): CellValue[][] {
  const data = [values.map((v) => ({ v })), [], [{ v: formula(`A1:${columnLetter(values.length - 1)}1`) }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data ?? []).slice(2).filter((row) => row.some((cell) => cell !== ""));
}

const close = (actual: CellValue | undefined, expected: number, label: string, tolerance = RELATIVE_TOLERANCE): void => {
  const error = Math.abs(Number(actual) - expected) / Math.max(Math.abs(expected), 1);
  assert.ok(typeof actual === "number" && error <= tolerance, `${label}: ${String(actual)} vs ${expected}`);
};

const word = (text: string | null | undefined): string => (text === null || text === undefined ? "" : `"${text}"`);
const optional = (value: number | string | null | undefined): string =>
  value === null || value === undefined ? "" : typeof value === "string" ? `"${value}"` : String(value);

/** The spilled column `column` against the reference's expected values, one per row. */
function matchesColumn(answer: CellValue[][], reference: ReferenceCase, column: number, label: string): void {
  const expected = Array.isArray(reference.expected) ? reference.expected : [];
  assert.equal(answer.length, expected.length, label);
  expected.forEach((value, row) => close(answer[row]?.[column], value, `${label} row ${row}`));
}

const checkPacf = (reference: ReferenceCase, label: string): void =>
  matchesColumn(
    spilled(([range]) => `=PACF(${range},${optional(reference.nlags)},${word(reference.method)})`, [reference.values ?? []]),
    reference,
    0,
    label,
  );

const checkCcf = (reference: ReferenceCase, label: string): void =>
  matchesColumn(
    spilled(
      ([x, y]) => `=CCF(${x},${y},${optional(reference.nlags)},${reference.adjusted === false ? "FALSE" : "TRUE"})`,
      [reference.x ?? [], reference.y ?? []],
    ),
    reference,
    0,
    label,
  );

function checkAdf(reference: ReferenceCase, label: string): void {
  const autolag = reference.autolag === null ? "none" : reference.autolag;
  const formula = ([range]: string[]): string => `=ADFULLER(${range},${optional(reference.maxlag)},${word(reference.regression)},${word(autolag)})`;
  matchesColumn(spilled(formula, [reference.values ?? []]), reference, 1, label);
}

function checkMackinnon(reference: ReferenceCase, label: string): void {
  const regression = reference.regression ?? "c";
  if (reference.fn === "MACKINNONP") {
    close(mackinnonProbability(reference.stat ?? 0, regression), Number(reference.expected), label);
    return;
  }
  const expected = Array.isArray(reference.expected) ? reference.expected : [];
  mackinnonCriticalValues(regression, reference.nobs ?? 1).forEach((value, index) => close(value, expected[index] ?? 0, `${label} [${index}]`));
}

/** A case statsmodels refuses: the one error cell the engine answers. */
const refused = (answer: CellValue[][], reference: ReferenceCase, label: string): boolean => {
  if (reference.error === undefined) return false;
  assert.deepEqual(answer, [[reference.error]], label);
  return true;
};

function checkKpss(reference: ReferenceCase, label: string): void {
  const answer = spilled(([range]) => `=KPSS.TEST(${range},${word(reference.regression)},${optional(reference.nlags)})`, [reference.values ?? []]);
  if (refused(answer, reference, label)) return;
  matchesColumn(answer, reference, 1, label);
  assert.equal(answer[1]?.[0], reference.bound ? `p-value (actual is ${reference.bound})` : "p-value", label);
}

const GRANGER_COLUMNS = 7;

function checkGranger(reference: ReferenceCase, label: string): void {
  const answer = spilled(([y, x]) => `=GRANGER.TEST(${y},${x},${optional(reference.maxlag)})`, [reference.y ?? [], reference.x ?? []]);
  if (refused(answer, reference, label)) return;
  const expected = Array.isArray(reference.expected) ? reference.expected : [];
  assert.equal(answer.length - 1, expected.length / GRANGER_COLUMNS, label);
  expected.forEach((value, at) => close(answer[1 + Math.floor(at / GRANGER_COLUMNS)]?.[at % GRANGER_COLUMNS], value, `${label} [${at}]`));
}

describe("against statsmodels", () => {
  const checks = {
    PACF: checkPacf,
    CCF: checkCcf,
    ADFULLER: checkAdf,
    MACKINNONP: checkMackinnon,
    MACKINNONCRIT: checkMackinnon,
    KPSS: checkKpss,
    GRANGER: checkGranger,
  };
  REFERENCE.forEach((reference, index) => {
    it(`${reference.fn} case ${index}`, () => checks[reference.fn](reference, `${reference.fn} case ${index}`));
  });
});

const SERIES = [5.1, 4.8, 6.2, 7.9, 6.5, 5.9, 7.7, 8.8, 8.1, 9.4, 10.6, 9.8, 11.3, 12.9, 11.8, 13.1];

describe("the argument rules", () => {
  it("answers a row by lag for a series in a row, and a column for one in a column", () => {
    const row = spilledFromRow((range) => `=PACF(${range},3)`, SERIES);
    assert.equal(row.length, 1);
    assert.equal(row[0]?.length, 4);
    assert.equal(spilled(([range]) => `=PACF(${range},3)`, [SERIES]).length, 4);
    assert.equal(spilledFromRow((range) => `=CCF(${range},${range},2)`, SERIES)[0]?.length, 2);
    assert.deepEqual(
      spilledFromRow((range) => `=ADFULLER(${range})`, SERIES).map((line) => line.length),
      [2, 2, 2, 2, 2, 2, 2],
    );
  });

  it("takes statsmodels' defaults: nlags 10·log10(n) at most n/2 − 1, every lag for CCF, AIC over Schwert's most lags", () => {
    assert.equal(spilled(([range]) => `=PACF(${range})`, [SERIES]).length, 1 + 7);
    assert.equal(spilled(([x, y]) => `=CCF(${x},${y})`, [SERIES, SERIES.toReversed()]).length, SERIES.length);
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range})`, [SERIES]),
      spilled(([range]) => `=ADFULLER(${range},,"c","aic")`, [SERIES]),
    );
  });

  it("reads the method, regression and autolag words in any case, and statsmodels' short PACF names", () => {
    assert.deepEqual(
      spilled(([range]) => `=PACF(${range},3,"YW")`, [SERIES]),
      spilled(([range]) => `=PACF(${range},3)`, [SERIES]),
    );
    assert.deepEqual(
      spilled(([range]) => `=PACF(${range},3,"ywm")`, [SERIES]),
      spilled(([range]) => `=PACF(${range},3,"YWMLE")`, [SERIES]),
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range},2,"CT","T-STAT")`, [SERIES]),
      spilled(([range]) => `=ADFULLER(${range},2,"ct","t-stat")`, [SERIES]),
    );
  });
});

describe("the argument rules", () => {
  it("answers #VALUE! for a blank or text in a series or an unknown word, and an error cell's error", () => {
    assert.deepEqual(
      spilled(([range]) => `=PACF(${range},1)`, [[1, "", 3, 4]]),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilled(
        ([x, y]) => `=CCF(${x},${y})`,
        [
          [1, 2, 3],
          [1, "x", 3],
        ],
      ),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range})`, [[1, "=1/0", 3]]),
      [["#DIV/0!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=PACF(${range},2,"burg")`, [SERIES]),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range},1,"t")`, [SERIES]),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range},1,"c","hqic")`, [SERIES]),
      [["#VALUE!"]],
    );
  });
});

describe("the argument rules", () => {
  it("answers #NUM! for lags that are not whole or out of range, and #N/A for CCF series of different lengths", () => {
    ["0", "-1", "1.5", "9"].forEach((lags) =>
      assert.deepEqual(
        spilled(([range]) => `=PACF(${range},${lags})`, [SERIES]),
        [["#NUM!"]],
        lags,
      ),
    );
    ["0", "1.5", "17"].forEach((lags) =>
      assert.deepEqual(
        spilled(([x, y]) => `=CCF(${x},${y},${lags})`, [SERIES, SERIES]),
        [["#NUM!"]],
        lags,
      ),
    );
    ["-1", "0.5", "7"].forEach((lags) =>
      assert.deepEqual(
        spilled(([range]) => `=ADFULLER(${range},${lags})`, [SERIES]),
        [["#NUM!"]],
        lags,
      ),
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range},5,"ctt")`, [SERIES]),
      [["#NUM!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range})`, [[1, 2, 3]]),
      [["#NUM!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=PACF(${range})`, [[1]]),
      [["#NUM!"]],
    );
    assert.deepEqual(
      spilled(([x, y]) => `=CCF(${x},${y})`, [SERIES, SERIES.slice(1)]),
      [["#N/A"]],
    );
  });
});

describe("the argument rules", () => {
  it("answers #DIV/0! for a series that never varies", () => {
    assert.deepEqual(
      spilled(([range]) => `=PACF(${range},1)`, [[2, 2, 2, 2]]),
      [["#DIV/0!"]],
    );
    assert.deepEqual(
      spilled(([x, y]) => `=CCF(${x},${y})`, [SERIES.slice(0, 4), [2, 2, 2, 2]]),
      [["#DIV/0!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range})`, [Array.from({ length: 12 }, () => 3)]),
      [["#DIV/0!"]],
    );
  });

  it("answers #NUM! for ADFULLER at a lag that leaves no residual degree of freedom, and an autolag search passes over that lag", () => {
    const series = [1, 3, 2, 5, 4, 8, 7, 10, 9, 12];
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range},4,"n","none")`, [series]),
      [["#NUM!"]],
    );
    ["aic", "bic", "t-stat"].forEach((autolag) => {
      const searched = spilled(([range]) => `=ADFULLER(${range},4,"n","${autolag}")`, [series]);
      const lag = searched[2]?.[1];
      assert.ok(typeof lag === "number" && lag <= 3, `${autolag} lag ${String(lag)}`);
      const fixed = spilled(([range]) => `=ADFULLER(${range},${lag},"n","none")`, [series]);
      close(searched[0]?.[1], typeof fixed[0]?.[1] === "number" ? fixed[0][1] : NaN, `${autolag} statistic`);
    });
  });

  it("checks ADFULLER's series for a constant before its length, as statsmodels does", () => {
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range})`, [[1, 1]]),
      [["#DIV/0!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range},5)`, [[4, 4, 4, 4, 4, 4]]),
      [["#DIV/0!"]],
    );
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range})`, [[1, 2]]),
      [["#NUM!"]],
    );
  });
});

describe("the argument rules", () => {
  it("answers #NUM! at a lag whose Yule-Walker system is singular, and at each lag after it", () => {
    const answers = partialAutocorrelation([1, -1, 1, -1, 1, -1], 3, "ywadjusted");
    assert.ok(Array.isArray(answers));
    assert.equal(String(answers[2]), "#NUM!");
    assert.equal(String(answers[3]), "#NUM!");
  });

  it("labels the ADF summary rows", () => {
    assert.deepEqual(
      spilled(([range]) => `=ADFULLER(${range})`, [SERIES]).map(([label]) => label),
      ["ADF statistic", "p-value", "Lags used", "Observations", "Critical value (1%)", "Critical value (5%)", "Critical value (10%)"],
    );
  });
});

// ---------------------------------------------------------------- generated series

const seed = Number(process.env["TS_DIAGNOSTICS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_SERIES = 60;
const SHORTEST = 8;
const LONGEST = 70;
const PROPERTY_TOLERANCE = 1e-7;
const YULE_WALKER_METHODS: PacfMethod[] = ["ywadjusted", "ywmle"];

/** An AR(1) series with a drift, the kind a sheet holds, of a random length. */
function generatedSeries(random: Random): number[] {
  const length = SHORTEST + Math.floor(random() * (LONGEST - SHORTEST));
  const phi = random() * 1.8 - 0.9;
  const drift = random() < 0.5 ? 0 : random();
  return Array.from({ length }).reduce<number[]>((values, _, t) => {
    values.push(drift * t + phi * (values.at(-1) ?? 0) + (random() - 0.5) * 10);
    return values;
  }, []);
}

/** x solving a·x = b, by Gaussian elimination with partial pivoting. */
function solve(matrix: number[][], vector: number[]): number[] {
  const rows = matrix.map((row, index) => [...row, vector[index] ?? 0]);
  rows.forEach((_, column) => {
    const pivot = rows
      .slice(column)
      .reduce((best, row, offset) => (Math.abs(row[column] ?? 0) > Math.abs(rows[best]?.[column] ?? 0) ? column + offset : best), column);
    [rows[column], rows[pivot]] = [rows[pivot] ?? [], rows[column] ?? []];
    rows.forEach((row, index) => {
      if (index === column) return;
      const factor = (row[column] ?? 0) / (rows[column]?.[column] ?? 1);
      rows[index] = row.map((value, place) => value - factor * (rows[column]?.[place] ?? 0));
    });
  });
  return rows.map((row, index) => (row.at(-1) ?? 0) / (row[index] ?? 1));
}

/** Least squares by the normal equations: the coefficients and the t of each. */
function leastSquares(ys: number[], columns: number[][]): { t: number[] } {
  const gram = columns.map((left) => columns.map((right) => left.reduce((sum, value, row) => sum + value * (right[row] ?? 0), 0)));
  const coefficients = solve(
    gram,
    columns.map((column) => column.reduce((sum, value, row) => sum + value * (ys[row] ?? 0), 0)),
  );
  const residuals = ys.map((y, row) => y - columns.reduce((sum, column, index) => sum + (coefficients[index] ?? 0) * (column[row] ?? 0), 0));
  const variance = residuals.reduce((sum, r) => sum + r * r, 0) / (ys.length - columns.length);
  const inverse = columns.map(
    (_, index) =>
      solve(
        gram,
        columns.map((__, place) => (place === index ? 1 : 0)),
      )[index] ?? 0,
  );
  return { t: coefficients.map((coefficient, index) => coefficient / Math.sqrt(variance * (inverse[index] ?? 0))) };
}

/** The Yule-Walker system of order k over the autocovariances, solved directly: its last coefficient. */
function yuleWalkerLast(values: number[], order: number, adjusted: boolean): number {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const d = values.map((v) => v - mean);
  const r = Array.from({ length: order + 1 }, (_, k) => d.slice(k).reduce((sum, v, t) => sum + v * (d[t] ?? 0), 0) / (adjusted ? d.length - k : d.length));
  const toeplitz = Array.from({ length: order }, (_, i) => Array.from({ length: order }, (__, j) => r[Math.abs(i - j)] ?? 0));
  return solve(toeplitz, r.slice(1)).at(-1) ?? 0;
}

const random = seededRandom(seed);
const series = Array.from({ length: GENERATED_SERIES }, () => generatedSeries(random));

describe(`generated series (seed ${seed})`, () => {
  it("PACF by Yule-Walker is the last coefficient of each order's system solved directly", () => {
    series.forEach((values) => {
      const lags = Math.floor(values.length / 2);
      YULE_WALKER_METHODS.forEach((method) => {
        const answers = partialAutocorrelation(values, lags, method);
        assert.ok(Array.isArray(answers), `seed ${seed}`);
        answers
          .slice(1)
          .forEach((value, index) =>
            close(value, yuleWalkerLast(values, index + 1, method === "ywadjusted"), `seed ${seed} ${method} lag ${index + 1}`, PROPERTY_TOLERANCE),
          );
      });
    });
  });

  it("PACF by OLS is the last lag's coefficient of xₜ on a constant and its lags, and at lag 1 the ywmle one is AUTOCORREL", () => {
    series.forEach((values) => {
      const answers = partialAutocorrelation(values, 3, "ols");
      assert.ok(Array.isArray(answers), `seed ${seed}`);
      [1, 2, 3].forEach((lag) => {
        const ys = values.slice(lag);
        const columns = [ys.map(() => 1), ...Array.from({ length: lag }, (_, j) => values.slice(lag - j - 1, values.length - j - 1))];
        const direct = solve(
          columns.map((left) => columns.map((right) => left.reduce((sum, v, row) => sum + v * (right[row] ?? 0), 0))),
          columns.map((column) => column.reduce((sum, v, row) => sum + v * (ys[row] ?? 0), 0)),
        );
        close(answers[lag], direct.at(-1) ?? 0, `seed ${seed} ols lag ${lag}`, PROPERTY_TOLERANCE);
      });
      const yw = partialAutocorrelation(values, 1, "ywmle");
      close(Array.isArray(yw) ? yw[1] : undefined, Number(autocorrelation(values, 1)), `seed ${seed} ywmle lag 1`, PROPERTY_TOLERANCE);
    });
  });

  it("CCF of a series with itself, not adjusted, is AUTOCORREL at every lag", () => {
    series.forEach((values) => {
      const answers = crossCorrelation(values, values, values.length, false);
      assert.ok(Array.isArray(answers), `seed ${seed}`);
      answers.forEach((value, lag) => close(value, Number(autocorrelation(values, lag)), `seed ${seed} lag ${lag}`, PROPERTY_TOLERANCE));
    });
  });
});

describe(`generated series (seed ${seed})`, () => {
  it("ADFULLER with a fixed lag is the t of the level in Δxᵢ on xᵢ, the lags and the trend terms; it ignores the scale, and with a constant the level", () => {
    series.forEach((values) => {
      REGRESSIONS.forEach((regression) => {
        const lags = Math.min(2, Math.floor(values.length / 2) - (regression === "n" ? 0 : regression.length) - 1);
        if (lags < 0) return;
        const summary = augmentedDickeyFuller(values, lags, regression, "none");
        assert.ok(Array.isArray(summary), `seed ${seed}`);
        const differences = values.slice(1).map((v, i) => v - (values[i] ?? 0));
        const ys = differences.slice(lags);
        const trend = ys.map((_, i) => i + 1);
        const terms = { n: [], c: [ys.map(() => 1)], ct: [ys.map(() => 1), trend], ctt: [ys.map(() => 1), trend, trend.map((t) => t * t)] }[regression];
        const lagged = Array.from({ length: lags }, (_, j) => differences.slice(lags - j - 1, differences.length - j - 1));
        const { t } = leastSquares(ys, [values.slice(lags, values.length - 1), ...lagged, ...terms]);
        close(summary[0]?.[1], t[0] ?? 0, `seed ${seed} ${regression}`, PROPERTY_TOLERANCE);
        const scaled = augmentedDickeyFuller(
          values.map((v) => v * 2 ** 600),
          lags,
          regression,
          "none",
        );
        assert.deepEqual(scaled, summary, `seed ${seed} ${regression} scaled`);
        if (regression === "n") return;
        const shifted = augmentedDickeyFuller(
          values.map((v) => v + 1000),
          lags,
          regression,
          "none",
        );
        close(Array.isArray(shifted) ? shifted[0]?.[1] : undefined, Number(summary[0]?.[1]), `seed ${seed} ${regression} shifted`, PROPERTY_TOLERANCE);
      });
    });
  });

  it("the MacKinnon p value never falls as the statistic rises, from 0 below the surface to 1 above it", () => {
    REGRESSIONS.forEach((regression) => {
      const statistics = Array.from({ length: 1000 }, (_, index) => -25 + index * 0.03);
      const probabilities = statistics.map((statistic) => mackinnonProbability(statistic, regression));
      assert.equal(probabilities[0], 0);
      probabilities.slice(1).forEach((p, index) => assert.ok(p >= (probabilities[index] ?? 0), `${regression} at ${statistics[index + 1]}`));
    });
  });
});
