// A loop through a table that spills, found whatever sheets it crosses and whichever is calculated
// first (#505). Rerun the generated check with TABLE_LOOP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CalculatedSheet, CellValue, SheetData } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Written = string | number;

const sheetOf = (name: string, rows: readonly (readonly Written[])[]): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });

const calculated = (sheets: readonly SheetData[]): CalculatedSheet[] => new SpreadsheetEngine().calculateWorkbook([...sheets]);

const valuesOf = (sheet: CalculatedSheet | undefined): CellValue[][] => sheet?.data.map((row) => [...row]) ?? [];

describe("a loop through a table, on one sheet", () => {
  it("the table being calculated, a cell it reads reading where it spills", () => {
    const [sheet] = calculated([sheetOf("S", [["=SEQUENCE(B1+2)", "=A2"]])]);
    assert.deepEqual(valuesOf(sheet), [["#REF!", "#REF!"]]);
    assert.equal(sheet?.circularLoops?.length, 1);
  });

  it("a table reading where it spills itself", () => {
    const [sheet] = calculated([sheetOf("S", [["=SEQUENCE(2)+A2"]])]);
    assert.deepEqual(valuesOf(sheet)[0], ["#REF!"]);
  });

  it("is no loop when the table built from the read does not reach it", () => {
    const [sheet] = calculated([sheetOf("S", [["=SEQUENCE(B1+1)", "=A2"]])]);
    assert.deepEqual(valuesOf(sheet), [[1, 0]]);
    assert.equal(sheet?.circularLoops, undefined);
  });
});

describe("a loop through a table on another sheet", () => {
  const reader = sheetOf("S", [["=S2!A2"]]);
  const table = sheetOf("S2", [["=SEQUENCE(S!A1+2)"]]);

  it("is #REF! on both sheets, whichever comes first", () => {
    [
      [reader, table],
      [table, reader],
    ].forEach((order) => {
      const [first, second] = calculated(order);
      assert.deepEqual([valuesOf(first)[0], valuesOf(second)[0]], [["#REF!"], ["#REF!"]], order.map(({ name }) => name).join(","));
      assert.equal(first?.circularLoops?.length, 1);
      assert.equal(second?.circularLoops?.length, 1);
    });
  });

  it("is no loop when the table built from the read does not reach it", () => {
    const [s, s2] = calculated([reader, sheetOf("S2", [["=SEQUENCE(S!A1+1)"]])]);
    assert.deepEqual([valuesOf(s), valuesOf(s2)], [[[0]], [[1]]]);
  });
});

describe("a table calculated early on another sheet", () => {
  it("answers from the cell it reads once that cell has its answer", () => {
    const [s, s2] = calculated([sheetOf("S", [["=S2!A2", "=S2!A1"]]), sheetOf("S2", [["=INDEX(S!A1,1)"], [4]])]);
    assert.deepEqual(valuesOf(s), [[4, 4]]);
    assert.deepEqual(valuesOf(s2), [[4], [4]]);
    assert.deepEqual(s?.errors, []);
  });
});

// A chain of formulas through a table: the table reads the chain's last cell, the chain's first cell
// reads a cell the table may spill into. Each cell is on either of two sheets, or all on one, at the
// same places. The table reaching that cell closes a loop; not reaching it, the chain is plain values.
const COLUMNS = ["A", "B", "C", "D", "E", "F"];
const ROWS = 6;
const SHEET_NAMES = ["P", "Q"];

interface Place {
  row: number;
  col: number;
  sheet: number;
}

interface Chain {
  table: Place;
  /** The table's height, and the row below its top the chain's first cell reads. */
  height: number;
  offset: number;
  cells: Place[];
  /** How each chain cell reads the one before it. */
  reads: ((reference: string) => string)[];
}

const reference = (to: Place, from: Place, split: boolean): string =>
  `${split && to.sheet !== from.sheet ? `${SHEET_NAMES[to.sheet]}!` : ""}${COLUMNS[to.col]}${to.row + 1}`;

const READS: ((reference: string) => string)[] = [(ref) => `=${ref}+1`, (ref) => `=INDEX(${ref},1)`, (ref) => `=SUM(${ref},2)`];

/** Distinct places outside the table's column. */
const chainPlaces = (random: Random, tableCol: number, count: number): Place[] => {
  const free = COLUMNS.flatMap((_, col) => (col === tableCol ? [] : Array.from({ length: ROWS }, (__, row) => ({ row, col }))));
  return Array.from({ length: count }, () => {
    const [taken] = free.splice(Math.floor(random() * free.length), 1);
    return { row: taken?.row ?? 0, col: taken?.col ?? 0, sheet: Math.floor(random() * SHEET_NAMES.length) };
  });
};

const generatedChain = (random: Random): Chain => {
  const tableCol = Math.floor(random() * COLUMNS.length);
  const cells = chainPlaces(random, tableCol, 1 + Math.floor(random() * 4));
  return {
    table: { row: 0, col: tableCol, sheet: Math.floor(random() * SHEET_NAMES.length) },
    height: 1 + Math.floor(random() * 3),
    offset: 1 + Math.floor(random() * 2),
    cells,
    reads: cells.map(() => pick(random, READS)),
  };
};

/** Each cell's formula, keyed by place, its references written for `split`. */
const formulasOf = (chain: Chain, split: boolean): Map<Place, string> => {
  const { table, height, offset, cells, reads } = chain;
  const last = cells.at(-1) ?? table;
  const formulas = new Map<Place, string>([[table, `=SEQUENCE(${height}+0*${reference(last, table, split)})`]]);
  const spillCell: Place = { row: table.row + offset, col: table.col, sheet: table.sheet };
  cells.forEach((cell, index) => {
    const before = index === 0 ? spillCell : (cells[index - 1] ?? spillCell);
    formulas.set(cell, (reads[index] ?? READS[0])(reference(before, cell, split)));
  });
  return formulas;
};

const workbookOf = (chain: Chain, split: boolean): SheetData[] => {
  const formulas = [...formulasOf(chain, split)];
  const sheetCount = split ? SHEET_NAMES.length : 1;
  return Array.from({ length: sheetCount }, (_, sheet) => {
    const rows: Written[][] = Array.from({ length: ROWS }, () => COLUMNS.map(() => ""));
    formulas.forEach(([place, formula]) => {
      if (!split || place.sheet === sheet) (rows[place.row] ?? [])[place.col] = formula;
    });
    return sheetOf(SHEET_NAMES[sheet] ?? "P", rows);
  });
};

/** The answer at each of the chain's places and the table's, read from the sheet it is on. */
const chainAnswers = (chain: Chain, sheets: readonly CalculatedSheet[], split: boolean): CellValue[] =>
  [chain.table, ...chain.cells].map(({ row, col, sheet }) => sheets[split ? sheet : 0]?.data[row]?.[col] ?? "");

const describeChain = (chain: Chain): string =>
  JSON.stringify(workbookOf(chain, true).map(({ name, data }) => [name, data.map((row) => row.map((cell) => cell.v))]));

const baseSeed = Number(process.env.TABLE_LOOP_SEED ?? Date.now() % 1_000_000);

describe(`generated chains through a table across two sheets (seed ${baseSeed})`, () => {
  it("are #REF! exactly when the table reaches the chain, and answer as on one sheet", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const chain = generatedChain(random);
      const shown = `seed ${baseSeed}: ${describeChain(chain)}`;
      const oneSheet = chainAnswers(chain, calculated(workbookOf(chain, false)), false);
      const split = workbookOf(chain, true);
      const reversed = [...calculated([...split].toReversed())].toReversed();
      assert.deepEqual(chainAnswers(chain, calculated(split), true), oneSheet, shown);
      assert.deepEqual(chainAnswers(chain, reversed, true), oneSheet, `${shown} reversed`);
      const loops = chain.height > chain.offset;
      assert.deepEqual(
        oneSheet.map((answer) => answer === "#REF!"),
        oneSheet.map(() => loops),
        shown,
      );
    });
  });
});
