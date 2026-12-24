// A line break in a formula (Alt+Enter in Excel's formula bar) reads as a space, as Excel reads it; inside a text
// literal or a quoted sheet name it is a character. Before, a break inside a call overflowed the stack (#ERROR!) and
// one outside a call turned the cell into text. Then the rule both ways, and every formula below written with its
// spaces as line breaks answering as with spaces, over generated choices that print their seed; rerun them with
// LINE_BREAK_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { lineBreaksAsSpaces } from "../../src/engine/lineBreaks.ts";
import { extractCellReferences } from "../../src/engine/formulaRefs.ts";
import { definitionBody } from "../../src/engine/definedNames.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

interface Answer {
  value: CellValue | undefined;
  errors: unknown;
}

/** A1's answer and the errors on a sheet S whose A1 holds `formula`, beside `rows` below it. */
function answerOf(formula: string, rows: (string | number)[][] = []): Answer {
  const data = [[{ v: formula }], ...rows];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names: [{ name: "TWICE", refersTo: "=LAMBDA(x,\nx*2)" }] }]);
  return { value: sheet?.data[0]?.[0], errors: sheet?.errors ?? [] };
}

describe("a formula broken over lines", () => {
  it("reads a line break inside a call as a space", () => {
    assert.equal(answerOf("=XLOOKUP(\n2,{1;2;3},{4;5;6})").value, 5);
    assert.equal(answerOf("=XLOOKUP(2,{1;2;3},{4;5;6}\n)").value, 5);
    assert.equal(answerOf("=SUM(\n1,\n2)").value, 3);
    assert.equal(answerOf("=SUM(1,\r\n2)").value, 3);
    assert.equal(answerOf("=LET(\nx,1,\nx+1)").value, 2);
    assert.equal(answerOf("=INDEX(\n{4;5;6},\n2)").value, 5);
    assert.deepEqual(answerOf("=SUM(\n1,\n2)").errors, []);
  });
  it("reads a line break between operands, or after the formula, as a space", () => {
    assert.equal(answerOf("=1+\n2").value, 3);
    assert.equal(answerOf("=(1+\n2)").value, 3);
    assert.equal(answerOf("=SUM(1,2)\n").value, 3);
    assert.equal(answerOf("=1\r+2").value, 3);
    assert.equal(answerOf("=\nA2", [[7]]).value, 7);
  });
  it("keeps a line break inside a text literal as a character", () => {
    assert.equal(answerOf('="a\nb"').value, "a\nb");
    assert.equal(answerOf('=LEN(\n"a\r\nb")').value, 4);
    assert.equal(answerOf('=IF(A2>0,\n"yes\nno",\n"n")', [[1]]).value, "yes\nno");
  });
  it("reads a defined name's formula broken over lines", () => assert.equal(answerOf("=TWICE(\n3)").value, 6));
  it("reads a break between two references as a space there, the intersection (the engine's choice)", () => {
    const rows = [
      [1, 2],
      [3, 4],
    ];
    assert.equal(answerOf("=SUM(A2:B3\nB2:B3)", rows).value, answerOf("=SUM(A2:B3 B2:B3)", rows).value);
    assert.equal(answerOf("=SUM(A2:B3\nB2:B3)", rows).value, 6);
  });
});

describe("the readers beside the calculation", () => {
  it("keeps a break in a quoted sheet name inside a call", () => {
    const [, sheet] = new SpreadsheetEngine().calculateWorkbook([
      { name: "My\nSheet", data: [[{ v: 7 }]] },
      { name: "S", data: [[{ v: "=SUM(\n'My\nSheet'!A1,1)" }]] },
    ]);
    assert.equal(sheet?.data[0]?.[0], 8);
    assert.deepEqual(sheet?.errors, []);
  });
  it("lets a formula read ahead see a range broken at its colon", () => {
    ["\n", "\r", "\r\n"].forEach((lineBreak) => {
      const [sheet] = new SpreadsheetEngine().calculateWorkbook([
        {
          name: "S",
          data: [
            [{ v: "=C2" }, { v: 1 }, { v: `=B1:${lineBreak}B3` }],
            [{ v: "" }, { v: 2 }, { v: "" }],
            [{ v: "" }, { v: 3 }, { v: "" }],
          ],
        },
      ]);
      assert.equal(sheet?.data[0]?.[0], 2, JSON.stringify(lineBreak));
    });
  });
  it("lists every cell of a range broken at its colon as a reference", () => {
    const keys = (formula: string): string[] => extractCellReferences(formula).map(({ row, col }) => `${row},${col}`);
    assert.deepEqual(keys("=B1:\nB3"), keys("=B1: B3"));
    assert.equal(keys("=B1:\nB3").length, 3);
  });
  it("reads a defined name's formula that breaks outside a LAMBDA", () => assert.equal(definitionBody("=1+\n2"), "1+ 2"));
});

describe("a table's column whose header holds a line break", () => {
  const TABLE_ROWS: (string | number)[][] = [
    ["Net\nSales", "Net Sales", "Q#1"],
    [1, 2, 3],
    [3, 4, 5],
  ];
  const answerBeside = (formula: string): Answer => {
    const data = TABLE_ROWS.map((row, r) => [...row, r === 0 ? formula : ""].map((v) => ({ v })));
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, tables: [{ name: "Table1", range: "A1:C3" }] }]);
    return { value: sheet?.data[0]?.[3], errors: sheet?.errors ?? [] };
  };
  it("names that column, the break inside the bracket kept", () => {
    assert.equal(answerBeside("=SUM(Table1[[Net\nSales]])").value, 4);
    assert.equal(answerBeside("=SUM(Table1[[Net Sales]])").value, 6);
  });
  it("reads a break after an escaped character in a column name as a space", () => {
    assert.deepEqual(answerBeside("=SUM(Table1[Q'#1],\n1)"), { value: 9, errors: [] });
  });
});

const MANY_UNCLOSED = 200_000;

describe("lineBreaksAsSpaces", () => {
  it("turns each break outside quotes into one space, a CR LF pair included", () => {
    assert.equal(lineBreaksAsSpaces("SUM(\n1,\r\n2,\r3)"), "SUM( 1, 2, 3)");
    assert.equal(lineBreaksAsSpaces("1+\n\n2"), "1+  2");
  });
  it("leaves the breaks inside a text literal or a quoted sheet name, a doubled quote kept inside", () => {
    assert.equal(lineBreaksAsSpaces('"a\nb"&\n"c""\nd"'), '"a\nb"& "c""\nd"');
    assert.equal(lineBreaksAsSpaces("'My\nSheet'!A1+\n1"), "'My\nSheet'!A1+ 1");
    assert.equal(lineBreaksAsSpaces("\"it's\n\"&\n'S'!A1"), "\"it's\n\"& 'S'!A1");
  });
  it("leaves the breaks inside a bracket, an escaped bracket or quote kept inside, and an unclosed bracket's rest", () => {
    assert.equal(lineBreaksAsSpaces("T[[Net\nSales]]+\n1"), "T[[Net\nSales]]+ 1");
    assert.equal(lineBreaksAsSpaces("T[Q'#1],\nT[a']\nb]"), "T[Q'#1], T[a']\nb]");
    assert.equal(lineBreaksAsSpaces("[Book\n1]S!A1+\n1"), "[Book\n1]S!A1+ 1");
    assert.equal(lineBreaksAsSpaces("1+[\n2"), "1+[\n2");
    assert.equal(lineBreaksAsSpaces("1+\n[a]+[\n2"), "1+ [a]+[\n2");
    // Each unclosed bracket scanned again to the end would take far longer than the suite allows.
    const unclosed = `${"[".repeat(MANY_UNCLOSED)}\n`;
    assert.equal(lineBreaksAsSpaces(unclosed), unclosed);
  });
  it("leaves an unclosed quote's rest as it is, and a formula without a break unchanged", () => {
    assert.equal(lineBreaksAsSpaces('1&"a\nb'), '1&"a\nb');
    assert.equal(lineBreaksAsSpaces(""), "");
    const plain = "SUM( 1, 2)";
    assert.equal(lineBreaksAsSpaces(plain), plain);
  });
});

const SEED = Number(process.env["LINE_BREAK_SEED"] ?? Date.now() % 1_000_000);
const CASES = 60;
// Formulas whose spaces all lie outside quotes, so each may be written as a line break.
const SPACED = [
  "=SUM( 1, 2 )",
  "=XLOOKUP( 2, {1;2;3}, {4;5;6} )",
  "=LET( x, A2, y, x * 2, x + y )",
  '=IF( A2 > 0, "pos", "neg" )',
  "=INDEX( A2:B3, 2, 1 ) & B2",
  "=MATCH( 3, A2:A3, 0 )",
  "=SUMPRODUCT( A2:A3, B2:B3 ) ^ 2",
  "=1 + 2 * ( 3 - A2 )",
  '=TEXTJOIN( "-", TRUE, A2:B3 )',
  "=TWICE( A2 ) + 1",
];
const BREAKS = ["\n", "\r\n", "\r", " \n", "\n\n"];

describe("a formula with its spaces written as line breaks", () => {
  it(`answers as with the spaces (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const rows = [
      [1, 2],
      [3, 4],
    ];
    Array.from({ length: CASES }).forEach(() => {
      const spaced = pick(random, SPACED);
      const broken = spaced.replaceAll(" ", () => (random() < 0.5 ? pick(random, BREAKS) : " "));
      assert.deepEqual(answerOf(broken, rows).value, answerOf(spaced, rows).value, JSON.stringify(broken));
    });
  });
});
