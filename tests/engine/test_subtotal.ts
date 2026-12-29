// SUBTOTAL as Microsoft documents it: eleven functions by number (101–111 the same leaving hidden rows
// out), skipping cells that hold another SUBTOTAL so a grand total does not count them twice.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answerOverNothing, namesCell, rangesWithout, subtotalFunctionName } from "../../src/engine/subtotalRanges.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { parseSingleCellRef } from "../../src/engine/formulaRefs.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

describe("subtotalFunctionName", () => {
  it("names the eleven functions, 101–111 as 1–11, the number truncated", () => {
    assert.equal(subtotalFunctionName(1), "AVERAGE");
    assert.equal(subtotalFunctionName(9), "SUM");
    assert.equal(subtotalFunctionName(11), "VARP");
    assert.equal(subtotalFunctionName(109), "SUM");
    assert.equal(subtotalFunctionName(9.9), "SUM");
  });

  it("is null for any other number", () => {
    [0, 12, 100, 112, -9].forEach((number) => assert.equal(subtotalFunctionName(number), null));
  });
});

const skip =
  (...refs: string[]) =>
  (ref: string): boolean =>
    refs.includes(ref);

describe("rangesWithout", () => {
  it("is the reference itself when nothing in it is skipped", () => {
    assert.deepEqual(rangesWithout("A1:A6", skip()), ["A1:A6"]);
    assert.deepEqual(rangesWithout("$A$1:$A$6", skip()), ["$A$1:$A$6"]);
    assert.deepEqual(rangesWithout("Prices", skip("A1")), ["Prices"]);
  });

  it("cuts the reference around the skipped cells, row by row", () => {
    assert.deepEqual(rangesWithout("A1:A6", skip("A3", "A6")), ["A1:A1", "A2:A2", "A4:A4", "A5:A5"]);
    assert.deepEqual(rangesWithout("A1:C2", skip("B1")), ["A1:A1", "C1:C1", "A2:C2"]);
    assert.deepEqual(rangesWithout("Data!A1:A3", skip("Data!A2")), ["Data!A1:A1", "Data!A3:A3"]);
  });

  it("is no range at all when every cell is skipped", () => {
    assert.deepEqual(rangesWithout("A3", skip("A3")), []);
  });
});

/** A sheet for rangesWithout: each 1-based row's length, the column from which a table may still spill into a row,
 *  and the hidden rows; a place past a row's length with no spill pending is past the sheet. */
interface PlacesSheet {
  lengths: number[];
  pendingFrom: (number | null)[];
  hidden: boolean[];
  skippedInside: boolean[][];
}

const isPastSheet = (sheet: PlacesSheet, row: number, col: number): boolean => col >= (sheet.lengths[row] ?? 0) && col < (sheet.pendingFrom[row] ?? Infinity);

/** A skip over `sheet` that logs every check of a place inside the sheet: past it, only the row's hiding skips. */
const loggedSkip =
  (sheet: PlacesSheet, log: string[]) =>
  (ref: string): boolean => {
    const coord = parseSingleCellRef(ref.replace(/^S!/, ""));
    const [row, col] = [(coord?.row ?? 0) + 1, coord?.col ?? 0];
    if (isPastSheet(sheet, row, col)) return sheet.hidden[row] === true;
    log.push(ref);
    return sheet.hidden[row] === true || sheet.skippedInside[row]?.[col] === true;
  };

const [SHEET_ROWS, SHEET_COLUMNS, CORNER_REACH, REF_REACH] = [16, 16, 6, 8];
const [EMPTY_ROW_ODDS, PENDING_ODDS, HIDDEN_ODDS, SKIPPED_ODDS, OTHER_SHEET_ODDS] = [0.4, 0.15, 0.2, 0.15, 0.3];

function generatedPlaces(random: Random): { sheet: PlacesSheet; ref: string; firstRow: number; firstCol: number } {
  const int = (low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
  const rows = Array.from({ length: SHEET_ROWS }, (_, row) => row);
  const sheet: PlacesSheet = {
    lengths: rows.map(() => (random() < EMPTY_ROW_ODDS ? 0 : int(0, SHEET_COLUMNS - 2))),
    pendingFrom: rows.map(() => (random() < PENDING_ODDS ? int(0, SHEET_COLUMNS - 2) : null)),
    hidden: rows.map(() => random() < HIDDEN_ODDS),
    skippedInside: rows.map(() => Array.from({ length: SHEET_COLUMNS }, () => random() < SKIPPED_ODDS)),
  };
  const [row, col] = [int(1, CORNER_REACH), int(0, CORNER_REACH - 1)];
  const [endRow, endCol] = [row + int(0, REF_REACH - 1), col + int(0, REF_REACH - 1)];
  const ref = `${random() < OTHER_SHEET_ODDS ? "S!" : ""}${indexToColumn(col)}${row}:${indexToColumn(endCol)}${endRow}`;
  return { sheet, ref, firstRow: row, firstCol: col };
}

const PLACES_SEEDS = 4000;

describe("rangesWithout told the places past the sheet (#936)", () => {
  const past: PlacesSheet = { lengths: [0, 1, 0, 0], pendingFrom: [], hidden: [false, false, true, false], skippedInside: [] };
  const blankAt = (rowWithin: number, colWithin: number): boolean => isPastSheet(past, rowWithin + 1, colWithin);

  it("checks a row's span past the sheet once, at its first place, and cuts it as it would each place", () => {
    const log: string[] = [];
    const checked: string[] = [];
    const skipped = (ref: string): boolean => {
      checked.push(ref);
      return loggedSkip(past, log)(ref);
    };
    assert.deepEqual(rangesWithout("A1:XFD3", skipped, blankAt), ["A1:XFD1", "A3:XFD3"]);
    assert.deepEqual(log, ["A1", "A1"]);
    assert.deepEqual(checked, ["A1", "B1", "A2", "A1", "B1", "A2", "A3"]);
  });

  it("is the reference itself, checked once per row past the sheet, where nothing is skipped", () => {
    const checked: string[] = [];
    assert.deepEqual(
      rangesWithout(
        "S!A1:XFD262144",
        (ref) => {
          checked.push(ref);
          return false;
        },
        () => true,
      ),
      ["S!A1:XFD262144"],
    );
    assert.equal(checked.length, 262_144);
  });

  it(`answers and checks the places inside the sheet as when asked of every place (seeds 0–${PLACES_SEEDS - 1})`, () => {
    Array.from({ length: PLACES_SEEDS }, (_, seed) => seed).forEach((seed) => {
      const { sheet, ref, firstRow, firstCol } = generatedPlaces(seededRandom(seed));
      const [told, asked]: string[][] = [[], []];
      const toldAt = (rowWithin: number, colWithin: number): boolean => isPastSheet(sheet, firstRow + rowWithin, firstCol + colWithin);
      assert.deepEqual(rangesWithout(ref, loggedSkip(sheet, told), toldAt), rangesWithout(ref, loggedSkip(sheet, asked)), `seed ${seed} ${ref}`);
      assert.deepEqual(told, asked, `seed ${seed} ${ref}`);
    });
  });
});

describe("namesCell", () => {
  it("names a cell on this sheet, with or without $ or its sheet's name", () => {
    assert.equal(namesCell("A1", "S", 0, 0), true);
    assert.equal(namesCell("$b$3", "S", 2, 1), true);
    assert.equal(namesCell("S!B3", "S", 2, 1), true);
    assert.equal(namesCell("'My Sheet'!B3", "My Sheet", 2, 1), true);
  });

  it("does not name another cell or a cell on another sheet", () => {
    assert.equal(namesCell("A2", "S", 0, 0), false);
    assert.equal(namesCell("Data!A1", "S", 0, 0), false);
  });
});

describe("answerOverNothing", () => {
  it("answers what each function gives over no values", () => {
    assert.equal(answerOverNothing("SUM"), 0);
    assert.equal(answerOverNothing("COUNT"), 0);
    assert.equal(answerOverNothing("AVERAGE"), DIV_ZERO_ERROR);
    assert.equal(answerOverNothing("VAR"), DIV_ZERO_ERROR);
  });
});

const columnA = (sheets: { name: string; data: StoredCellValue[] }[]): CellValue[] => {
  const calculated = new SpreadsheetEngine().calculateWorkbook(sheets.map(({ name, data }) => ({ name, data: data.map((v) => [{ v }]) })));
  return (calculated[0]?.data ?? []).map((row) => row[0] ?? "");
};

describe("SUBTOTAL in a sheet", () => {
  const table: StoredCellValue[] = [10, 20, "=SUBTOTAL(9,A1:A2)", 30, 40, "=SUBTOTAL(9,A4:A5)"];

  it("leaves the other SUBTOTALs out of a grand total", () => {
    const [, , first, , , second, grand, plainSum] = columnA([{ name: "S", data: [...table, "=SUBTOTAL(9,A1:A6)", "=SUM(A1:A6)"] }]);
    assert.deepEqual([first, second, grand, plainSum], [30, 70, 100, 200]);
  });

  it("runs each function over what is left", () => {
    const answers = columnA([{ name: "S", data: [...table, "=SUBTOTAL(1,A1:A6)", "=SUBTOTAL(2,A1:A6)", "=SUBTOTAL(4,A1:A6)", "=SUBTOTAL(109,A1:A6)"] }]);
    assert.deepEqual(answers.slice(6), [25, 4, 40, 100]);
  });

  it("answers over no values, a bad function number, and several references", () => {
    const answers = columnA([{ name: "S", data: [...table, "=SUBTOTAL(9,A3)", "=SUBTOTAL(1,A3)", "=SUBTOTAL(12,A1:A6)", "=SUBTOTAL(9,A1:A2,A4)"] }]);
    assert.deepEqual(answers.slice(6), [0, "#DIV/0!", "#VALUE!", 60]);
  });

  it("reads its own cell, so a reference to itself is circular", () => {
    const calculated = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: "=SUBTOTAL(9,A1:A2)" }], [{ v: 5 }]] });
    assert.equal(
      calculated.errors.some((error) => error.type === "circular"),
      true,
    );
  });

  it("skips a cell calling SUBTOTAL or AGGREGATE anywhere in its formula, but not one only reading such a cell", () => {
    const nested: StoredCellValue[] = [1000, "=0+SUBTOTAL(9,A1)", "=IF(1,7,AGGREGATE(9,0,A1))", "=A2*2", '=IF(1,64,"SUBTOTAL(9)")'];
    const answers = columnA([{ name: "S", data: [...nested, "=SUBTOTAL(9,A1:A5)", "=AGGREGATE(9,0,A1:A5)", "=AGGREGATE(9,4,A1:A5)"] }]);
    assert.deepEqual(answers.slice(5), [1000 + 2000 + 64, 1000 + 2000 + 64, 1000 + 1000 + 7 + 2000 + 64]);
  });

  it("skips the cells a nested total spilled into", () => {
    const answers = columnA([{ name: "S", data: [5, "=SUBTOTAL(9,A1)+SEQUENCE(2)*0", "", "=SUBTOTAL(9,A1:A3)", "=SUM(A1:A3)"] }]);
    assert.deepEqual(answers.slice(1, 5), [5, 5, 5, 15]);
  });

  it("skips a SUBTOTAL on another sheet", () => {
    const answers = columnA([
      { name: "S", data: ["=SUBTOTAL(9,Data!A1:A3)"] },
      { name: "Data", data: [5, 6, "=SUBTOTAL(9,A1:A2)"] },
    ]);
    assert.equal(answers[0], 11);
  });
});
