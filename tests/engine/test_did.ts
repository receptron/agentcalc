// DID: refusals, layouts, and generated properties (row order; with no covariates the 2×2 estimate is the difference
// of the four cells' means, and an event study's treated:event_time=k is the same difference between period k and −1).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { didSummary } from "../../src/engine/functions/did-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, seededRandom, type Random } from "./seededRandom.ts";

const SEED = 20261224;
const TRIALS = 6;
const RELATIVE = 1e-9;
const ROWS = 48;

/** y, treated, post, cluster, event_time, covariate. */
type Row = [number, number, number, string, number, number];

/** A sample whose every treatment-period cell has rows: event times −2 to 1 cycle through the rows. */
function drawn(random: Random, rows = ROWS): Row[] {
  return Array.from({ length: rows }, (_, i) => {
    const treated = i % 2;
    const eventTime = (Math.floor(i / 2) % 4) - 2;
    const post = Number(eventTime >= 0);
    const x = random() * 4 - 2;
    return [1 + treated + post + 2 * treated * post + x + random(), treated, post, `g${i % 5}`, eventTime, x];
  });
}

const formula = (rest: string, rows = ROWS): string => `=DID(A1:A${rows},B1:B${rows},C1:C${rows}${rest})`;
const answerOf = (rows: readonly (readonly StoredCellValue[])[], text: string): CellValue[][] => spilledBeside(text, rows);
const valueAt = (table: CellValue[][], name: string): number => Number(table.find((row) => row[0] === name)?.[1]);
const close = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= RELATIVE * Math.max(1, Math.abs(expected));

/** The mean of y over the rows `keep` picks. */
function meanWhere(rows: readonly Row[], keep: (row: Row) => boolean): number {
  const ys = rows.filter(keep).map((row) => row[0]);
  return ys.reduce((sum, y) => sum + y, 0) / ys.length;
}

describe("DID's table", () => {
  const rows = drawn(seededRandom(SEED));
  it("lays out the coefficients, then the counts, clusters only when clustered", () => {
    const plain = answerOf(rows, formula(",F1:F48"));
    assert.deepEqual(plain[0], ["", "coef", "std err", "t", "P>|t|", "[0.025", "0.975]"]);
    assert.deepEqual(
      plain.map((row) => row[0]),
      ["", "const", "treated", "post", "treated:post", "x1", "No. Observations", "Df Residuals"],
    );
    const clustered = answerOf(rows, formula(",F1:F48,D1:D48"));
    assert.deepEqual(clustered.at(-1), ["No. Clusters", 5, "", "", "", "", ""]);
  });

  it("names the event study's periods, leaving −1 out", () => {
    const table = answerOf(rows, formula(",,,E1:E48"));
    assert.deepEqual(table.map((row) => row[0]).slice(1, 8), [
      "const",
      "treated",
      "event_time=-2",
      "event_time=0",
      "event_time=1",
      "treated:event_time=-2",
      "treated:event_time=0",
    ]);
  });

  it("reads the ranges in rows as in columns", () => {
    const columns = rows[0]?.map((_, c) => rows.map((row) => row[c] ?? "")) ?? [];
    assert.deepEqual(answerOf(columns, "=DID(A1:AV1,A2:AV2,A3:AV3,A6:AV6,A4:AV4)"), answerOf(rows, formula(",F1:F48,D1:D48")));
  });
});

describe("DID's refusals", () => {
  const rows = drawn(seededRandom(SEED + 1));
  const edited = (at: number, column: number, value: StoredCellValue): StoredCellValue[][] =>
    rows.map((row, i) => (i === at ? row.map((cell, c) => (c === column ? value : cell)) : [...row]));
  const cases: [string, StoredCellValue[][], string, string][] = [
    ["treated other than 0 and 1", edited(3, 1, 2), "", "#NUM!"],
    ["post other than 0 and 1", edited(3, 2, 0.5), "", "#NUM!"],
    ["post disagreeing with event_time", edited(3, 2, 1 - (rows[3]?.[2] ?? 0)), ",,,E1:E48", "#NUM!"],
    ["a relative period that is not whole", rows.map((row) => (row[4] === -2 ? [...row.slice(0, 4), -1.5, row[5]] : [...row])), ",,,E1:E48", "#NUM!"],
    ["text in y", edited(3, 0, "x"), "", "#VALUE!"],
    ["a blank covariate", edited(3, 5, ""), ",F1:F48", "#VALUE!"],
    ["a two-column treated", rows, "", "#VALUE!"],
    ["one cluster", rows.map((row) => [...row.slice(0, 3), "g", ...row.slice(4)]), ",,D1:D48", "#DIV/0!"],
  ];
  cases.forEach(([name, data, rest, error]) => {
    it(`${name} is ${error}`, () => {
      const text = name === "a two-column treated" ? "=DID(A1:A48,B1:C48,C1:C48)" : formula(rest);
      assert.deepEqual(answerOf(data, text), [[error]]);
    });
  });

  it("an empty treatment-period cell is #NUM!", () => {
    const noTreatedAfter = rows.filter((row) => !(row[1] === 1 && row[2] === 1));
    assert.deepEqual(answerOf(noTreatedAfter, formula("", noTreatedAfter.length)), [["#NUM!"]]);
  });

  it("a design with no more rows than columns is #NUM!", () => {
    const oneEach = [0, 1].flatMap((treated) => [0, 1].map((post) => [treated + 2 * post, treated, post]));
    assert.deepEqual(answerOf(oneEach, formula("", oneEach.length)), [["#NUM!"]]);
  });

  it("covariates or clusters of another height are #N/A", () => {
    assert.deepEqual(answerOf(rows, "=DID(A1:A48,B1:B48,C1:C48,F1:F47)"), [["#N/A"]]);
    assert.deepEqual(answerOf(rows, "=DID(A1:A48,B1:B48,C1:C48,,D1:D47)"), [["#N/A"]]);
  });
});

describe("DID's generated properties", () => {
  it("is the difference of the four cells' means without covariates", () =>
    forTrials(SEED + 2, TRIALS, (random) => {
      const rows = drawn(random);
      const cell = (t: number, p: number): number => meanWhere(rows, (row) => row[1] === t && row[2] === p);
      const expected = cell(1, 1) - cell(1, 0) - (cell(0, 1) - cell(0, 0));
      assert.ok(close(valueAt(answerOf(rows, formula("")), "treated:post"), expected));
    }));

  it("measures each period against −1 in an event study without covariates", () =>
    forTrials(SEED + 3, TRIALS, (random) => {
      const rows = drawn(random);
      const table = answerOf(rows, formula(",,,E1:E48"));
      const cell = (t: number, k: number): number => meanWhere(rows, (row) => row[1] === t && row[4] === k);
      [-2, 0, 1].forEach((k) => {
        const expected = cell(1, k) - cell(1, -1) - (cell(0, k) - cell(0, -1));
        assert.ok(close(valueAt(table, `treated:event_time=${k}`), expected), `period ${k}`);
      });
    }));

  it("does not depend on the rows' order", () =>
    forTrials(SEED + 4, TRIALS, (random) => {
      const rows = drawn(random);
      [",F1:F48,D1:D48", ",F1:F48,D1:D48,E1:E48"].forEach((rest) => {
        const [base, reversed] = [answerOf(rows, formula(rest)), answerOf(rows.toReversed(), formula(rest))];
        base.forEach((row, r) =>
          row.forEach((cell, c) =>
            assert.ok(typeof cell === "number" ? close(Number(reversed[r]?.[c]), cell) : reversed[r]?.[c] === cell, `${rest} ${r} ${c}`),
          ),
        );
      });
    }));
});

describe("DID's argument order and units", () => {
  const ys = [1, 3, 2, 5, 3, 6, 8, 9];
  const small = ys.map((_, i) => [ys[i] ?? 0, i % 2, Number(i >= ys.length / 2), `g${i % 4}`, Number(i >= ys.length / 2) - 1, 0]);
  const Y_UNIT_COLUMNS = [1, 2, 5, 6];
  const scaledBy = (factor: number): StoredCellValue[][] => small.map((row) => [Number(row[0]) * factor, ...row.slice(1)]);

  it("answers a cluster's error ahead of event_time's", () => {
    assert.deepEqual(answerOf(small, "=DID(A1:A8,B1:B8,C1:C8,,D1:D7,E1:F8)"), [["#N/A"]]);
    const oneCluster = small.map((row) => [...row.slice(0, 3), "g", ...row.slice(4)]);
    assert.deepEqual(answerOf(oneCluster, "=DID(A1:A8,B1:B8,C1:C8,,D1:D8,E1:E7)"), [["#DIV/0!"]]);
  });

  it("answers event_time's own read error with no cluster ahead of it", () => {
    assert.deepEqual(answerOf(small, "=DID(A1:A8,B1:B8,C1:C8,,,E1:F8)"), [["#VALUE!"]]);
    assert.deepEqual(answerOf(small, "=DID(A1:A8,B1:B8,C1:C8,,,E1:E7)"), [["#N/A"]]);
  });

  it("carries y's units into coef, std err and the interval alone, iid and clustered", () => {
    ["", ",,D1:D8"].forEach((rest) => {
      const base = answerOf(small, formula(rest, ys.length));
      [2 ** -600, 2 ** 600].forEach((factor) => {
        const expected = base.map((row, r) =>
          row.map((cell, c) => (r > 0 && r <= 4 && Y_UNIT_COLUMNS.includes(c) && typeof cell === "number" ? cell * factor : cell)),
        );
        assert.deepEqual(answerOf(scaledBy(factor), formula(rest, ys.length)), expected, `${rest} ${factor}`);
      });
    });
  });
});

describe("DID's offsets, covariate units and binary checks", () => {
  const ys = [1, 3, 2, 5, 3, 6, 8, 9];
  const xs = [1, 1, 0, 0, 0, 0, 0, 0];
  const rowsOf = (shift: number, xScale: number): StoredCellValue[][] =>
    ys.map((y, i) => [y + shift, i % 2, Number(i >= ys.length / 2), `g${i % 4}`, 0, (xs[i] ?? 0) * xScale]);
  const COEFFICIENT_ROWS = 4;

  it("moves only the constant's estimate and interval for a common offset of y, iid and clustered", () => {
    ["", ",,D1:D8"].forEach((rest) => {
      const [base, shifted] = [rowsOf(0, 1), rowsOf(2 ** 52, 1)].map((rows) => answerOf(rows, formula(rest, ys.length)));
      assert.deepEqual(shifted?.slice(2, COEFFICIENT_ROWS + 1), base?.slice(2, COEFFICIENT_ROWS + 1), rest);
      assert.deepEqual(shifted?.[1]?.[2], base?.[1]?.[2], rest);
    });
  });

  it("carries a covariate's units into its own coefficient alone", () => {
    const base = answerOf(rowsOf(0, 1), formula(",F1:F8", ys.length));
    [2 ** -520, 2 ** 520].forEach((factor) => {
      const expected = base.map((row, r) =>
        row.map((cell, c) => (r === COEFFICIENT_ROWS + 1 && [1, 2, 5, 6].includes(c) && typeof cell === "number" ? cell / factor : cell)),
      );
      assert.deepEqual(answerOf(rowsOf(0, factor), formula(",F1:F8", ys.length)), expected, String(factor));
    });
  });

  it("answers a treated value other than 0 or 1 ahead of a later argument's error", () => {
    const rows = rowsOf(0, 1).map((row, i) => (i === 0 ? [row[0] ?? 0, 2, ...row.slice(2)] : row));
    assert.deepEqual(answerOf(rows, "=DID(A1:A8,B1:B8,C1:C7)"), [["#NUM!"]]);
    assert.deepEqual(answerOf(rows, "=DID(A1:A8,B1:B8,C1:C8,F1:F7)"), [["#NUM!"]]);
  });

  it("refuses an event study too large to lay out before building its design", () => {
    const [rows, periods] = [20000, 4000];
    const built = (): never => {
      throw new Error("the design was built");
    };
    const eventTimes = Object.assign(
      Array.from({ length: rows }, (_, i) => (i % periods) - 1),
      { map: built },
    );
    const data = {
      ys: Array.from({ length: rows }, (_, i) => i % 7),
      treated: Array.from({ length: rows }, (_, i) => Math.floor(i / periods) % 2),
      post: Array.from({ length: rows }, (_, i) => Number((i % periods) - 1 >= 0)),
      covariates: [],
      names: [],
      eventTimes,
    };
    assert.equal(didSummary(data, { kind: "unadjusted" }), NUM_ERROR);
  });
});

describe("DID's row order and extremes", () => {
  const EIGHT = 8;
  const treatedAt = (i: number): number => i % 2;
  const postAt = (i: number): number => Number(i >= EIGHT / 2);
  const rowsOf = (ys: readonly number[], xs: readonly number[] = []): StoredCellValue[][] => ys.map((y, i) => [y, treatedAt(i), postAt(i), xs[i] ?? 0]);
  const reversed = (rows: StoredCellValue[][]): StoredCellValue[][] => [...rows].reverse();
  const SLOPE_ROWS = [2, 3, 4, 5];
  const slopeErrors = (table: CellValue[][]): number[] =>
    SLOPE_ROWS.map((row) => {
      const error = table[row]?.[2];
      assert.ok(typeof error === "number" && Number.isFinite(error), `row ${row}: ${String(error)}`);
      return Number(error);
    });
  const ERROR_COLUMN = 2;

  it("answers a treated shift too large for y's last place the same in either row order", () => {
    const base = [1, 1, 1, 1, 1, 2, 1, 3];
    const shifted = base.map((y, i) => y + 2 ** 52 * treatedAt(i));
    const expected = answerOf(rowsOf(base), formula("", EIGHT))[4]?.[ERROR_COLUMN];
    [rowsOf(shifted), reversed(rowsOf(shifted))].forEach((rows) => assert.equal(answerOf(rows, formula("", EIGHT))[4]?.[ERROR_COLUMN], expected));
  });

  it("gives a covariate's offset no say in the slopes' standard errors, in either row order", () => {
    const xs = [1, 3, 2, 5, 3, 6, 8, 9];
    const ys = xs.map((x, i) => x + ([1, 3, 4, 2, 2, 1, 4, 3][i] ?? 0) / 2 ** 20);
    const expected = slopeErrors(answerOf(rowsOf(ys, xs), formula(",D1:D8", EIGHT)));
    const offset = rowsOf(
      ys,
      xs.map((x) => x + 2 ** 40),
    );
    [offset, reversed(offset)].forEach((rows) => {
      slopeErrors(answerOf(rows, formula(",D1:D8", EIGHT))).forEach((error, k) => assert.ok(close(error, expected[k] ?? Number.NaN), `${k}: ${error}`));
    });
  });

  it("restores a constant near the largest double and refuses the contrast past it, in either row order", () => {
    const ys = Array.from({ length: EIGHT }, (_, i) => (treatedAt(i) === 1 ? 1e308 : -1e308));
    const expected = [
      ["const", -1e308, 0, "#NUM!", "#NUM!", -1e308, -1e308],
      ["treated", "#NUM!", 0, "#NUM!", "#NUM!", "#NUM!", "#NUM!"],
      ["post", 0, 0, "#NUM!", "#NUM!", 0, 0],
      ["treated:post", 0, 0, "#NUM!", "#NUM!", 0, 0],
    ];
    [rowsOf(ys), reversed(rowsOf(ys))].forEach((rows) => assert.deepEqual(answerOf(rows, formula("", EIGHT)).slice(1, 5), expected));
  });

  it("keeps the constant's t and p when y is scaled into the subnormals", () => {
    const ys = [1, 3, 2, 5, 3, 6, 8, 9];
    const tested = (table: CellValue[][]): CellValue[] => table[1]?.slice(3, 5) ?? [];
    const expected = tested(answerOf(rowsOf(ys), formula("", EIGHT)));
    assert.deepEqual(tested(answerOf(rowsOf(ys.map((y) => y * Number.MIN_VALUE)), formula("", EIGHT))), expected);
  });

  it("reads cluster labels that differ only in case as one cluster, as PANELOLS reads its groups", () => {
    const rows = rowsOf([1, 3, 2, 5, 3, 6, 8, 9]).map((row, i) => [...row.slice(0, 3), "aaAAaaAA"[i] ?? ""]);
    assert.deepEqual(answerOf(rows, "=DID(A1:A8,B1:B8,C1:C8,,D1:D8)"), [["#DIV/0!"]]);
  });

  it("answers a post value other than 0 or 1 ahead of a later argument's error", () => {
    const rows = rowsOf([1, 3, 2, 5, 3, 6, 8, 9]).map((row, i) => (i === 0 ? [row[0] ?? 0, row[1] ?? 0, 2, row[3] ?? 0] : row));
    assert.deepEqual(answerOf(rows, "=DID(A1:A8,B1:B8,C1:C8,D1:D7)"), [["#NUM!"]]);
  });
});
