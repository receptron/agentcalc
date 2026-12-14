// A sheet named TRUE or FALSE starts an unquoted span of sheets (GUIChatPluginSpreadsheet#1764): with sheets Sheet1,
// FALSE and Sheet2, `SUM(FALSE:Sheet2!$D4)` is 12 in LibreOffice 25.8.3.2, as the quoted `'FALSE':Sheet2!$D4` is.
// The generated check: an unquoted span answers what the same span quoted answers. Rerun with SHEET_SPAN_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mayStartSheetSpan } from "../../src/engine/sheetSpanStart.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("mayStartSheetSpan", () => {
  it("lets a name, TRUE or FALSE start a span", () => {
    [
      { kind: "name", end: null, text: "Jan" },
      { kind: "name", end: "column", text: "AB" },
      { kind: "literal", end: null, text: "FALSE" },
      { kind: "literal", end: null, text: "true" },
    ].forEach((word) => assert.equal(mayStartSheetSpan(word), true, JSON.stringify(word)));
  });

  it("refuses a cell, a number, a text and any other literal", () => {
    [
      { kind: "reference", end: "cell", text: "A1" },
      { kind: "name", end: "cell", text: "A1" },
      { kind: "literal", end: null, text: "1" },
      { kind: "literal", end: null, text: '"FALSE"' },
      { kind: "literal", end: null, text: "FALSEY" },
      { kind: "literal", end: null, text: "" },
      { kind: "error", end: null, text: "#REF!" },
      { kind: "calculation", end: null, text: "FALSE" },
    ].forEach((word) => assert.equal(mayStartSheetSpan(word), false, JSON.stringify(word)));
  });
});

const sheetWith = (name: string, d4: number, d5: number | null = null): SheetData => ({
  name,
  data: [[], [], [], [null, null, null, d4].map((v) => ({ v })), [null, null, null, d5].map((v) => ({ v }))],
});

describe("a span of sheets from a sheet named FALSE or TRUE", () => {
  it("reads as the span, as LibreOffice reads it", () => {
    const sheets = [sheetWith("Sheet1", 4), sheetWith("FALSE", 5), sheetWith("Sheet2", 7)];
    const formulas = ["=SUM(FALSE:Sheet2!$D4)", "=SUM('FALSE':Sheet2!$D4)", "=SUM(false:Sheet2!D4)", "=SUM(Sheet1:FALSE!D4)", "=COUNT(FALSE:Sheet2!D4:D5)"];
    assert.deepEqual(valuesOn(sheets, formulas), [12, 12, 12, 9, 2]);
  });

  it("keeps a span's whole range, not only its first cell", () => {
    const sheets = [sheetWith("Sheet1", 4), sheetWith("FALSE", 5, 6), sheetWith("Sheet2", 7)];
    assert.deepEqual(valuesOn(sheets, ["=COUNT(FALSE:Sheet2!D4:D5)", "=SUM(FALSE:Sheet2!$D$4:$D$5)"]), [3, 18]);
  });

  it("still reads FALSE as the logical value where no sheet span follows", () => {
    const sheets = [sheetWith("Sheet1", 4), sheetWith("FALSE", 5), sheetWith("Sheet2", 7)];
    assert.deepEqual(valuesOn(sheets, ["=FALSE", "=SUM(FALSE:FALSE)", "=IF(FALSE,1,2)", "=AND(TRUE,FALSE)"]), [false, "#VALUE!", 2, false]);
  });
});

const baseSeed = Number(process.env["SHEET_SPAN_SEED"] ?? Date.now() % 1_000_000);
const NAMES = ["FALSE", "TRUE", "Jan", "Data"];
const AREAS = ["D4", "$D4", "D$4", "D4:D5", "$D$4:$D$5"];
const READERS = ["SUM", "COUNT", "MAX", "AVERAGE"];

describe(`an unquoted span answers as the span quoted (seed ${baseSeed})`, () => {
  it("over generated sheet orders and spans", () => {
    const random = seededRandom(baseSeed);
    const pick = <T>(items: readonly T[], fallback: T): T => items[Math.floor(random() * items.length)] ?? fallback;
    Array.from({ length: 60 }).forEach(() => {
      const names = NAMES.toSorted(() => random() - 0.5).slice(0, 3);
      const sheets = names.map((name, index) => sheetWith(name, index + 2, index + 10));
      const spelled = (name: string): string => (random() < 0.5 ? name : name.toLowerCase());
      const [first, last] = [spelled(pick(names, "FALSE")), pick(names, "TRUE")];
      const [reader, area] = [pick(READERS, "SUM"), pick(AREAS, "D4")];
      const formulas = [`=${reader}(${first}:${last}!${area})`, `=${reader}('${first}':${last}!${area})`];
      const [plain, quoted] = valuesOn(sheets, formulas);
      assert.deepEqual(plain, quoted, `seed ${baseSeed}: ${formulas.join(" vs ")} over ${names.join(",")}`);
    });
  });
});
