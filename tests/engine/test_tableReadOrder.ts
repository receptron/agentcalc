// Which fails first, a data table or the one-value arguments beside it: the pure rule, Excel's recorded
// answers (tests/engine/fixtures/scalars-before-referenced-data-excel.json), and a generated property over
// LARGE … FORECAST.ETS.STAT. Generated cases print their seed; rerun one with TABLE_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inReadOrder, readsTableFirst } from "../../src/engine/functions/tableReadOrder.ts";
import { NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { valuesOf } from "./formulaColumns.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("readsTableFirst", () => {
  it("reads a table written as a value first", () => {
    ["1/0", '"x"', "NA()", "{1;2;3}", "A1:A3*1", "(A1,B1)", 'INDIRECT("A1")', "7", "TRUE", "", "1+Data!A1"].forEach((text) =>
      assert.equal(readsTableFirst(text), true, text),
    );
  });

  it("reads a reference after the one-value arguments", () => {
    ["A1", "$A$1", "A1:B7", "$A$1:$A$10", "A:A", "1:3", "Data!A1:A9", "'My Sheet'!B2", " A1:A3 "].forEach((text) =>
      assert.equal(readsTableFirst(text), false, text),
    );
  });
});

describe("inReadOrder", () => {
  /** Two reads answering `table` and `scalars`, noting in `calls` which ran. */
  const reads = (table: number[] | SpreadsheetError, scalars: number | SpreadsheetError) => {
    const calls: string[] = [];
    const readTable = (): number[] | SpreadsheetError => {
      calls.push("table");
      return table;
    };
    const readScalars = (): number | SpreadsheetError => {
      calls.push("scalars");
      return scalars;
    };
    return { calls, readTable, readScalars };
  };

  it("answers both reads when neither fails, in either order", () => {
    [true, false].forEach((tableFirst) => {
      const { calls, readTable, readScalars } = reads([1, 2], 3);
      assert.deepEqual(inReadOrder(tableFirst, readTable, readScalars), [[1, 2], 3]);
      assert.deepEqual(calls, tableFirst ? ["table", "scalars"] : ["scalars", "table"]);
    });
  });

  it("answers the table's failure when the table is read first, without reading the rest", () => {
    const { calls, readTable, readScalars } = reads(NA_ERROR, VALUE_ERROR);
    assert.equal(inReadOrder(true, readTable, readScalars), NA_ERROR);
    assert.deepEqual(calls, ["table"]);
  });

  it("answers the one-value arguments' failure when they are read first", () => {
    const { calls, readTable, readScalars } = reads(NA_ERROR, VALUE_ERROR);
    assert.equal(inReadOrder(false, readTable, readScalars), VALUE_ERROR);
    assert.deepEqual(calls, ["scalars"]);
  });

  it("answers the later read's failure when the first succeeds", () => {
    assert.equal(
      inReadOrder(
        true,
        () => [1],
        () => NUM_ERROR,
      ),
      NUM_ERROR,
    );
    assert.equal(
      inReadOrder(
        false,
        () => NA_ERROR,
        () => 1,
      ),
      NA_ERROR,
    );
  });
});

describe("a failing one-value argument beside a failing data table, against Excel's recorded answers", () => {
  recordedCases("scalars-before-referenced-data-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const NUMBERS = [3, 8, 1, 9, 4, 7, 2, 6];
const TIMELINE = [1, 2, 3, 4, 5, 6, 7, 8];
/** Column C: one failing value per cell. */
const FAILING_CELLS = ["=NA()", "=1/0", "=SQRT(-1)", "x"];
/** Column D: numbers with an error cell; column E: a timeline with one. */
const NUMBERS_WITH_ERROR = ["3", "8", "=1/0", "9", "4", "7", "2", "6"];
const TIMELINE_WITH_ERROR = ["1", "2", "3", "4", "=NA()", "6", "7", "8"];

/** A failing one-value argument and the error it answers. */
const FAILING_SCALARS: readonly (readonly [string, string])[] = [
  ["C1", "#N/A"],
  ["C2", "#DIV/0!"],
  ["C3", "#NUM!"],
  ["C4", "#VALUE!"],
  ["NA()", "#N/A"],
  ["1/0", "#DIV/0!"],
  ["SQRT(-1)", "#NUM!"],
  ['"x"', "#VALUE!"],
];
/** A data table written as a value that fails, and its error. */
const WRITTEN_FAILING_DATA: readonly (readonly [string, string])[] = [
  ["NA()", "#N/A"],
  ["1/0", "#DIV/0!"],
  ["SQRT(-1)", "#NUM!"],
];

interface Call {
  args: readonly string[];
  /** Each data table's place and the references holding an error that may stand there. */
  tables: readonly (readonly [number, readonly string[]])[];
}

const ONE_TABLE: Call["tables"] = [[0, ["C1", "C2", "C3", "D1:D8"]]];
const CALLS: Readonly<Record<string, Call>> = {
  LARGE: { args: ["A1:A8", "2"], tables: ONE_TABLE },
  SMALL: { args: ["A1:A8", "2"], tables: ONE_TABLE },
  PERCENTILE: { args: ["A1:A8", "0.5"], tables: ONE_TABLE },
  "PERCENTILE.INC": { args: ["A1:A8", "0.5"], tables: ONE_TABLE },
  "PERCENTILE.EXC": { args: ["A1:A8", "0.5"], tables: ONE_TABLE },
  QUARTILE: { args: ["A1:A8", "1"], tables: ONE_TABLE },
  "QUARTILE.INC": { args: ["A1:A8", "1"], tables: ONE_TABLE },
  "QUARTILE.EXC": { args: ["A1:A8", "1"], tables: ONE_TABLE },
  TRIMMEAN: { args: ["A1:A8", "0.2"], tables: ONE_TABLE },
  "PERCENTRANK.EXC": { args: ["A1:A8", "3", "2"], tables: ONE_TABLE },
  "Z.TEST": { args: ["A1:A8", "3", "1"], tables: ONE_TABLE },
  ZTEST: { args: ["A1:A8", "3", "1"], tables: ONE_TABLE },
  "FORECAST.ETS.STAT": {
    args: ["A1:A8", "B1:B8", "1", "1", "1", "1"],
    tables: [
      [0, ["D1:D8"]],
      [1, ["E1:E8"]],
    ],
  },
};

// Z.TEST reads a calculation written in place of its data as no data (#N/A), whatever it answers.
const READING_WRITTEN_ERRORS = Object.keys(CALLS).filter((name) => !name.includes("ZTEST") && name !== "Z.TEST");
const CASES = 200;
const baseSeed = Number(process.env.TABLE_ORDER_SEED ?? Date.now() % 1_000_000);
const COLUMNS = [NUMBERS, TIMELINE, FAILING_CELLS, NUMBERS_WITH_ERROR, TIMELINE_WITH_ERROR];

/** A call of `name` with a failing one-value argument in a place no table takes, and the error it answers. */
function withFailingScalar(random: () => number, name: string): { args: string[]; call: Call; scalarCode: string } {
  const call = CALLS[name] ?? { args: [], tables: [] };
  const args = [...call.args];
  const tablePlaces = call.tables.map(([place]) => place);
  const scalarPlace = pick(
    random,
    args.map((_, place) => place).filter((place) => !tablePlaces.includes(place)),
  );
  const [scalar, scalarCode] = pick(random, FAILING_SCALARS);
  args[scalarPlace] = scalar;
  return { args, call, scalarCode };
}

/** A call with an error in one referenced data table and a failing one-value argument: the formula and the
 *  argument's error. */
function referencedTableCall(random: () => number): [string, string] {
  const name = pick(random, Object.keys(CALLS));
  const { args, call, scalarCode } = withFailingScalar(random, name);
  const [place, references] = pick(random, call.tables);
  args[place] = pick(random, references);
  return [`=${name}(${args.join(",")})`, scalarCode];
}

/** A call with a failing value written as its first table (the other table one value) and a failing one-value
 *  argument: the formula and the table's error. */
function writtenTableCall(random: () => number): [string, string] {
  const name = pick(random, READING_WRITTEN_ERRORS);
  const { args, call } = withFailingScalar(random, name);
  const [data, dataCode] = pick(random, WRITTEN_FAILING_DATA);
  call.tables.forEach(([place]) => (args[place] = "1"));
  args[call.tables[0]?.[0] ?? 0] = data;
  return [`=${name}(${args.join(",")})`, dataCode];
}

describe("a failing one-value argument beside a data table holding an error", () => {
  it(`answers the argument's failure when the table is a reference (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const [formula, expected] = referencedTableCall(random);
      assert.equal(valuesOf([formula], COLUMNS)[0], expected, `${formula} (seed ${baseSeed})`);
    });
  });

  it(`answers the table's failure when it is written as a value (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const [formula, expected] = writtenTableCall(random);
      assert.equal(valuesOf([formula], COLUMNS)[0], expected, `${formula} (seed ${baseSeed})`);
    });
  });
});
