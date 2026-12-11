// GRANGER.TEST and KPSS.TEST: the issue's examples (statsmodels 0.15.0), the argument rules both ways,
// and generated series against properties the tests must hold. statsmodels' own answers over
// generated series are checked in test_timeSeriesDiagnostics.ts. Generated cases print their seed;
// rerun one with GRANGER_KPSS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { asWritten } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { grangerCausality } from "../../src/engine/functions/granger-math.ts";
import { kpssTest, type KpssRegression } from "../../src/engine/functions/kpss-math.ts";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const ISSUE_TOLERANCE = 1e-12;
const PROPERTY_TOLERANCE = 1e-9;
// Where the cells' own rounding, not the method, limits the digits both statsmodels and the engine get.
const CELL_ROUNDING_TOLERANCE = 1e-6;

const answer = (formula: string, rows: StoredCellValue[][] = [[""]]): CellValue[][] => asWritten(spilledBeside(formula, rows));
const one = (formula: string, rows?: StoredCellValue[][]): CellValue => answer(formula, rows)[0]?.[0] ?? "";
const close = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(Math.abs(expected), Number.MIN_VALUE);
const assertClose = (actual: CellValue | undefined, expected: number, label: string, tolerance = ISSUE_TOLERANCE): void =>
  assert.ok(close(actual, expected, tolerance), `${label}: ${String(actual)} vs ${expected}`);

const X = "{1.62;-0.61;-0.53;-1.07;0.87;-2.3;1.74;-0.76;0.32;-0.25;1.46;-2.06;-0.32;-0.38;1.13;-1.1;-0.17;-0.88;0.04;0.58;-1.1;1.14;0.9;0.5}";
const Y = "{0.45;1.18;0.04;-0.87;-1.42;0.26;-2.06;0.16;-0.87;-0.6;-0.84;0.74;-1.84;-1.06;0;1.27;-0.35;-0.75;-1.45;0.16;0.57;-0.92;0.55;2.04}";
const SERIES = "{10;11;14;13;15;18;17;19;16;15;17;18;20;19;17;16;18;19;21;20}";

describe("the issue's examples (statsmodels 0.15.0)", () => {
  it("tests x → y and y → x by lag, the series tested for being caused first", () => {
    const xToY = answer(`=GRANGER.TEST(${Y}, ${X}, 2)`);
    assert.deepEqual(xToY[0], ["Lag", "F", "P-value", "df den", "df num", "Chi-square", "Chi-square P-value"]);
    [
      [1, 105.02562127120356, 2.0915670396853935e-9, 20, 1, 120.7794644618841, 4.270628869816691e-28],
      [2, 53.9610120468568, 4.338945809204168e-8, 17, 2],
    ].forEach((row, lag) => row.forEach((value, column) => assertClose(xToY[lag + 1]?.[column], value, `x → y lag ${lag + 1} [${column}]`)));
    const yToX = answer(`=GRANGER.TEST(${X}, ${Y}, 2)`);
    assertClose(yToX[1]?.[1], 0.29621382591986595, "y → x lag 1 F");
    assertClose(yToX[1]?.[2], 0.5922825411870069, "y → x lag 1 p");
    assertClose(yToX[2]?.[1], 0.9430566067213237, "y → x lag 2 F");
    assertClose(yToX[2]?.[2], 0.4088874936791097, "y → x lag 2 p");
  });

  it('answers KPSS with "c" and "ct"', () => {
    const level = answer(`=KPSS.TEST(${SERIES})`);
    const trend = answer(`=KPSS.TEST(${SERIES}, "ct")`);
    const expected: [CellValue[][], number[]][] = [
      [level, [0.5980581744942924, 0.022812893227791595, 2, 0.347, 0.463, 0.574, 0.739]],
      [trend, [0.1260894445007954, 0.08687139907260111, 1, 0.119, 0.146, 0.176, 0.216]],
    ];
    expected.forEach(([table, values]) => values.forEach((value, row) => assertClose(table[row]?.[1], value, `${String(table[row]?.[0])}`)));
    assert.deepEqual(
      level.map((row) => row[0]),
      ["KPSS statistic", "p-value", "Lags used", "Critical value (10%)", "Critical value (5%)", "Critical value (2.5%)", "Critical value (1%)"],
    );
  });
});

describe("the arguments of GRANGER.TEST and KPSS.TEST", () => {
  it("refuses a maxlag that is no whole number from 1, or too long for the series", () => {
    ["0", "-1", "1.5"].forEach((lag) => assert.equal(one(`=GRANGER.TEST(${Y}, ${X}, ${lag})`), "#NUM!", lag));
    assert.equal(one(`=GRANGER.TEST(${Y}, ${X}, 8)`), "#NUM!");
    assert.equal(answer(`=GRANGER.TEST(${Y}, ${X}, 7)`).length, 8);
    assert.equal(one(`=GRANGER.TEST(${Y}, ${X}, "two")`), "#VALUE!");
    assert.equal(one(`=GRANGER.TEST(${Y}, ${X})`), "#ERROR!");
  });

  it("refuses lagged columns that cannot be told apart, as ADFULLER does", () => {
    assert.equal(one(`=GRANGER.TEST(${Y}, ${Y}, 1)`), "#NUM!");
    const rising = Array.from({ length: 20 }, (_, i) => i * i + 0.3 * i);
    const nudged = rising.map((value, i) => value + (-1) ** i * 1e-9);
    assert.equal(one(`=GRANGER.TEST({${rising.join(";")}}, {${nudged.join(";")}}, 1)`), "#NUM!");
  });

  it("pairs the series and reads them as ADFULLER does", () => {
    assert.equal(one("=GRANGER.TEST({1;2;3;4;5;6;7}, {1;2;3;4;5;6}, 1)"), "#N/A");
    assert.equal(one('=GRANGER.TEST({1;2;"a";4;5;6}, {1;2;3;4;5;6}, 1)'), "#VALUE!");
    assert.equal(one("=GRANGER.TEST({1;2;#N/A;4;5;6}, {1;2;3;4;5;6}, 1)"), "#N/A");
    assert.equal(one("=KPSS.TEST(A1:A3)", [[1], [""], [3]]), "#VALUE!");
    assert.deepEqual(answer("=KPSS.TEST({10,11,14,13,15,18,17,19,16,15,17,18,20,19,17,16,18,19,21,20})"), answer(`=KPSS.TEST(${SERIES})`));
  });

  it("answers #DIV/0! where statsmodels cannot compute the test", () => {
    assert.equal(one(`=GRANGER.TEST(${Y}, {2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2;2}, 1)`), "#DIV/0!");
    assert.equal(one("=GRANGER.TEST({1;2;3;4;5;6;7;8}, {5;1;4;2;8;3;6;7}, 1)"), "#DIV/0!");
    assert.equal(one("=KPSS.TEST({3;3;3;3})"), "#DIV/0!");
    assert.equal(one('=KPSS.TEST({1;2;3;4;5}, "ct", 1)'), "#DIV/0!");
    // A residual far above the fit's own rounding is no straight line: statsmodels 0.15.0 answers
    // 0.029999997263301294, the cells' own rounding limiting both answers' digits.
    const zigzag = "{0.99999999;2.00000001;2.99999999;4.00000001;4.99999999;6.00000001;6.99999999;8.00000001;8.99999999;10.00000001}";
    assertClose(answer(`=KPSS.TEST(${zigzag}, "ct", 0)`)[0]?.[1], 0.029999997263301294, "zigzag", CELL_ROUNDING_TOLERANCE);
  });

  it("reads regression and nlags as statsmodels does", () => {
    assert.equal(one(`=KPSS.TEST(${SERIES}, "ctt")`), "#VALUE!");
    assert.equal(one(`=KPSS.TEST(${SERIES}, "c", "aic")`), "#VALUE!");
    assert.equal(one(`=KPSS.TEST(${SERIES}, "c", TRUE)`), "#VALUE!");
    ["-1", "2.5", "20"].forEach((lags) => assert.equal(one(`=KPSS.TEST(${SERIES}, "c", ${lags})`), "#NUM!", lags));
    assert.deepEqual(answer(`=KPSS.TEST(${SERIES}, "C", "AUTO")`), answer(`=KPSS.TEST(${SERIES})`));
    assert.equal(answer(`=KPSS.TEST(${SERIES}, "c", "legacy")`)[2]?.[1], 9);
    const line = answer(`=KPSS.TEST({${Array.from({ length: 30 }, (_, i) => i + 1).join(";")}}, "c", "auto")`);
    assert.deepEqual(line.slice(0, 3), [
      ["KPSS statistic", 0.8577681058127098],
      ["p-value (actual is smaller)", 0.01],
      ["Lags used", 3],
    ]);
    assert.equal(answer(`=KPSS.TEST(${SERIES}, , 19)`)[2]?.[1], 19);
  });

  it("labels a p-value statsmodels clipped at the table's ends", () => {
    assert.deepEqual(answer(`=KPSS.TEST(${SERIES}, "c", 0)`)[1], ["p-value (actual is smaller)", 0.01]);
    const noise = "{1;-1;1;-1;1;-1;1;-1;1;-1}";
    assert.deepEqual(answer(`=KPSS.TEST(${noise})`)[1], ["p-value (actual is greater)", 0.1]);
  });
});

const SEED = Number(process.env["GRANGER_KPSS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 120;
const SHORTEST = 12;
const LONGEST = 80;
const LARGE_SCALE = 2 ** 700;
const F_COLUMN = 1;
const CHI_SQUARE_COLUMN = 5;
// The ratio of the two SSRs comes through the shift's rounding with only its last few digits changed.
const SSR_RATIO_TOLERANCE = 1e-12;

const gauss = (random: Random): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/** A series of one of the kinds the issue names: AR(1), a random walk or white noise. */
function generatedSeries(random: Random, length: number): number[] {
  const kind = Math.floor(random() * 3);
  const phi = kind === 0 ? random() * 1.6 - 0.8 : 1;
  return Array.from({ length }).reduce<number[]>((values) => {
    values.push(kind === 2 ? gauss(random) : phi * (values.at(-1) ?? 0) + gauss(random));
    return values;
  }, []);
}

/** A cell as the moved table must keep it. F and chi-square are multiples of (restricted SSR − SSR) / SSR,
 *  a difference that keeps only the digits the lags explain: compare the ratio of the two SSRs instead,
 *  to SSR_RATIO_TOLERANCE. */
function comparable(row: readonly CellValue[], column: number, rows: number): CellValue | undefined {
  const [lag = 0, f = 0, , den = 1, , chiSquare = 0] = row.map(Number);
  if (column === F_COLUMN) return 1 + (f * lag) / den;
  if (column === CHI_SQUARE_COLUMN) return 1 + chiSquare / rows;
  return row[column];
}

const valuesOf = (table: CellValue[][] | SpreadsheetError): CellValue[][] => (isSpreadsheetErrorValue(table) ? [[table.code]] : table);

describe(`GRANGER.TEST and KPSS.TEST over generated series (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const cases = Array.from({ length: GENERATED }, () => {
    const length = SHORTEST + Math.floor(random() * (LONGEST - SHORTEST));
    const x = generatedSeries(random, length);
    return { x, y: x.map((_, t) => 0.5 * (x[t - 1] ?? 0) + gauss(random)), lags: 1 + Math.floor(random() * 3) };
  });

  it("gives chi-square as rows·lags·F / df den, and is unchanged by scaling and shifting either series", () => {
    cases.forEach(({ x, y, lags }) => {
      const table = valuesOf(grangerCausality(y, x, lags));
      const moved = valuesOf(
        grangerCausality(
          y.map((value) => (value + 3) * LARGE_SCALE),
          x.map((value) => (value - 7) / LARGE_SCALE),
          lags,
        ),
      );
      table.slice(1).forEach((row, at) => {
        const [lag = 0, f = 0, , den = 1, , chiSquare = 0] = row.map(Number);
        const rows = x.length - lag;
        assert.ok(close(chiSquare, (rows * lag * f) / den, PROPERTY_TOLERANCE), JSON.stringify({ x, y, row }));
        row.forEach((_, column) => {
          const tolerance = column === F_COLUMN || column === CHI_SQUARE_COLUMN ? SSR_RATIO_TOLERANCE : PROPERTY_TOLERANCE;
          assert.ok(close(comparable(moved[at + 1] ?? [], column, rows), Number(comparable(row, column, rows)), tolerance), `[${at}, ${column}]`);
        });
      });
    });
  });

  it("keeps KPSS's statistic under scaling and shifting, its p within 0.01..0.1 and falling as it rises", () => {
    cases.forEach(({ x }) =>
      (["c", "ct"] as KpssRegression[]).forEach((regression) => {
        const table = valuesOf(kpssTest(x, regression, "auto"));
        const moved = valuesOf(
          kpssTest(
            x.map((value) => (value - 5) * LARGE_SCALE),
            regression,
            "auto",
          ),
        );
        const [statistic, p] = [Number(table[0]?.[1]), Number(table[1]?.[1])];
        assert.ok(close(moved[0]?.[1], statistic, PROPERTY_TOLERANCE), JSON.stringify({ x, regression }));
        assert.ok(p >= 0.01 && p <= 0.1);
        const other = valuesOf(kpssTest(x, regression, 0));
        assert.ok((Number(other[0]?.[1]) - statistic) * (Number(other[1]?.[1]) - p) <= 0, JSON.stringify({ x, regression }));
      }),
    );
  });
});
