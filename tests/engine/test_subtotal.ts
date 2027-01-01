// SUBTOTAL as Microsoft documents it: eleven functions by number (101–111 the same leaving hidden rows
// out), skipping cells that hold another SUBTOTAL so a grand total does not count them twice.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answerOverNothing, namesCell, rangesWithout, subtotalFunctionName, type PastSheet } from "../../src/engine/subtotalRanges.ts";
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
 *  the hidden rows, the places inside the sheet left out, and the cell being calculated (never left out); a place past
 *  a row's length with no spill pending is past the sheet. */
interface PlacesSheet {
  lengths: number[];
  pendingFrom: (number | null)[];
  hidden: boolean[];
  skippedInside: boolean[][];
  own: { row: number; col: number } | null;
}

const isPastSheet = (sheet: PlacesSheet, row: number, col: number): boolean => col >= (sheet.lengths[row] ?? 0) && col < (sheet.pendingFrom[row] ?? Infinity);
const isOwn = ({ own }: PlacesSheet, row: number, col: number): boolean => own?.row === row && own.col === col;

/** A skip over `sheet` that logs every check, `inside` only those of a place inside the sheet or of the cell being
 *  calculated: past the sheet, only the row's hiding skips. */
const loggedSkip =
  (sheet: PlacesSheet, inside: string[], every: string[] = []) =>
  (ref: string): boolean => {
    const coord = parseSingleCellRef(ref.replace(/^S!/, ""));
    const [row, col] = [(coord?.row ?? 0) + 1, coord?.col ?? 0];
    every.push(ref);
    if (isOwn(sheet, row, col)) return inside.push(ref) < 0;
    if (isPastSheet(sheet, row, col)) return sheet.hidden[row] === true;
    inside.push(ref);
    return sheet.hidden[row] === true || sheet.skippedInside[row]?.[col] === true;
  };

/** The rows `sheet` holds something in, or a table may spill into: past them every row is past the sheet. */
const heldRows = (sheet: PlacesSheet): number =>
  sheet.lengths.reduce((held, length, row) => (length > 0 || (sheet.pendingFrom[row] ?? null) !== null ? row + 1 : held), 0);

/** The last row of the run of rows `sheet` hides alike from `row` (1-based). */
function hiddenRunEnd(sheet: PlacesSheet, row: number): number {
  const hidden = (at: number): boolean => sheet.hidden[at] === true;
  const differs = Array.from({ length: Math.max(0, sheet.hidden.length - row) }, (_, index) => row + 1 + index).find((at) => hidden(at) !== hidden(row));
  if (differs !== undefined) return differs - 1;
  return hidden(row) ? sheet.hidden.length - 1 : Infinity;
}

/** The places past the sheet `ref`'s rows start at, as `sheet` tells them, the cell being calculated asked apart. */
const toldPastSheet = (sheet: PlacesSheet, firstRow: number, firstCol: number): PastSheet => ({
  blankAt: (rowWithin, colWithin) => isPastSheet(sheet, firstRow + rowWithin, firstCol + colWithin),
  pastRow: () => Math.max(0, heldRows(sheet) - firstRow),
  readInPlaceOf: () => () => undefined,
  apart: sheet.own,
  hidingRunEnd: (cellRef) => hiddenRunEnd(sheet, (parseSingleCellRef(cellRef.replace(/^S!/, ""))?.row ?? 0) + 1),
});

/** The places `ranges` read, in reading order. */
function placesRead(ranges: string[]): string[] {
  return ranges.flatMap((range) => {
    const [first, last] = range
      .replace(/^S!/, "")
      .split(":")
      .map((cell) => parseSingleCellRef(cell));
    if (!first || !last) return [];
    const rows = Array.from({ length: last.row - first.row + 1 }, (_, index) => first.row + index);
    const cols = Array.from({ length: last.col - first.col + 1 }, (_, index) => first.col + index);
    return rows.flatMap((row) => cols.map((col) => `${row},${col}`));
  });
}

// The reference reaches rows past those the sheet holds and hides, so that runs of rows past the sheet are cut.
const [SHEET_ROWS, HIDING_ROWS, SHEET_COLUMNS, CORNER_REACH, REF_REACH, REF_ROWS] = [16, 28, 16, 6, 8, 24];
const [EMPTY_ROW_ODDS, PENDING_ODDS, HIDDEN_ODDS, SKIPPED_ODDS, OTHER_SHEET_ODDS, OWN_ODDS] = [0.4, 0.15, 0.2, 0.15, 0.3, 0.5];

function generatedPlaces(random: Random): { sheet: PlacesSheet; ref: string; firstRow: number; columns: [number, number] } {
  const int = (low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
  const rows = Array.from({ length: SHEET_ROWS }, (_, row) => row);
  const sheet: PlacesSheet = {
    lengths: rows.map(() => (random() < EMPTY_ROW_ODDS ? 0 : int(0, SHEET_COLUMNS - 2))),
    pendingFrom: rows.map(() => (random() < PENDING_ODDS ? int(0, SHEET_COLUMNS - 2) : null)),
    hidden: Array.from({ length: HIDING_ROWS }, () => random() < HIDDEN_ODDS),
    skippedInside: rows.map(() => Array.from({ length: SHEET_COLUMNS }, () => random() < SKIPPED_ODDS)),
    own: random() < OWN_ODDS ? { row: int(1, SHEET_ROWS - 1), col: int(0, SHEET_COLUMNS - 1) } : null,
  };
  const [row, col] = [int(1, CORNER_REACH), int(0, CORNER_REACH - 1)];
  const [endRow, endCol] = [row + int(0, REF_ROWS - 1), col + int(0, REF_REACH - 1)];
  const ref = `${random() < OTHER_SHEET_ODDS ? "S!" : ""}${indexToColumn(col)}${row}:${indexToColumn(endCol)}${endRow}`;
  return { sheet, ref, firstRow: row, columns: [col, endCol] };
}

/** Whether a check of a place past the sheet is at the first place of a span of them (its left neighbour is outside
 *  the reference, inside the sheet, or the cell being calculated), or in a row a table may spill into, asked whole. */
function startsSpan(sheet: PlacesSheet, [firstCol, lastCol]: [number, number], ref: string): boolean {
  const coord = parseSingleCellRef(ref.replace(/^S!/, ""));
  const [row, col] = [(coord?.row ?? 0) + 1, coord?.col ?? 0];
  if (isOwn(sheet, row, col) || !isPastSheet(sheet, row, col) || !isPastSheet(sheet, row, lastCol)) return true;
  return col === firstCol || !isPastSheet(sheet, row, col - 1) || isOwn(sheet, row, col - 1);
}

const PLACES_SEEDS = 4000;

describe("rangesWithout told the places past the sheet (#936)", () => {
  const past: PlacesSheet = { lengths: [0, 1, 0, 0], pendingFrom: [], hidden: [false, false, true, false], skippedInside: [], own: null };

  it("checks a row's span past the sheet once, at its first place, and cuts it as it would each place", () => {
    const [inside, every]: string[][] = [[], []];
    const ragged: PlacesSheet = { ...past, lengths: [0, 1, 0, 2] };
    assert.deepEqual(rangesWithout("A1:XFD3", loggedSkip(ragged, inside, every), toldPastSheet(ragged, 1, 0)), ["A1:XFD1", "A3:XFD3"]);
    assert.deepEqual(inside, ["A1", "A1", "A3", "B3"]);
    assert.deepEqual(every, ["A1", "B1", "A2", "A1", "B1", "A2", "A3", "B3", "C3"]);
  });

  it("finds a span's first place past several stored ones, from a reference starting past column A", () => {
    const stored: PlacesSheet = { lengths: [0, 5], pendingFrom: [], hidden: [false, true], skippedInside: [], own: null };
    const every: string[] = [];
    assert.deepEqual(rangesWithout("C1:Z1", loggedSkip(stored, [], every), toldPastSheet(stored, 1, 2)), []);
    assert.deepEqual(every, ["C1", "C1", "D1", "E1", "F1"]);
    const shown: PlacesSheet = { ...stored, hidden: [false, false], skippedInside: [[], [false, false, false, true]] };
    const shownChecks: string[] = [];
    assert.deepEqual(rangesWithout("C1:Z1", loggedSkip(shown, [], shownChecks), toldPastSheet(shown, 1, 2)), ["C1:C1", "E1:Z1"]);
    assert.deepEqual(shownChecks, ["C1", "D1", "C1", "D1", "E1", "F1"]);
  });

  it("asks the cell being calculated on its own, so a hidden row's span past the sheet keeps it", () => {
    const own: PlacesSheet = { lengths: [0, 0], pendingFrom: [], hidden: [false, true], skippedInside: [], own: { row: 1, col: 1 } };
    const every: string[] = [];
    assert.deepEqual(rangesWithout("S!A1:C1", loggedSkip(own, [], every), toldPastSheet(own, 1, 0)), ["S!B1:B1"]);
    assert.deepEqual(every, ["S!A1", "S!A1", "S!B1", "S!C1"]);
  });

  it(`reads the same places and checks as when asked of every place, past the sheet once per span (seeds 0–${PLACES_SEEDS - 1})`, () => {
    Array.from({ length: PLACES_SEEDS }, (_, seed) => seed).forEach((seed) => {
      const { sheet, ref, firstRow, columns } = generatedPlaces(seededRandom(seed));
      const [told, asked, every]: string[][] = [[], [], []];
      const answer = rangesWithout(ref, loggedSkip(sheet, told, every), toldPastSheet(sheet, firstRow, columns[0]));
      const everyPlace = rangesWithout(ref, loggedSkip(sheet, asked));
      assert.deepEqual(placesRead(answer), placesRead(everyPlace), `seed ${seed} ${ref}`);
      assert.deepEqual(told, asked, `seed ${seed} ${ref}`);
      assert.ok(
        every.every((check) => startsSpan(sheet, columns, check)),
        `seed ${seed} ${ref}`,
      );
    });
  });
});

describe("rangesWithout told the rows wholly past the sheet (#936)", () => {
  const past: PlacesSheet = { lengths: [0, 1, 0, 0], pendingFrom: [], hidden: [false, false, true, false], skippedInside: [], own: null };

  it("checks those rows once per run of rows hidden alike, at its first place, and hands each run on whole", () => {
    const every: string[] = [];
    assert.deepEqual(rangesWithout("A1:XFD9", loggedSkip(past, [], every), toldPastSheet(past, 1, 0)), ["A1:XFD1", "A3:XFD9"]);
    assert.deepEqual(every, ["A1", "B1", "A2", "A1", "B1", "A2", "A3"]);
    const shown: PlacesSheet = { ...past, hidden: [] };
    const shownChecks: string[] = [];
    assert.deepEqual(rangesWithout("A1:XFD9", loggedSkip(shown, [], shownChecks), toldPastSheet(shown, 1, 0)), ["A1:XFD9"]);
    assert.deepEqual(shownChecks, ["A1", "B1", "A2"]);
  });

  it("asks every row on its own where a table may still spill into the rows past the sheet", () => {
    const checked: string[] = [];
    const skipped = (ref: string): boolean => checked.push(ref) < 0;
    // Past the first row a table may spill into column B, so the rows past the sheet are not blank at their end.
    const blankAt = (rowWithin: number, colWithin: number): boolean => (rowWithin === 0 ? colWithin >= 1 : colWithin < 1);
    assert.deepEqual(
      rangesWithout("A1:B4", skipped, { blankAt, pastRow: () => 1, readInPlaceOf: () => () => undefined, apart: null, hidingRunEnd: () => Infinity }),
      ["A1:B4"],
    );
    assert.deepEqual(checked, ["A1", "B1", "A2", "B2", "A3", "B3", "A4", "B4"]);
  });

  it("asks where those rows start when the scan reaches them, as a check above may have spilled a table", () => {
    const reach = { rows: 1 };
    const spilling = (ref: string): boolean => {
      reach.rows = 3;
      return ref === "A3";
    };
    const blankAt = (rowWithin: number): boolean => rowWithin >= reach.rows;
    const told: PastSheet = { blankAt, pastRow: () => reach.rows, readInPlaceOf: () => () => undefined, apart: null, hidingRunEnd: () => Infinity };
    assert.deepEqual(rangesWithout("A1:A5", spilling, told), ["A1:A1", "A2:A2", "A4:A5"]);
  });

  it("cuts the row of the cell being calculated out of the rows past the sheet", () => {
    const own: PlacesSheet = { lengths: [0, 1], pendingFrom: [], hidden: [false, false, false, true, true], skippedInside: [], own: { row: 3, col: 1 } };
    const every: string[] = [];
    assert.deepEqual(rangesWithout("A1:C5", loggedSkip(own, [], every), toldPastSheet(own, 1, 0)), ["A1:C1", "A2:C2", "B3:B3", "A5:C5"]);
    assert.deepEqual(every, ["A1", "B1", "A2", "A3", "A1", "B1", "A2", "A3", "B3", "C3", "A4", "A5"]);
  });

  it("is the reference itself, checked once, where nothing is skipped and the sheet holds nothing", () => {
    const checked: string[] = [];
    const skipped = (ref: string): boolean => checked.push(ref) < 0;
    const empty: PastSheet = { blankAt: () => true, pastRow: () => 0, readInPlaceOf: () => () => undefined, apart: null, hidingRunEnd: () => Infinity };
    assert.deepEqual(rangesWithout("S!A1:XFD1048576", skipped, empty), ["S!A1:XFD1048576"]);
    assert.deepEqual(checked, ["S!A1"]);
  });

  it("checks a row past the integers a double holds once, its rows told or not, as a row plus one is the row itself", () => {
    const empty: PastSheet = { blankAt: () => true, pastRow: () => 0, readInPlaceOf: () => () => undefined, apart: null, hidingRunEnd: () => Infinity };
    [null, empty].forEach((told) => {
      const checked: string[] = [];
      assert.deepEqual(
        rangesWithout("A9007199254740992", (ref) => checked.push(ref) > 0, told),
        [],
      );
      assert.deepEqual(checked, ["A9007199254740992", "A9007199254740992"]);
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
