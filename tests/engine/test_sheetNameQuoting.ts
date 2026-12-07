// When ADDRESS and CELL("address") quote a sheet name (#856): Excel's recorded answers
// (`sheet_name_quoting`, Mac ja-JP, CELL's with the book name taken off), then generated names. Rerun with QUOTING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { quotedSheetName, quotedSheetNameAfterBook, sheetNameNeedsQuotes } from "../../src/engine/sheetNameQuoting.ts";
import { unquotedSheetName } from "../../src/engine/sheetNames.ts";
import { calculateSheet, type SheetData } from "../../src/engine/index.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const QUOTED_IN_EXCEL = ["A1", "A01", "A00000001", "A001048576", "XFD1048576", "ab1", "R1C1", "RC", "R", "C", "R1", "C1", "K1"];
const MORE_QUOTED_IN_EXCEL = ["R1K1", "RC1", "R1C", "RK1", "RC9", "TRUE", "FALSE", "1abc", "a-b", "a'b", ".ab", "全角　空白"];
const BARE_IN_EXCEL = ["A0001048577", "A0", "XFE01", "XFE1", "a.b", "a_b", "日本", "é", "K", "Z", "S", "L", "F", "RK", "ZS"];
const MORE_BARE_IN_EXCEL = ["LC", "FC", "Z1S1", "L1C1", "F1C1", "WAHR", "FALSCH", "WAAR", "ONWAAR", "VRAI", "FAUX", "VERDADERO", "VERO"];

describe("a sheet name in a written reference, as Excel records it", () => {
  it("is quoted when the whole name reads as a reference, a logical value, or leaves the bare run", () => {
    [...QUOTED_IN_EXCEL, ...MORE_QUOTED_IN_EXCEL].forEach((name) => assert.equal(sheetNameNeedsQuotes(name), true, name));
  });

  it("stays bare when only its start looks like a reference, or it lies off the grid", () => {
    [...BARE_IN_EXCEL, ...MORE_BARE_IN_EXCEL].forEach((name) => assert.equal(sheetNameNeedsQuotes(name), false, name));
  });

  it("is written by ADDRESS in both reference styles, a quote in it doubled", () => {
    assert.equal(formulaValue('=ADDRESS(1,1,1,TRUE,"A0")'), "A0!$A$1");
    assert.equal(formulaValue('=ADDRESS(1,1,1,TRUE,"TRUE")'), "'TRUE'!$A$1");
    assert.equal(formulaValue('=ADDRESS(1,1,1,FALSE,"A01")'), "'A01'!R1C1");
    assert.equal(formulaValue('=ADDRESS(1,1,1,TRUE,"a\'b")'), "'a''b'!$A$1");
  });

  it('is quoted by CELL("address") only outside the bare run, as Excel writes it after the book', () => {
    const written = (name: string): unknown => {
      const here: SheetData = { name: "Here", data: [[{ v: `=CELL("address",'${name.replaceAll("'", "''")}'!A1)` }]] };
      return calculateSheet(here, [here, { name, data: [[{ v: 1 }]] }], { skipFormatting: true }).data[0]?.[0];
    };
    ["R", "R1", "RC", "RC9", "Z1S1", "L1C1", "TRUE", "WAHR", "A1", "XFD1", "Plain"].forEach((name) => assert.equal(written(name), `${name}!$A$1`, name));
    assert.deepEqual(["1abc", ".ab", "it's", "My Sheet", "全角　空白"].map(written), [
      "'1abc'!$A$1",
      "'.ab'!$A$1",
      "'it''s'!$A$1",
      "'My Sheet'!$A$1",
      "'全角　空白'!$A$1",
    ]);
  });
});

const CELL_SHAPES = ["A1", "XFD1048576", "ab01", "R1C1", "RC", "C7", "R2K3", "R", "true"];
const OFF_GRID = ["XFE1", "A0", "A1048577", "ZZZZ1"];
const PIECES = ["A", "r", "C", "K", "Z", "XFD", "XFE", "0", "1", "9", "00", "1048576", "1048577", "_", ".", " ", "'", "é", "日", "-", "TRUE", "Sheet"];
const NAME_COUNT = 300;
const MAX_PIECES = 4;
const seed = Number(process.env.QUOTING_SEED ?? Date.now() % 1_000_000);

const generatedName = (random: Random): string => Array.from({ length: 1 + Math.floor(random() * MAX_PIECES) }, () => pick(random, PIECES)).join("");
const isSheetName = (name: string): boolean => name !== "Here" && !name.startsWith("'") && !name.endsWith("'") && name.trim() === name;

const marker = (name: string): string => `sheet ${name}`;

/** B1 of the sheet `name`, which holds its marker, read through the reference ADDRESS writes, then the one CELL writes. */
function readBack(name: string): unknown {
  const here: SheetData = { name: "Here", data: [[{ v: `=INDIRECT(CELL("address",INDIRECT(ADDRESS(1,2,1,TRUE,"${name}"))))` }]] };
  const there: SheetData = { name, data: [[{ v: "" }, { v: marker(name) }]] };
  return calculateSheet(here, [here, there], { skipFormatting: true }).data[0]?.[0];
}

describe(`generated sheet names (seed ${seed})`, () => {
  it("are quoted on the whole name, never on a reference-like start", () => {
    CELL_SHAPES.forEach((shape) => {
      assert.equal(sheetNameNeedsQuotes(shape), true, shape);
      assert.equal(sheetNameNeedsQuotes(`${shape}_x`), false, `${shape}_x`);
    });
    OFF_GRID.forEach((name) => assert.equal(sheetNameNeedsQuotes(name), false, name));
  });

  it("unquote to themselves and read back to their own sheet", () => {
    const random = seededRandom(seed);
    const names = Array.from({ length: NAME_COUNT }, () => generatedName(random)).filter(isSheetName);
    names.forEach((name) => {
      assert.equal(unquotedSheetName(quotedSheetName(name)), name, `seed ${seed}: ${name}`);
      assert.equal(unquotedSheetName(quotedSheetNameAfterBook(name)), name, `seed ${seed}: ${name}`);
      if (quotedSheetNameAfterBook(name) !== name) assert.equal(sheetNameNeedsQuotes(name), true, `seed ${seed}: ${name}`);
      assert.equal(readBack(name), marker(name), `seed ${seed}: ${name}`);
    });
  });
});
