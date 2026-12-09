// ADDRESS (#316), against Microsoft's examples. The generated check: an A1 address with every part
// absolute reads back as the same row and column. Rerun with ADDRESS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addressText } from "../../src/engine/functions/address-math.ts";
import { quotedSheetName } from "../../src/engine/sheetNameQuoting.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "../../src/engine/cellArray.ts";

describe("ADDRESS", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(formulaValue("=ADDRESS(2,3)"), "$C$2");
    assert.equal(formulaValue("=ADDRESS(2,3,2)"), "C$2");
    assert.equal(formulaValue("=ADDRESS(2,3,2,FALSE)"), "R2C[3]");
    assert.equal(formulaValue('=ADDRESS(2,3,1,FALSE,"[Book1]Sheet1")'), "'[Book1]Sheet1'!R2C3");
    assert.equal(formulaValue('=ADDRESS(2,3,1,FALSE,"EXCEL SHEET")'), "'EXCEL SHEET'!R2C3");
  });

  it("writes each abs_num in both styles, and an empty sheet as a bare !", () => {
    assert.deepEqual(
      [1, 2, 3, 4].map((kind) => addressText(2, 3, kind, true)),
      ["$C$2", "C$2", "$C2", "C2"],
    );
    assert.deepEqual(
      [1, 2, 3, 4].map((kind) => addressText(2, 3, kind, false)),
      ["R2C3", "R2C[3]", "R[2]C3", "R[2]C[3]"],
    );
    assert.equal(addressText(2, 3, 1, true, ""), "!$C$2");
    assert.equal(formulaValue("=ADDRESS(2,3,,FALSE)"), "R2C3");
  });

  it("answers element by element over an array argument, and reads a blank sheet_text as empty", () => {
    assert.deepEqual(spilledBeside("=ADDRESS(A1:A2,1)", [[2], [3]]), [["$A$2"], ["$A$3"]]);
    assert.deepEqual(spilledBeside("=ADDRESS(1,{2,3})", [[""]]), [["$B$1", "$C$1"]]);
    assert.equal(valueBelow([[""]], "=ADDRESS(2,3,1,TRUE,A1)"), "!$C$2");
  });

  it("quotes a sheet name only when it needs quoting", () => {
    assert.equal(quotedSheetName("Sheet1"), "Sheet1");
    assert.equal(quotedSheetName("Data_2024"), "Data_2024");
    assert.equal(quotedSheetName("My Sheet"), "'My Sheet'");
    assert.equal(quotedSheetName("O'Brien"), "'O''Brien'");
    assert.equal(quotedSheetName("A1"), "'A1'");
    assert.equal(quotedSheetName("2024"), "'2024'");
    ["R", "C", "RC"].forEach((name) => assert.equal(quotedSheetName(name), `'${name}'`, name));
    ["Report", "Costs", "ABCD1", "Sheet1", "Rates", "R1_x", "C16384Z", "Q1Sales"].forEach((name) => assert.equal(quotedSheetName(name), name, name));
  });

  it("is #VALUE! off the sheet, for abs_num outside 1 to 4, or for arguments that are no number", () => {
    assert.equal(String(addressText(0, 1, 1, true)), "#VALUE!");
    assert.equal(String(addressText(1, MAX_TABLE_COLUMNS + 1, 1, true)), "#VALUE!");
    assert.equal(String(addressText(MAX_TABLE_ROWS + 1, 1, 1, true)), "#VALUE!");
    assert.equal(String(addressText(1, 1, 5, true)), "#VALUE!");
    assert.equal(formulaValue('=ADDRESS("a",1)'), "#VALUE!");
    assert.equal(formulaValue('=ADDRESS(2,3,1,"x")'), "#VALUE!");
    assert.equal(formulaValue("=ADDRESS(1/0,1)"), "#DIV/0!");
  });
});

const baseSeed = Number(process.env["ADDRESS_SEED"] ?? Date.now() % 1_000_000);

describe(`absolute A1 addresses (seed ${baseSeed})`, () => {
  it("read back as their row and column", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const [row, column] = [1 + Math.floor(random() * MAX_TABLE_ROWS), 1 + Math.floor(random() * MAX_TABLE_COLUMNS)];
      const [, letters = "", digits = ""] = /^\$([A-Z]+)\$(\d+)$/.exec(String(addressText(row, column, 1, true))) ?? [];
      const columnBack = Array.from(letters).reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
      assert.deepEqual([Number(digits), columnBack], [row, column], `seed ${baseSeed}: ${row},${column}`);
    });
  });
});
