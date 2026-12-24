// FORECAST.ETS and its family over a reference reaching past the sheet read only its stored cells: a huge, mostly
// blank reference answers as the block holding the data does, at once, rather than being laid out. Then the series
// reader both ways: cells kept at their places read as the same cells laid out, over generated lists that print their
// seed; rerun them with ETS_SPARSE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import type { SparseCells } from "../../src/engine/sparseCells.ts";
import { cellsError, prepareSeries } from "../../src/engine/functions/etsSeries.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { AT_ONCE, sheet, type Rows } from "./rawCellSheets.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

/** Times in A, values in B. */
const SERIES: Rows = [
  [1, 10],
  [2, 12],
  [3, 14],
  [4, 13],
  [5, 17],
  [6, 16],
  [7, 19],
];
const HUGE = "1048576";
const WIDE = "XFD262144";

/** Each formula's answer on a workbook with an empty sheet S, the series on T and the error rows on U. */
function answers(formulas: readonly string[], errorRows: Rows = []): CellValue[] {
  const workbook = [
    sheet("S", []),
    sheet("T", SERIES),
    sheet("U", errorRows),
    sheet(
      "F",
      formulas.map((formula) => [formula]),
    ),
  ];
  const calculated = new SpreadsheetEngine().calculateWorkbook(workbook).at(-1)?.data ?? [];
  return formulas.map((_, row) => calculated[row]?.[0] ?? "");
}

describe("FORECAST.ETS's family over a reference reaching past the sheet", () => {
  it("answers a huge blank reference as a small blank block does", AT_ONCE, () => {
    const calls = ["FORECAST.ETS.SEASONALITY(#,#)", "FORECAST.ETS(1,#,#)", "FORECAST.ETS.CONFINT(1,#,#)", "FORECAST.ETS.STAT(#,#,1)"];
    const huge = answers(calls.map((call) => `=${call.replaceAll("#", `S!A1:${WIDE}`)}`));
    const small = answers(calls.map((call) => `=${call.replaceAll("#", "S!A1:B5")}`));
    assert.deepEqual(huge, small);
    assert.deepEqual(
      huge,
      calls.map(() => DIV_ZERO_ERROR.code),
    );
  });

  it("answers a reference down the whole sheet as the block holding the series does", AT_ONCE, () => {
    const calls = [
      "FORECAST.ETS(8,#B,#A)",
      "FORECAST.ETS.CONFINT(8,#B,#A)",
      "FORECAST.ETS.SEASONALITY(#B,#A)",
      "FORECAST.ETS.STAT(#B,#A,8)",
      "FORECAST.ETS.STAT(#B,#A,7)",
    ];
    const huge = answers(calls.map((call) => `=${call.replaceAll("#B", `T!B1:B${HUGE}`).replaceAll("#A", `T!A1:A${HUGE}`)}`));
    const bounded = answers(calls.map((call) => `=${call.replaceAll("#B", "T!B1:B7").replaceAll("#A", "T!A1:A7")}`));
    assert.deepEqual(huge, bounded);
    huge.forEach((answer) => assert.equal(typeof answer, "number"));
  });

  it("answers #N/A for references of different sizes, one of them past the sheet, ahead of an error cell or option", AT_ONCE, () => {
    const withError: Rows = [
      [1, 2],
      [2, 3],
      [3, "=1/0"],
    ];
    const formulas = [`=FORECAST.ETS(8,T!B1:B${HUGE},T!A1:A7)`, `=FORECAST.ETS.STAT(T!B1:B7,T!A1:A${HUGE},1/0)`, `=FORECAST.ETS(8,U!B1:B${HUGE},U!A1:A2)`];
    assert.deepEqual(
      answers(formulas, withError),
      formulas.map(() => NA_ERROR.code),
    );
  });

  it("answers the first error by place, the value ahead of the time at one place", AT_ONCE, () => {
    const formula = `=FORECAST.ETS.SEASONALITY(U!B1:B${HUGE},U!A1:A${HUGE})`;
    const timeFirst: Rows = [
      [1, 2],
      ["=1/0", 3],
      [3, "=SQRT(-1)"],
    ];
    const samePlace: Rows = [
      [1, 2],
      ["=1/0", "=SQRT(-1)"],
    ];
    assert.deepEqual(answers([formula], timeFirst), [DIV_ZERO_ERROR.code]);
    assert.deepEqual(answers([formula], samePlace), [NUM_ERROR.code]);
  });
});

const SEED = Number(process.env["ETS_SPARSE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 3000;
const LONGEST = 14;
const KEPT_BLANK_SHARE = 0.3;
const CELLS: readonly CellValue[] = ["", "", "", 1, 2, 3, 5, 7, 10, 2.5, "x", true, NA_ERROR, DIV_ZERO_ERROR, VALUE_ERROR];
const TIMES = 20;
const WHOLE_TIME_SHARE = 0.7;

/** `cells` kept at their places: every cell that is not blank, and some blank ones. */
function kept(cells: readonly CellValue[], random: Random): SparseCells {
  const places = cells.flatMap((cell, place) => (cell !== "" || random() < KEPT_BLANK_SHARE ? [place] : []));
  return { size: cells.length, places, values: places.map((place) => cells[place] ?? "") };
}

/** A list of `length` cells, a time list mostly whole numbers. */
const generatedCells = (random: Random, length: number, times: boolean): CellValue[] =>
  Array.from({ length }, () => (times && random() < WHOLE_TIME_SHARE ? Math.floor(random() * TIMES) : pick(random, CELLS)));

describe(`the ETS series reader over cells kept at their places (seed ${SEED})`, () => {
  it("reads them as the same cells laid out", () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const length = 1 + Math.floor(random() * LONGEST);
      const values = generatedCells(random, length, false);
      const times = generatedCells(random, random() < 0.1 ? length + 1 : length, true);
      const [completion, aggregation] = [Math.floor(random() * 2), 1 + Math.floor(random() * 7)];
      const where = `seed ${SEED}: ${JSON.stringify({ values, times, completion, aggregation })}`;
      const [keptValues, keptTimes] = [kept(values, random), kept(times, random)];
      assert.deepEqual(prepareSeries(keptValues, keptTimes, completion, aggregation), prepareSeries(values, times, completion, aggregation), where);
      assert.deepEqual(cellsError(keptValues, keptTimes), cellsError(values, times), where);
    });
  });
});
