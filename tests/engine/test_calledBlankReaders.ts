// Every function reads a TAKE or DROP slice that ISREF calls a reference as the range it names, so a reader that
// skips or pairs out a blank cell skips the slice's blank too (#532), and one that reads a blank as blank keeps it
// (#540); a slice ISREF does not call a reference is read as the values it answers, a blank as 0.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type CellValue, type SheetData, type StoredCellValue } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { reachesOwnCell } from "../../src/engine/ownCellReach.ts";
import { valuesOn } from "./formulaAnswers.ts";

const STORED = [5, 0, 7, 9];

/** Sheet S's column A, with `blankAt` left empty (none when outside the column). */
const columnSheet = (blankAt: number): SheetData => ({
  name: "S",
  data: STORED.map((value, row) => [{ v: row === blankAt ? null : value }]),
});

const READERS = [
  "SLOPE(%s,{1;2;3;4})",
  "CORREL({1;2;3;4},%s)",
  "COVARIANCE.S(%s,%s)",
  "REGRESSION.SCORE(%s,{1;2;3;4})",
  'TEXTJOIN(",",FALSE,MANNKENDALL.TEST(%s))',
  'TEXTJOIN(",",FALSE,ARIMA(%s,{1,0,0}))',
  "FORECAST.ETS(5,%s,{1;2;3;4})",
  "INDEX(FFT(%s),1,1)",
  "INDEX(FILLNA(%s,99),1)",
  "INDEX(CUMCOUNT(%s),2)",
  "SHAPIRO.TEST(%s)",
  "COUNT(%s)",
  "COUNTBLANK(%s)",
];

const REFERENCE = "S!A1:A4";
const SLICES = ["TAKE(S!A1:A4,4)", "DROP(S!A1:A4,0)", "TAKE(S!A1:A4,-4)", "TAKE(S!A1:A6,2+2)", "DROP(S!A1:A5,-1)", "TAKE(S!A1:B4,,1)"];

const written = (template: string, arg: string): string => `=${template.replaceAll("%s", arg)}`;

describe("a blank cell of a TAKE or DROP reference slice", () => {
  it("answers as the reference itself, wherever the blank stands or with none", () => {
    [...STORED.keys(), STORED.length].forEach((blankAt) => {
      const sheets = [columnSheet(blankAt)];
      READERS.forEach((template) => {
        const [expected] = valuesOn(sheets, [written(template, REFERENCE)]);
        const sliced = valuesOn(
          sheets,
          SLICES.map((slice) => written(template, slice)),
        );
        assert.deepEqual(
          sliced,
          SLICES.map(() => expected),
          `${template} with A${blankAt + 1} empty`,
        );
      });
    });
  });

  it("is skipped where the range's blank is: as SLOPE and CORREL pair it out", () => {
    const sheets = [columnSheet(0)];
    const pairs = [
      ["=SLOPE(TAKE(S!A1:A4,4),{1;2;3;4})", "=SLOPE(S!A2:A4,{2;3;4})"],
      ["=CORREL(TAKE(S!A1:A4,4),{1;2;3;4})", "=CORREL(S!A2:A4,{2;3;4})"],
    ];
    pairs.forEach(([sliced = "", skipped = ""]) => assert.deepEqual(valuesOn(sheets, [sliced]), valuesOn(sheets, [skipped]), sliced));
  });

  it("is read as 0 where ISREF does not call the slice a reference", () => {
    const sheets = [columnSheet(0)];
    const drawn = valuesOn(sheets, [
      "=ISREF(TAKE(S!A1:A4,RANDBETWEEN(4,4)))",
      "=SLOPE(TAKE(S!A1:A4,RANDBETWEEN(4,4)),{1;2;3;4})",
      "=INDEX(FILLNA(TAKE(S!A1:A4,RANDBETWEEN(4,4)),99),1)",
    ]);
    const values = valuesOn(sheets, ["=ISREF({0;0;7;9})", "=SLOPE({0;0;7;9},{1;2;3;4})", "=INDEX(FILLNA({0;0;7;9},99),1)"]);
    assert.deepEqual(drawn, values);
  });
});

/** The answers of sheet S holding `rows` of stored values and formulas. */
const answersOf = (rows: readonly (readonly StoredCellValue[])[]): CellValue[][] =>
  new SpreadsheetEngine().calculate({ name: "S", data: rows.map((row) => row.map((v) => ({ v }))) }).data.map((row) => [...row]);

describe("a slice the call is handed as its reference", () => {
  it("reads no cell of its range before the call does, so a cell reading the formula back is no loop", () => {
    ["=ISREF(TAKE(B1:C1,,1))", "=ISREF(DROP(B1:C1,,-1))", "=ISFORMULA(TAKE(B1:C1,,1))"].forEach((formula) =>
      assert.deepEqual(answersOf([[formula, "=A1", 4]])[0], [true, true, 4], formula),
    );
    assert.deepEqual(answersOf([["=SUM(TAKE(B1:C1,,-1))", "=A1", 4]])[0], [4, 4, 4]);
  });

  // Answers recorded on main: a slice inside a union is left as main reads it, which differs from the written union.
  it("stays as written inside a union, whose areas are told apart before the slice is read", () => {
    const rows = [[2], [5], [7]];
    const formulas = ["=SUM((TAKE(A1:A2,1),A3))", "=SUM((A3,DROP(A1:A2,-1)))", "=COUNT((TAKE(A1:A2,1),A3))"];
    formulas.forEach((formula) => assert.deepEqual(answersOf([...rows, [formula]])[3], MAIN_UNION_ANSWER, formula));
  });

  it("reads an error the sliced cell stores as that cell's error", () => {
    const sheets: SheetData[] = [{ name: "S", data: [[{ v: "=NA()" }], [{ v: 5 }]] }];
    ["AVERAGEA", "MAXA", "STDEVA"].forEach((name) =>
      assert.deepEqual(
        valuesOn(sheets, [`=${name}(TAKE(S!A1:A2,1))`, `=${name}(DROP(S!A1:A2,-1))`]),
        valuesOn(sheets, [`=${name}(S!A1)`, `=${name}(S!A1)`]),
        name,
      ),
    );
  });

  it("calculates each slice's count once, however deep the slices nest", () => {
    const take = functionRegistry.get("TAKE");
    assert.ok(take);
    const calls = { count: 0 };
    functionRegistry.register({ ...take, handler: (args, context) => ((calls.count += 1), take.handler(args, context)) });
    const nested = (depth: number): string => (depth === 0 ? "1" : `MAX(TAKE(A1:A2,${nested(depth - 1)}))`);
    const callsAt = (depth: number): number => ((calls.count = 0), answersOf([[1], [2], [`=${nested(depth)}`]]), calls.count);
    try {
      const counts = NESTING_DEPTHS.map(callsAt);
      assert.deepEqual(
        counts,
        NESTING_DEPTHS.map((depth) => depth * ((counts[0] ?? 0) / (NESTING_DEPTHS[0] ?? 1))),
      );
    } finally {
      functionRegistry.register(take);
    }
  });
});

const NESTING_DEPTHS = [1, 2, 4, 8];
const MAIN_UNION_ANSWER = [0];

describe("reachesOwnCell", () => {
  const own = { cell: { row: 4, col: 0 }, sheet: "S" };
  it("holds the cell its range covers, on its own sheet or none named", () => {
    ["A1:A5", "A5", "$A$1:$B$9", "S!A1:A5", "s!A5:A9"].forEach((reference) => assert.equal(reachesOwnCell(reference, own), true, reference));
  });
  it("misses a range beside the cell, on another sheet, or with no cell known", () => {
    ["A1:A4", "B1:B9", "T!A1:A9", "A6"].forEach((reference) => assert.equal(reachesOwnCell(reference, own), false, reference));
    assert.equal(reachesOwnCell("A1:A9", { cell: undefined, sheet: "S" }), false);
    assert.equal(reachesOwnCell("Name", own), false);
  });
  it("counts a named sheet as held when the own sheet is unknown", () => {
    assert.equal(reachesOwnCell("T!A1:A9", { cell: { row: 0, col: 0 }, sheet: undefined }), true);
  });
});
