// FORMULATEXT, ISFORMULA, ISREF, SHEET, SHEETS, VALUETOTEXT, ARRAYTOTEXT and ENCODEURL (#468), against
// Microsoft's examples and error rules. The generated checks: VALUETOTEXT(x,1) of text reads back as
// x; ISFORMULA agrees with whether FORMULATEXT is an error; ARRAYTOTEXT is its elements' VALUETOTEXT
// joined; ENCODEURL decodes back to its text. Rerun with INFO_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { encodedUrl } from "../../src/engine/functions/value-text-math.ts";
import { topLeftCell } from "../../src/engine/functions/workbook-info-math.ts";
import { expectAll, formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Cell = string | number | boolean;

/** Each sheet's calculated cells, the sheets given as rows of written values. */
function workbook(sheets: Record<string, Cell[][]>): Record<string, CellValue[][]> {
  const data: SheetData[] = Object.entries(sheets).map(([name, rows]) => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) }));
  const calculated = new SpreadsheetEngine().calculateWorkbook(data);
  return Object.fromEntries(calculated.map((sheet) => [sheet.name, sheet.data]));
}

const formulaOfLength = (length: number): string => `="${"x".repeat(length - 3)}"`;

describe("FORMULATEXT and ISFORMULA", () => {
  it("answer Microsoft's examples", () => {
    const rows: Cell[][] = [["=TODAY()"], [7], ["Hello"], ["=3=4"]];
    assert.equal(valueBelow(rows, "=FORMULATEXT(A1)"), "=TODAY()");
    assert.deepEqual(
      ["A1", "A2", "A3", "A4"].map((ref) => valueBelow(rows, `=ISFORMULA(${ref})`)),
      [true, false, false, true],
    );
  });

  it("read a range's top-left cell, a whole column, another sheet, and the cell they are in", () => {
    const { Main = [], Data = [] } = workbook({
      Main: [["=1+1", "=INDEX(FORMULATEXT(A1:B2),1,1)", "=INDEX(FORMULATEXT(A:A),1)", "=FORMULATEXT(Data!B1)", "=FORMULATEXT(E1)", "=FORMULATEXT($A$1)"]],
      Data: [[1, "=SUM(A1)"]],
    });
    assert.deepEqual(Main[0], [2, "=1+1", "=1+1", "=SUM(A1)", "=FORMULATEXT(E1)", "=1+1"]);
    assert.equal(Data[0]?.[1], 1);
  });

  it("read a range written from its far corner at its upper-left cell", () => {
    const rows: Cell[][] = [
      ["", "", ""],
      ["", "=7+8", ""],
      ["", "", "=9+10"],
    ];
    assert.equal(valueBelow(rows, "=FORMULATEXT(C3:B2)"), "=7+8");
    assert.equal(valueBelow(rows, "=FORMULATEXT(B3:C2)"), "=7+8");
    assert.equal(valueBelow(rows, "=ISFORMULA(C3:A1)"), false);
  });

  it("answer each cell of a range, spilling in its shape, as Excel 365 records", () => {
    const rows: StoredCellValue[][] = [["=1+1", "=2+2"]];
    assert.deepEqual(spilledBeside("=FORMULATEXT(A1:B1)", rows), [["=1+1", "=2+2"]]);
    assert.deepEqual(spilledBeside("=ISFORMULA(B1:A1)", rows), [[true, true]]);
  });

  it("follow OFFSET, INDIRECT and LET to the reference they name", () => {
    const rows: Cell[][] = [["=2*3", 4]];
    assert.equal(valueBelow(rows, '=FORMULATEXT(INDIRECT("A1"))'), "=2*3");
    assert.equal(valueBelow(rows, "=ISFORMULA(OFFSET(B1,0,-1))"), true);
    assert.equal(valueBelow(rows, "=LET(ref,A1,FORMULATEXT(ref))"), "=2*3");
  });

  it("answer #N/A for no formula, #VALUE! for no reference, #REF! for no sheet, and an argument's error", () => {
    const rows: Cell[][] = [[5, ""]];
    expectAll([
      ['=FORMULATEXT("A1")', "#VALUE!"],
      ["=FORMULATEXT(1)", "#VALUE!"],
      ["=ISFORMULA(1)", "#VALUE!"],
      ["=FORMULATEXT(1/0)", "#DIV/0!"],
      ["=ISFORMULA(NA())", "#N/A"],
      ["=FORMULATEXT(Nope!A1)", "#REF!"],
      ['=FORMULATEXT(INDIRECT("bad ref"))', "#REF!"],
    ]);
    assert.equal(valueBelow(rows, "=FORMULATEXT(A1)"), "#N/A");
    assert.equal(valueBelow(rows, "=FORMULATEXT(B1)"), "#N/A");
    assert.equal(valueBelow(rows, "=FORMULATEXT((A1,B1))"), "#VALUE!");
  });

  it("answer #N/A for a formula longer than 8192 characters, as Microsoft documents, and the formula up to it", () => {
    assert.equal(valueBelow([[formulaOfLength(8193)]], "=FORMULATEXT(A1)"), "#N/A");
    assert.equal(valueBelow([[formulaOfLength(8193)]], "=ISFORMULA(A1)"), true);
    assert.equal(valueBelow([[formulaOfLength(8192)]], "=FORMULATEXT(A1)"), formulaOfLength(8192));
  });
});

describe("ISREF", () => {
  it("is TRUE for a reference of any shape, FALSE for anything else, an error included", () => {
    const rows: Cell[][] = [["=1/0", 2]];
    [
      ["=ISREF(A1)", true],
      ["=ISREF(A1:B2)", true],
      ["=ISREF((A1,B1))", true],
      ["=ISREF($B$1)", true],
      ["=ISREF(OFFSET(A1,0,1))", true],
      ['=ISREF(INDIRECT("B1"))', true],
      ["=LET(ref,A1,ISREF(ref))", true],
      ['=ISREF("A1")', false],
      ["=ISREF(1)", false],
      ["=ISREF(1/0)", false],
      ["=ISREF(undefinedName)", false],
      ['=ISREF(INDIRECT("bad ref"))', false],
      ["=ISREF(Nope!A1)", false],
    ].forEach(([formula, expected]) => assert.equal(valueBelow(rows, String(formula)), expected, String(formula)));
  });
});

describe("sheet names written in another case", () => {
  it("reach their sheet, as every reference does (#486)", () => {
    const { Main = [] } = workbook({
      Main: [['=SHEET("data")', "=SHEET(data!A1)", "=FORMULATEXT(data!A1)", "=ISFORMULA(DATA!A1)", "=SHEETS((data!A1,Data!B1))", "=ISREF(dAtA!A1)"]],
      Data: [["=1+1", 2]],
    });
    assert.deepEqual(Main[0], [2, 2, "=1+1", true, 1, true]);
  });
});

describe("SHEET and SHEETS", () => {
  const sheets = workbook({
    First: [["=SHEET()", "=SHEETS()", '=SHEET("third")', "=SHEET(Third!A1)", '=SHEET("Nope")', "=SHEETS(Third!A1:B2)"]],
    Second: [["=SHEET()", "=SHEET(A1)", "=SHEETS(A1)", "=SHEETS(1)", "=SHEET(1)", "=SHEET(1/0)", "=SHEET(TRUE)", '=SHEET("1")']],
    Third: [[1]],
  });

  it("number sheets in workbook order, a name matched without case", () => {
    assert.deepEqual(sheets["First"]?.[0], [1, 3, 3, 3, "#N/A", 1]);
  });

  it("answer for a reference on this sheet, and #N/A for a value that is no reference, as Excel records", () => {
    assert.deepEqual(sheets["Second"]?.[0], [2, 2, 1, "#N/A", "#N/A", "#DIV/0!", "#N/A", "#N/A"]);
  });

  it("count the one sheet a lone sheet is", () => {
    expectAll([
      ["=SHEETS()", 1],
      ["=SHEET()", 1],
    ]);
  });
});

describe("VALUETOTEXT and ARRAYTOTEXT", () => {
  it("answer Microsoft's examples", () => {
    const rows: Cell[][] = [
      [true, '=VALUE("x")'],
      [1234.01234, "Seattle"],
      ["Hello", 1123],
    ];
    assert.equal(valueBelow(rows, "=ARRAYTOTEXT(A1:B3)"), "TRUE, #VALUE!, 1234.01234, Seattle, Hello, 1123");
    assert.equal(valueBelow(rows, "=ARRAYTOTEXT(A1:B3,1)"), '{TRUE,#VALUE!;1234.01234,"Seattle";"Hello",1123}');
    assert.deepEqual(
      ["A1", "B1", "A2", "B2"].map((ref) => valueBelow(rows, `=VALUETOTEXT(${ref},1)`)),
      ["TRUE", "#VALUE!", "1234.01234", '"Seattle"'],
    );
    assert.equal(valueBelow(rows, "=VALUETOTEXT(B2)"), "Seattle");
  });

  it("write numbers as General does, a blank cell as nothing, and a quote twice in the strict format", () => {
    expectAll([
      ["=VALUETOTEXT(0.1+0.2)", "0.3"],
      ["=VALUETOTEXT(1E21)", "1E+21"],
      ['=VALUETOTEXT("a""b",1)', '"a""b"'],
      ['=VALUETOTEXT("a""b")', 'a"b'],
      ['=ARRAYTOTEXT({1,"x";TRUE,2.5})', "1, x, TRUE, 2.5"],
      ["=ARRAYTOTEXT(5,1)", "{5}"],
    ]);
    assert.equal(valueBelow([[1, ""]], "=ARRAYTOTEXT(A1:B1,1)"), "{1,}");
    // Excel's recorded VALUETOTEXT(B2,1) of a blank B2 is empty text, not `""`.
    assert.equal(valueBelow([[""]], "=VALUETOTEXT(A1,1)"), "");
  });

  it("refuse a format other than exactly 0 or 1, and answer a format's error", () => {
    expectAll([
      ["=VALUETOTEXT(1,2)", "#VALUE!"],
      ["=ARRAYTOTEXT({1},-1)", "#VALUE!"],
      ["=VALUETOTEXT(1,1.9)", "#VALUE!"],
      ["=VALUETOTEXT(1,-0.5)", "#VALUE!"],
      ["=ARRAYTOTEXT(1,0.5)", "#VALUE!"],
      ["=VALUETOTEXT(1,1)", "1"],
      ['=VALUETOTEXT(1,"x")', "#VALUE!"],
      ["=VALUETOTEXT(1,NA())", "#N/A"],
      ["=VALUETOTEXT(1,TRUE)", "1"],
    ]);
  });

  it("VALUETOTEXT goes element by element, writing an error element as text", () => {
    assert.deepEqual(spilledBeside('=VALUETOTEXT({1,"x",TRUE},1)', [[""]]), [["1", '"x"', "TRUE"]]);
    assert.deepEqual(spilledBeside("=VALUETOTEXT(A1:A2)", [["=NA()"], [3]]), [["#N/A"], ["3"]]);
  });
});

describe("ENCODEURL", () => {
  it("answers Microsoft's example", () => {
    assert.equal(
      formulaValue('=ENCODEURL("http://contoso.sharepoint.com/Finance/Profit and Loss Statement.xlsx")'),
      "http%3A%2F%2Fcontoso.sharepoint.com%2FFinance%2FProfit%20and%20Loss%20Statement.xlsx",
    );
  });

  it("encodes the tilde, as Win ja-JP Excel records", () => {
    assert.equal(formulaValue('=ENCODEURL("ABCabc012-_.~")'), "ABCabc012-_.%7E");
    assert.equal(encodedUrl("~"), "%7E");
  });

  it("encodes UTF-8 bytes, keeps letters, digits, - _ and ., and answers an argument's error", () => {
    expectAll([
      ['=ENCODEURL("ü€ -_.~!*\'()")', "%C3%BC%E2%82%AC%20-_.%7E%21%2A%27%28%29"],
      ["=ENCODEURL(1.5)", "1.5"],
      ["=ENCODEURL(TRUE)", "TRUE"],
      ["=ENCODEURL(1/0)", "#DIV/0!"],
    ]);
    assert.deepEqual(spilledBeside('=ENCODEURL({"a b","c&d"})', [[""]]), [["a%20b", "c%26d"]]);
  });
});

describe("topLeftCell", () => {
  it("is a range's first cell, its sheet kept and its anchors dropped", () => {
    assert.equal(topLeftCell("Data!$B$2:C9"), "Data!B2");
    assert.equal(topLeftCell("'My Sheet'!c3"), "'My Sheet'!C3");
    assert.equal(topLeftCell("D:D"), "D1");
    assert.equal(topLeftCell("4:6"), "A4");
    assert.equal(topLeftCell("Data!C9:B2"), "Data!B2");
    assert.equal(topLeftCell("B9:C2"), "B2");
    assert.equal(topLeftCell("D:B"), "B1");
    assert.equal(topLeftCell("6:4"), "A4");
    assert.equal(topLeftCell("AA10"), "AA10");
  });
});

const baseSeed = Number(process.env["INFO_TEXT_SEED"] ?? Date.now() % 1_000_000);
const CHARACTERS = ["a", "Z", "0", " ", '"', "'", ",", ";", "{", "}", "&", "%", "=", "+", "é", "日", "😀", "#", "-", "~", "."];
const randomText = (random: Random): string => Array.from({ length: Math.floor(random() * 8) }, () => pick(random, CHARACTERS)).join("");
const literal = (text: string): string => `"${text.replaceAll('"', '""')}"`;
const ELEMENTS: readonly string[] = ["1", "-2.5", "0.1", "1E+21", "TRUE", "FALSE", '"x"', '"a, b"', '"q""q"', '""'];

describe(`generated properties (seed ${baseSeed})`, () => {
  it("VALUETOTEXT(text,1), read back as a formula, is the text", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 60 }).forEach(() => {
      const text = randomText(random);
      const strict = String(formulaValue(`=VALUETOTEXT(${literal(text)},1)`));
      assert.equal(formulaValue(`=${strict}`), text, `seed ${baseSeed}: ${JSON.stringify(text)}`);
    });
  });

  it("ISFORMULA agrees with whether FORMULATEXT is an error, and FORMULATEXT is the formula written", () => {
    const random = seededRandom(baseSeed + 1);
    const written: Cell[] = ["=1+2", '="t"', "=NA()", 4, "text", "", true, "=A1"];
    Array.from({ length: 20 }).forEach(() => {
      const cells = Array.from({ length: 4 }, () => pick(random, written));
      const checks = cells.flatMap((_, index) => [`=ISFORMULA(${"ABCD"[index]}1)`, `=FORMULATEXT(${"ABCD"[index]}1)`]);
      const [row = []] = workbook({ S: [[...cells, ...checks]] })["S"] ?? [];
      cells.forEach((cell, index) => {
        const isFormula = row[cells.length + 2 * index];
        const text = row[cells.length + 2 * index + 1];
        const hasFormula = typeof cell === "string" && cell.startsWith("=");
        assert.equal(isFormula, hasFormula, `seed ${baseSeed}: ${JSON.stringify(cells)} @${index}`);
        assert.equal(text, hasFormula ? cell : "#N/A", `seed ${baseSeed}: ${JSON.stringify(cells)} @${index}`);
      });
    });
  });

  it("ARRAYTOTEXT concise is its elements' VALUETOTEXT joined by a comma and a space", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: 40 }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * 3) }, () => Array.from({ length: 3 }, () => pick(random, ELEMENTS)));
      const constant = `{${rows.map((row) => row.join(",")).join(";")}}`;
      const joined = rows
        .flat()
        .map((element) => String(formulaValue(`=VALUETOTEXT(${element})`)))
        .join(", ");
      assert.equal(formulaValue(`=ARRAYTOTEXT(${constant})`), joined, `seed ${baseSeed}: ${constant}`);
    });
  });

  it("ENCODEURL decodes back to its text, and writes nothing but letters, digits, - _ . and %XX", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: 60 }).forEach(() => {
      const text = randomText(random);
      const encoded = encodedUrl(text);
      assert.match(encoded, /^(?:[A-Za-z0-9\-_.]|%[0-9A-F]{2})*$/, `seed ${baseSeed}: ${JSON.stringify(text)}`);
      assert.equal(decodeURIComponent(encoded), text, `seed ${baseSeed}: ${JSON.stringify(text)}`);
      assert.equal(formulaValue(`=ENCODEURL(${literal(text)})`), encoded, `seed ${baseSeed}: ${JSON.stringify(text)}`);
    });
  });
});
