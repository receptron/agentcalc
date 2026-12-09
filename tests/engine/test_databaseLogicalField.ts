// How the database functions read a logical value as the field argument: as its number, so TRUE is the
// first column and FALSE names none. The pure rule both ways, Excel's recorded answers, and a generated
// property over all twelve functions (a logical field, written or referenced, answers as the number field).
// Generated cases print their seed; rerun one with DATABASE_LOGICAL_FIELD_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fieldColumn } from "../../src/engine/functions/database-math.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valuesOf } from "./formulaColumns.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const LABELS = ["Region", true, "true", 1, "Sales"];

describe("fieldColumn given a logical value", () => {
  it("reads TRUE as the first column, not a column labelled TRUE", () => {
    assert.equal(fieldColumn(LABELS, true), 0);
    assert.equal(fieldColumn(["only"], true), 0);
  });

  it("reads FALSE as column 0, which names none", () => {
    assert.equal(fieldColumn(LABELS, false), VALUE_ERROR);
    assert.equal(fieldColumn([false, "x"], false), VALUE_ERROR);
  });

  it("is #VALUE! for TRUE over no columns", () => {
    assert.equal(fieldColumn([], true), VALUE_ERROR);
  });
});

describe("fieldColumn given anything else, unchanged", () => {
  it("reads a number as a 1-based column and a text as a label", () => {
    assert.equal(fieldColumn(LABELS, 1), 0);
    assert.equal(fieldColumn(LABELS, 2.9), 1);
    assert.equal(fieldColumn(LABELS, 5), 4);
    assert.equal(fieldColumn(LABELS, "TRUE"), 1);
    assert.equal(fieldColumn(LABELS, "sales"), 4);
    assert.equal(fieldColumn(LABELS, "1"), 3);
  });

  it("is #VALUE! for a column outside the labels, empty text or an unknown label, and passes an error through", () => {
    [0, -1, 6, Number.NaN, "", "missing"].forEach((field) => assert.equal(fieldColumn(LABELS, field), VALUE_ERROR, String(field)));
    assert.equal(fieldColumn(LABELS, NA_ERROR), NA_ERROR);
    assert.equal(fieldColumn(LABELS, null), null);
  });
});

describe("database functions given a logical field, against Excel's recorded answers", () => {
  recordedCases("database-logical-field-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const FUNCTIONS = ["DAVERAGE", "DCOUNT", "DCOUNTA", "DGET", "DMAX", "DMIN", "DPRODUCT", "DSTDEV", "DSTDEVP", "DSUM", "DVAR", "DVARP"];
const KEYS = ["a", "b"];
const CELL_VALUES: (number | string)[] = [1, 2, 3.5, -4, 0, "x", ""];
const RECORDS = 4;
const CASES = 150;
/** Column E holds the logical values (calculated, as typed TRUE stays text) a formula refers to. */
const FIELDS = [
  { written: "TRUE", number: "1" },
  { written: "FALSE", number: "0" },
  { written: "E1", number: "1" },
  { written: "E2", number: "0" },
];
const baseSeed = Number(process.env["DATABASE_LOGICAL_FIELD_SEED"] ?? Date.now() % 1_000_000);

/** A database whose second column is labelled TRUE, so a field read as a label would choose it. */
function randomColumns(random: Random): (number | string)[][] {
  const records = Array.from({ length: RECORDS }, () => [pick(random, KEYS), pick(random, CELL_VALUES), pick(random, CELL_VALUES)]);
  const column = (index: number, label: string | number): (number | string)[] => [label, ...records.map((record) => record[index] ?? "")];
  return [column(0, "k"), column(1, "TRUE"), column(2, "n"), ["k", pick(random, ["a", "b", ""])], ["=TRUE", "=FALSE"]];
}

const call = (name: string, field: string): string => `=${name}(A1:C${RECORDS + 1},${field},D1:D2)`;

describe("the logical field of every database function", () => {
  it(`answers as the number field, TRUE 1 and FALSE 0, written or referenced (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const name = pick(random, FUNCTIONS);
      const field = pick(random, FIELDS);
      const columns = randomColumns(random);
      const [logical, numbered] = valuesOf([call(name, field.written), call(name, field.number)], columns);
      assert.deepEqual(logical, numbered, `${name} field ${field.written} over ${JSON.stringify(columns)} (seed ${baseSeed})`);
    });
  });
});
