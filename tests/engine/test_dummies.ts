// DUMMIES, which Excel and Google Sheets do not have. Checked against pandas' get_dummies
// (fixtures/dummies-reference.json, from tests/tools/generate_dummies_reference.py), the rules where
// a spreadsheet differs from pandas (case, logicals, errors), generated columns against the
// one-hot property, and OLS reading DUMMIES' answer directly as it reads the same columns written
// out. Generated cases print their seed; rerun one with DUMMIES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { asWritten, isTableCase } from "./referenceTableCase.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { compareForSort } from "../../src/engine/functions/array-functions-math.ts";
import { dummyColumns, dummyLevels } from "../../src/engine/functions/dummies-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";

const answer = (formula: string, rows: StoredCellValue[][]): CellValue[][] => asWritten(spilledBeside(formula, rows));

describe("DUMMIES against pandas' get_dummies", () => {
  referenceCases("dummies-reference.json", isTableCase).forEach(({ formula, rows, expected }) => {
    it(`${formula} over ${JSON.stringify(rows.flat())}`, () => {
      assert.deepEqual(answer(formula, rows), typeof expected === "string" ? [[expected]] : expected);
    });
  });
});

describe("DUMMIES where a spreadsheet differs from pandas", () => {
  it("compares text without regard to case, the first spelling kept, as UNIQUE does", () => {
    assert.deepEqual(answer("=DUMMIES(A1:A4)", [["North"], ["south"], ["north"], ["SOUTH"]]), [
      ["North", "south"],
      [1, 0],
      [0, 1],
      [1, 0],
      [0, 1],
    ]);
  });

  it('orders logicals after text, as SORT orders them, and keeps 1 apart from TRUE and from "1"', () => {
    assert.deepEqual(answer('=DUMMIES({TRUE;"1";1;FALSE})', [[""]]), [
      [1, "1", false, true],
      [0, 0, 0, 1],
      [0, 1, 0, 0],
      [1, 0, 0, 0],
      [0, 0, 1, 0],
    ]);
  });

  it("writes a header's number and logical parts as text is written", () => {
    assert.deepEqual(answer("=DUMMIES(A1:A3, FALSE, TRUE)", [[2024], [0.5], [true]]), [
      ["2024_0.5", "2024_TRUE"],
      [1, 0],
      [0, 1],
    ]);
  });

  it("answers an error in the column or its name", () => {
    assert.deepEqual(answer("=DUMMIES(A1:A3)", [["a"], ["=1/0"], ["=NA()"]]), [["#DIV/0!"]]);
    assert.deepEqual(answer("=DUMMIES(A1:A3, FALSE, TRUE)", [["=NA()"], ["a"], ["b"]]), [["#N/A"]]);
  });

  it("is #VALUE! for a range several columns wide, or a flag that is not one", () => {
    assert.deepEqual(
      answer("=DUMMIES(A1:B2)", [
        ["a", "b"],
        ["c", "d"],
      ]),
      [["#VALUE!"]],
    );
    assert.deepEqual(answer('=DUMMIES(A1:A2, "no")', [["a"], ["b"]]), [["#VALUE!"]]);
    assert.deepEqual(answer('=DUMMIES(A1:A2, FALSE, "no")', [["a"], ["b"]]), [["#VALUE!"]]);
  });

  it("reads an array or a single value as a column", () => {
    assert.deepEqual(answer('=DUMMIES({"b";"a";"b"}, TRUE)', [[""]]), [["b"], [1], [0], [1]]);
    assert.deepEqual(answer('=DUMMIES("a")', [[""]]), [["a"], [1]]);
  });
});

const SEED = Number(process.env["DUMMIES_SEED"] ?? 1231);
const GENERATED = 300;
const LONGEST = 15;
const LEVELS: readonly CellValue[] = ["east", "West", "west", "north", 1, 2, 2.5, "2", true, false, ""];

const generatedColumn = (random: Random): CellValue[] => Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => pick(random, LEVELS));

const isTable = (value: CellArray | unknown): value is CellArray => Array.isArray(value);

describe(`DUMMIES over generated columns (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const columns = Array.from({ length: GENERATED }, () => generatedColumn(random));

  it("puts one 1 in each row with a value and none in a blank one, under the levels in SORT's order", () => {
    columns.forEach((cells) => {
      const table = dummyColumns(cells, { dropFirst: false });
      if (cells.every((cell) => cell === "")) return assert.ok(isSpreadsheetErrorValue(table), JSON.stringify(cells));
      assert.ok(isTable(table), JSON.stringify(cells));
      const [header = [], ...rows] = table;
      assert.ok(
        header.every((level, index) => index === 0 || compareForSort(header[index - 1] ?? "", level, 1) < 0),
        JSON.stringify(header),
      );
      rows.forEach((row, index) =>
        assert.equal(
          row.reduce<number>((sum, cell) => sum + Number(cell), 0),
          cells[index] === "" ? 0 : 1,
        ),
      );
    });
  });

  it("with drop_first, is the same table without its first column", () => {
    columns.forEach((cells) => {
      const [full, dropped] = [dummyColumns(cells, { dropFirst: false }), dummyColumns(cells, { dropFirst: true })];
      if (dummyLevels(cells).length < 2) return assert.ok(isSpreadsheetErrorValue(dropped), JSON.stringify(cells));
      assert.ok(isTable(full) && isTable(dropped));
      assert.deepEqual(
        dropped,
        full.map((row) => row.slice(1)),
      );
    });
  });
});

describe("DUMMIES feeds OLS directly", () => {
  const regions = ["north", "south", "east", "north", "east", "south", "west", "north", "west", "east", "south", "west"];
  const ys = [12, 15, 9, 13, 10, 16, 20, 11, 22, 8, 14, 21];
  const levels = ["north", "south", "west"];
  const sheet: StoredCellValue[][] = [
    ["sales", "region", ...levels.map((level) => `region_${level}`)],
    ...regions.map((region, row) => [ys[row] ?? 0, region].concat(levels.map((level) => (region === level ? 1 : 0)))),
  ];

  it("gives the summary OLS gives over the same 0/1 columns written out, their names included", () => {
    const fed = spilledBeside(`=OLS(A1:A13, DUMMIES(B1:B13, TRUE, TRUE), TRUE, TRUE)`, sheet);
    const written = spilledBeside(`=OLS(A1:A13, C1:E13, TRUE, TRUE)`, sheet);
    assert.ok(fed.length > levels.length && !fed.flat().some(isSpreadsheetErrorValue), JSON.stringify(fed));
    assert.deepEqual(fed, written);
    assert.deepEqual(
      fed.slice(1, 1 + 1 + levels.length).map((row) => row[0]),
      ["const", "region_north", "region_south", "region_west"],
    );
  });

  it("LINEST and VIF, which read no header, take it below its header row", () => {
    assert.deepEqual(spilledBeside("=LINEST(A2:A13, DROP(DUMMIES(B2:B13, TRUE), 1))", sheet), spilledBeside("=LINEST(A2:A13, C2:E13)", sheet));
    assert.deepEqual(spilledBeside("=VIF(DROP(DUMMIES(B2:B13, TRUE), 1))", sheet), spilledBeside("=VIF(C2:E13)", sheet));
  });
});
