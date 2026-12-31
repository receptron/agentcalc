// SUBTOTAL and AGGREGATE over a reference too large to lay out checked every place for a cell to leave out, so on an
// empty sheet they ran without answering. They now ask the places past the sheet once per row of the sheet's cells and
// once for the rows wholly past them, and a sheet that does not exist once, so they answer as SUM does, and stored
// cells, nested totals and hidden rows answer as the same cells laid out (#936).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SpreadsheetEngine, type CellValue, type SheetData } from "../../src/engine/index.ts";
import { HUGE, answerOn, onEmpty } from "./oversizedSheets.ts";
import { generatedSheet, storedAgreesWithLaidOut, type Cell } from "./oversizedEquivalence.ts";
import type { Random } from "./seededRandom.ts";

// Generous: checking every place of the reference took longer than a test may run.
const QUICK_MS = 20_000;
const BASE_SEED = 936;
const SEEDS = 5;
// Frames short of the deepest stack at which a row of one kept run is cut: far less than thousands of call arguments take.
const STACK_MARGIN_FRAMES = 50;
const WIDE_ROW_CHILD = fileURLToPath(new URL("./wideRowStackChild.ts", import.meta.url));
const VALUES: Cell[] = [1, 2, -3, 4.5, true, "x", null, { v: "=1/0" }, { v: "=SUBTOTAL(9,B1)" }, { v: "=AGGREGATE(9,6,B1)" }, { v: "=2*3" }];
// Rows the generated sheet hides, within its cells and far past them (0-based).
const HIDDEN_SPANS = [
  { first: 1, last: 1 },
  { first: 3, last: 4 },
  { first: 5000, last: 5001 },
];
const HIDDEN_ODDS = 0.5;
const SHEET_ROWS = 262_144;
// Generous: the reference is cut row by row here, and looking up each row in every span took minutes.
const FRAGMENTED_MS = 60_000;
// Every other row of the sheet, hidden by hand or by a filter: as many spans as the reference has rows to check.
const EVERY_OTHER_ROW = Array.from({ length: SHEET_ROWS / 2 }, (_, index) => ({ first: 2 * index, last: 2 * index }));
// Every row hidden by hand, each its own span: runs of them adjoin, and the filter above cuts them row by row.
const EVERY_ROW = Array.from({ length: SHEET_ROWS }, (_, index) => ({ first: index, last: index }));

const FORMULAS = [
  "SUBTOTAL(9,@V)",
  "SUBTOTAL(109,@V)",
  "SUBTOTAL(1,@V)",
  "SUBTOTAL(104,@V)",
  "AGGREGATE(9,6,@V)",
  "AGGREGATE(9,5,@V)",
  "AGGREGATE(4,7,@V)",
  "AGGREGATE(14,6,@V,1)",
  "AGGREGATE(15,3,@V,2)",
];

// Every row and column of a sheet, and a corner of it holding the cells and hidden rows the tests put there.
const WHOLE_SHEET = "S!A1:XFD1048576";
const LAID_OUT = "S!A1:C200";

const hidingSheet = (random: Random): SheetData[] => {
  const sheet = generatedSheet(random, "V", VALUES);
  return [{ ...sheet, hiddenRows: HIDDEN_SPANS.filter(() => random() < HIDDEN_ODDS) }];
};

describe("SUBTOTAL and AGGREGATE over a reference too large to lay out (#936)", () => {
  it("answer on an empty sheet as the functions over no value, at once", () => {
    const started = Date.now();
    const cases: [string, unknown][] = [
      ["=SUBTOTAL(9,@)", 0],
      ["=SUBTOTAL(109,@)", 0],
      ["=SUBTOTAL(1,@)", "#DIV/0!"],
      ["=AGGREGATE(9,6,@)", 0],
      ["=AGGREGATE(9,7,@)", 0],
      ["=AGGREGATE(14,6,@,1)", "#NUM!"],
    ];
    assert.deepEqual(
      cases.map(([formula]) => onEmpty(formula)),
      cases.map(([, answer]) => answer),
    );
    assert.ok(Date.now() - started < QUICK_MS, `took ${Date.now() - started} ms`);
  });

  it("answer at once on an empty sheet hiding every other row, by hand or by a filter", () => {
    const started = Date.now();
    const empty = (spans: Partial<SheetData>): SheetData[] => [{ name: "S", data: [], ...spans }];
    assert.deepEqual(
      [
        answerOn(empty({ hiddenRows: EVERY_OTHER_ROW }), `=SUBTOTAL(109,${HUGE})`),
        answerOn(empty({ filteredRows: EVERY_OTHER_ROW }), `=AGGREGATE(9,5,${HUGE})`),
        answerOn(empty({ hiddenRows: EVERY_ROW, filteredRows: EVERY_OTHER_ROW }), `=SUBTOTAL(109,${HUGE})`),
      ],
      [0, 0, 0],
    );
    assert.ok(Date.now() - started < FRAGMENTED_MS, `took ${Date.now() - started} ms`);
  });

  it("answer stored cells, nested totals and hidden rows as the same cells laid out", () => {
    storedAgreesWithLaidOut(BASE_SEED, SEEDS, FORMULAS, hidingSheet);
  });
});

describe("SUBTOTAL and AGGREGATE over the rows past the sheet and a sheet that does not exist (#936)", () => {
  it("answer over the whole sheet, a few stored cells and hidden rows on it, at once", () => {
    const started = Date.now();
    const sheet: SheetData = {
      name: "S",
      data: [[1], [{ v: "=SUBTOTAL(9,B1)" }], [{ v: "=1/0" }]],
      hiddenRows: [
        { first: 0, last: 0 },
        { first: 9, last: 99 },
      ],
    };
    const formulas = ["SUBTOTAL(9,@)", "SUBTOTAL(109,@)", "SUBTOTAL(3,@)", "AGGREGATE(9,7,@)", "AGGREGATE(2,6,@)", "AGGREGATE(14,6,@,1)", "AGGREGATE(9,3,@)"];
    const over = (reference: string): CellValue[] => formulas.map((formula) => answerOn([sheet], `=${formula.replaceAll("@", reference)}`));
    assert.deepEqual(over(WHOLE_SHEET), over(LAID_OUT));
    assert.ok(Date.now() - started < QUICK_MS, `took ${Date.now() - started} ms`);
  });

  it("answer #REF! at once over a sheet that does not exist, whatever the options", () => {
    const started = Date.now();
    const formulas = ["SUBTOTAL(9,@)", "SUBTOTAL(109,@)", "AGGREGATE(9,4,@)", "AGGREGATE(9,5,@)", "AGGREGATE(9,6,@)", "AGGREGATE(14,4,@,1)"];
    assert.deepEqual(
      formulas.map((formula) => answerOn([{ name: "S", data: [] }], `=${formula.replaceAll("@", "Missing!A1:XFD1048576")}`)),
      formulas.map(() => "#REF!"),
    );
    assert.ok(Date.now() - started < QUICK_MS, `took ${Date.now() - started} ms`);
  });

  it("cut a whole row of thousands of kept runs as deep in the stack as a row of one, in a process of its own", () => {
    const child = spawnSync(process.execPath, ["--jitless", "--import", "tsx", WIDE_ROW_CHILD, String(STACK_MARGIN_FRAMES)], { encoding: "utf8" });
    assert.equal(child.stdout, "true", child.stderr.slice(0, 500));
  });

  it("answer a row past the integers a double holds as main does, the row a bound name too", () => {
    const calculated = ["=IF(TRUE,SUBTOTAL(9,A9007199254740992),LET(A9007199254740992,1,1))", "=LET(A9007199254740992,1,2)+AGGREGATE(9,4,A9007199254740992)"];
    assert.deepEqual(
      calculated.map((formula) => answerOn([], formula)),
      [0, 2],
    );
  });

  it("answer at once where a hidden span's bounds are fractional, as the whole rows between them", () => {
    const fractional = (spans: Partial<SheetData>): SheetData[] => [{ name: "S", data: [[1], [2]], ...spans }];
    const wholeRows = { hiddenRows: [{ first: 3, last: 4 }] };
    ["=SUBTOTAL(109,S!A1:A6)", "=AGGREGATE(9,5,S!A1:XFD1048576)", "=SUBTOTAL(9,S!A1:A9)"].forEach((formula) => {
      const filtered = { filteredRows: [{ first: 2.5, last: 4 }] };
      assert.equal(answerOn(fractional({ hiddenRows: [{ first: 2.5, last: 4 }] }), formula), answerOn(fractional(wholeRows), formula), formula);
      assert.equal(answerOn(fractional(filtered), formula), answerOn(fractional({ filteredRows: wholeRows.hiddenRows }), formula), formula);
    });
  });
});

// A defined name answering a table spills where no spill candidate shows it, so the rows below it look past the sheet
// until the formula holding it is calculated. These are main's answers, before the rows past the sheet were grouped.
describe("SUBTOTAL and AGGREGATE over rows a defined name spills into (#936)", () => {
  const formulas = ["=SUBTOTAL(109,S!A1:A5)", "=AGGREGATE(9,5,S!A1:A5)", "=AGGREGATE(9,7,S!A1:A5)", "=AGGREGATE(14,7,S!A1:A5,1)", "=AGGREGATE(9,6,S!A1:A9)"];
  const answersBesideSeries = (series: string, formulasFirst: boolean): CellValue[] => {
    const totals: SheetData = { name: "F", data: formulas.map((formula) => [{ v: formula }]) };
    const named: SheetData = { name: "S", data: [[{ v: "=Series" }]], names: [{ name: "Series", refersTo: series }], hiddenRows: [{ first: 4, last: 4 }] };
    const sheets = new SpreadsheetEngine().calculateWorkbook(formulasFirst ? [totals, named] : [named, totals]);
    return (sheets.find((sheet) => sheet.name === "F")?.data ?? []).map((row) => row[0] ?? "");
  };

  it("leave out the hidden row the table spills into, whichever sheet is calculated first", () => {
    [true, false].forEach((formulasFirst) => assert.deepEqual(answersBesideSeries("=SEQUENCE(5)", formulasFirst), [10, 10, 10, 4, 15]));
  });

  it("leave out an error the table spills past the sheet with options 6 and 7", () => {
    assert.deepEqual(answersBesideSeries("=IF(SEQUENCE(5)=2,1/0,SEQUENCE(5))", true), ["#DIV/0!", "#DIV/0!", 8, 4, 13]);
  });
});
