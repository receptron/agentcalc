// Structured references spelled as an Excel file stores them (#1168). The fixed spellings are the ones Excel writes in
// IronCalc's tables.xlsx (`Table1[[#This Row],[Jan]:[Dec]]`, `Table1[#This Row]`, `Table1[Feb]`). The generated check
// spells every kind of reference to tables with awkward column names and reads the spelling back: it must name the
// cells the reference named. Rerun with STRUCTURED_SPELLING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withStructuredReferences, type FormulaCell, type ReferenceWriter } from "../../src/engine/structuredReferences.ts";
import { storedStructuredReference } from "../../src/engine/structuredReferenceSpelling.ts";
import { tableSetOf, type Table } from "../../src/engine/tables.ts";
import type { TableSpec } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["STRUCTURED_SPELLING_SEED"] ?? Date.now() % 1_000_000);
const WORKBOOKS = 60;
const REFERENCES_PER_WORKBOOK = 30;
const MAX_COLUMNS = 5;
const MAX_ROWS = 6;
const COLUMN_NAMES = ["Amount", "Unit Price", "Q'#1", "a@b", "[x]", " lead", "trail ", "Jan.", "東京", "x'", "#Data", "1"];

function tablesOf(headers: string[], specs: TableSpec[]): ReadonlyMap<string, Table> {
  return tableSetOf([{ name: "Sheet One", tables: specs, data: [headers.map((v) => ({ v }))] }]).tables;
}

const income = tablesOf(["Jan", "Feb", "Mar", "Apr", "Dec", "Year"], [{ name: "Table1", range: "A1:F5", totalsRow: true }]);
const at = (row: number, col: number): FormulaCell => ({ sheet: "Sheet One", row, col });

/** Each reference in `formula`, as stored, with what it resolved to. */
function spelled(formula: string, tables: ReadonlyMap<string, Table>, cell: FormulaCell): { stored: string; resolved: string }[] {
  const found: { stored: string; resolved: string }[] = [];
  const write: ReferenceWriter = (table, specifier, resolved) => {
    found.push({ stored: storedStructuredReference(table, specifier), resolved });
    return resolved;
  };
  withStructuredReferences(formula, tables, cell, write);
  return found;
}

const storedOf = (formula: string, cell = at(2, 9)): string[] => spelled(formula, income, cell).map(({ stored }) => stored);

describe("a structured reference as an Excel file stores it", () => {
  it("writes the table's name and Excel's items, as Excel stores them", () => {
    assert.deepEqual(storedOf("SUM([@[Jan]:[Dec]])", at(2, 5)), ["Table1[[#This Row],[Jan]:[Dec]]"]);
    assert.deepEqual(storedOf("SUM(Table1[@])", at(2, 5)), ["Table1[#This Row]"]);
    assert.deepEqual(storedOf("SUBTOTAL(109,Table1[Feb])"), ["Table1[Feb]"]);
    assert.deepEqual(storedOf("SUM(Table1[#All])"), ["Table1[#All]"]);
    assert.deepEqual(storedOf("SUM(Table1[[#Data],[Jan]:[Mar]])"), ["Table1[[#Data],[Jan]:[Mar]]"]);
    assert.deepEqual(storedOf("SUM(Table1[[#Totals], [Year]])"), ["Table1[[#Totals],[Year]]"]);
    assert.deepEqual(storedOf("SUM(Table1[[#Headers],[#Data]])"), ["Table1[[#Headers],[#Data]]"]);
  });

  it("writes a bare table as its data rows, a column in the table's spelling, and a span in the table's order", () => {
    assert.deepEqual(storedOf("SUM(table1)"), ["Table1[#Data]"]);
    assert.deepEqual(storedOf("SUM(TABLE1[feb])"), ["Table1[Feb]"]);
    assert.deepEqual(storedOf("SUM(Table1[[Dec]:[Feb]])"), ["Table1[[Feb]:[Dec]]"]);
  });

  it("brackets a column name with anything but letters, digits and _, and escapes [ ] # ' @", () => {
    const odd = tablesOf(["Unit Price", "Q'#1", "a@b", "[x]"], [{ name: "T", range: "A1:D3" }]);
    const stored = (formula: string): string[] => spelled(formula, odd, at(9, 9)).map((found) => found.stored);
    assert.deepEqual(stored("SUM(T[[Unit Price]])"), ["T[[Unit Price]]"]);
    assert.deepEqual(stored("SUM(T[Q''#1])"), ["T[[Q'''#1]]"]);
    assert.deepEqual(stored("SUM(T[a'@b])"), ["T[[a'@b]]"]);
    assert.deepEqual(stored("SUM(T['[x']])"), ["T[['[x']]]"]);
  });
});

/** A table of random width and length named T on "Data", its columns drawn from awkward names, each once. */
function generatedTables(random: Random): ReadonlyMap<string, Table> {
  const shuffled = COLUMN_NAMES.map((name) => ({ name, key: random() })).toSorted((one, other) => one.key - other.key);
  const columns = shuffled.slice(0, 1 + Math.floor(random() * MAX_COLUMNS)).map(({ name }) => name);
  const rows = 2 + Math.floor(random() * MAX_ROWS);
  const totalsRow = random() < 0.5;
  const range = `B2:${String.fromCharCode("B".charCodeAt(0) + columns.length - 1)}${1 + rows + (totalsRow ? 1 : 0)}`;
  return tableSetOf([{ name: "Data", tables: [{ name: "T", range, totalsRow }], data: [[], ["", ...columns.map((v) => ({ v }))]] }]).tables;
}

/** A column name written inside its own brackets, escaped as a user may type it. */
const typed = (name: string): string => `[${name.replace(/['[\]#@]/gu, "'$&")}]`;

/** A structured reference to T of a random kind. */
function referenceText(random: Random, table: Table): string {
  const [one, other] = [pick(random, table.columns), pick(random, table.columns)];
  return pick(random, [
    `T[${typed(one)}]`,
    `T[${typed(one)}:${typed(other)}]`,
    "T",
    `T[${pick(random, ["#All", "#Data", "#Headers", "#Totals", "@"])}]`,
    `T[[#Headers],[#Data],${typed(one)}]`,
    `T[[#Data],[#Totals],${typed(one)}:${typed(other)}]`,
    `T[@${typed(one)}]`,
    `[@${typed(one)}:${typed(other)}]`,
  ]);
}

describe("a stored structured reference, read back", () => {
  it(`names the cells the reference named, over generated tables (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: WORKBOOKS }).forEach(() => {
      const tables = generatedTables(random);
      const table = tables.get("T");
      assert.ok(table, `seed ${SEED}`);
      Array.from({ length: REFERENCES_PER_WORKBOOK }).forEach(() => {
        const cell = { sheet: pick(random, ["Data", "Other"]), row: Math.floor(random() * (MAX_ROWS + 3)), col: 1 + Math.floor(random() * MAX_COLUMNS) };
        const reference = referenceText(random, table);
        spelled(`SUM(${reference})`, tables, cell).forEach(({ stored, resolved }) =>
          assert.equal(withStructuredReferences(stored, tables, cell), resolved, `seed ${SEED}: ${reference} stored as ${stored} at ${JSON.stringify(cell)}`),
        );
      });
    });
  });
});
