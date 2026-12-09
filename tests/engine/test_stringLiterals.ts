// A string literal reads as Excel writes it: a quote inside is two quotes (`"a""b"` is a"b) and a
// backslash is just a character (`"C:\"`). The literals used to be read with JS's `\` escapes, so
// a path ending in `\` broke the formula and `""` stayed two quotes.
//
// The generated check writes each text once as a literal and once in a cell the formula refers
// to; the cell's text reaches the evaluator by another path (renderOperand), so the two must agree.
// A failure prints the seed; rerun one with LITERAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { internalLiterals, isLoneLiteral, literalText } from "../../src/engine/stringLiterals.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("internalLiterals", () => {
  it("writes a doubled quote and a backslash in the evaluator's form", () => {
    assert.equal(internalLiterals('"a""b"'), '"a\\"b"');
    assert.equal(internalLiterals('"C:\\"&"x"'), '"C:\\\\"&"x"');
    assert.equal(internalLiterals('""""'), '"\\""');
    assert.equal(internalLiterals('""'), '""');
  });

  it("escapes a line break, as a cell's text is", () => {
    assert.equal(internalLiterals('"a\nb"'), '"a\\nb"');
  });

  it("leaves a sheet name, the rest of the formula and an unclosed literal as they are", () => {
    assert.equal(internalLiterals("'O''Brien'!A1&\"q\""), "'O''Brien'!A1&\"q\"");
    assert.equal(internalLiterals("SUM(A1:A3)+1"), "SUM(A1:A3)+1");
    assert.equal(internalLiterals('"abc'), '"abc');
    assert.equal(internalLiterals(""), "");
  });
});

describe("literalText and isLoneLiteral", () => {
  it("reads a literal in the evaluator's form back as its text", () => {
    assert.equal(literalText('"a\\"b\\\\c"'), 'a"b\\c');
    assert.equal(literalText('"a\\nb\\u2028c"'), "a\nb\u2028c");
    assert.equal(literalText('""'), "");
  });

  it("tells one literal from an expression that starts and ends with quotes", () => {
    assert.equal(isLoneLiteral('"a\\"b"'), true);
    assert.equal(isLoneLiteral('"a"&"b"'), false);
    assert.equal(isLoneLiteral('"abc'), false);
  });
});

describe("a literal through the engine", () => {
  it("reads a doubled quote as one quote", () => {
    assert.equal(formulaValue('="a""b"'), 'a"b');
    assert.equal(formulaValue('=LEN("a""b")'), 3);
    assert.equal(formulaValue('=IF(TRUE,"a""b",1)'), 'a"b');
    assert.equal(formulaValue('={"a""b"}'), 'a"b');
  });

  it("reads a backslash as a character", () => {
    assert.equal(formulaValue('="x"&"C:\\"'), "xC:\\");
    assert.equal(formulaValue('=SUBSTITUTE("a\\b","\\","/")'), "a/b");
    assert.equal(formulaValue('=FIND("\\","a\\b")'), 2);
    assert.equal(formulaValue('="a\\"&"b"'), "a\\b");
  });

  it("joins a branch written as an expression instead of returning its text", () => {
    assert.equal(formulaValue('=IF(TRUE,"a"&"b",1)'), "ab");
    assert.equal(formulaValue('=IFS(TRUE,"a"&"b")'), "ab");
  });

  it("gives TEXT the format with its quotes", () => {
    assert.equal(formulaValue('=TEXT(1,"""$""0")'), "$1");
    assert.equal(formulaValue('=TEXT(123,"0 ""USD""")'), "123 USD");
    assert.equal(valueBelow([['"$"0']], "=TEXT(5,A1)"), "$5");
  });

  it("matches a criteria holding a quote", () => {
    assert.equal(valueBelow([['a"b'], ["x"]], '=COUNTIF(A1:A2,"a""b")'), 1);
  });
});

const GENERATED_CASES = 600;
const MAX_DEPTH = 3;
const LEAF_CHANCE = 0.3;
const TEXTS = ['a"b', "C:\\", "x\\y", "\\", '"', 'q""r', "it's", "a b", 'end\\"', "p&q", "m,n", "k(l)", "\\\\n", "Ab"];
const COLUMNS = "ABCDEFGHIJKLMN";

interface Written {
  literal: string;
  reference: string;
}

const excelLiteral = (text: string): string => `"${text.replaceAll('"', '""')}"`;

function leaf(random: Random): Written {
  const index = Math.floor(random() * TEXTS.length);
  return { literal: excelLiteral(TEXTS[index] ?? ""), reference: `${COLUMNS[index] ?? "A"}1` };
}

const shapes: ((parts: string[]) => string)[] = [
  ([x]) => `LEN(${x})`,
  ([x]) => `UPPER(${x})`,
  ([x, y]) => `${x}&${y}`,
  ([x, y, z]) => `SUBSTITUTE(${x},${y},${z})`,
  ([x, y]) => `IFERROR(FIND(${x},${y}),"none")`,
  ([x, y]) => `IF(TRUE,${x},${y})`,
  ([x, y]) => `IF(${x}=${y},1,2)`,
  ([x, y]) => `EXACT(${x},${y})`,
  ([x]) => `LEFT(${x},2)`,
  ([x, y]) => `TEXTJOIN("-",TRUE,${x},${y})`,
  ([x, y]) => `${x}<>${y}`,
  ([x]) => `COUNTIF(A1:N1,${x})`,
  ([x, y]) => `IFS(FALSE,${x},TRUE,${y})`,
];

function generated(random: Random, depth: number): Written {
  if (depth >= MAX_DEPTH || random() < LEAF_CHANCE) return leaf(random);
  const shape = pick(random, shapes);
  const parts = [generated(random, depth + 1), generated(random, depth + 1), leaf(random)];
  return { literal: shape(parts.map((part) => part.literal)), reference: shape(parts.map((part) => part.reference)) };
}

function answers(formulas: string[]): unknown[] {
  const data = formulas.map((formula) => [...TEXTS.map((text) => ({ v: text })), { v: formula }]);
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data }).data;
  return formulas.map((_, row) => cellAt(sheet, row, TEXTS.length));
}

const baseSeed = Number(process.env["LITERAL_SEED"] ?? Date.now() % 1_000_000);

describe("a text written as a literal and the same text in a cell", () => {
  it(`answer alike in ${GENERATED_CASES} generated formulas (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    const formulas = Array.from({ length: GENERATED_CASES }, () => generated(random, 0));
    const fromLiterals = answers(formulas.map((written) => `=${written.literal}`));
    const fromCells = answers(formulas.map((written) => `=${written.reference}`));
    formulas.forEach((written, index) => assert.deepEqual(fromLiterals[index], fromCells[index], `seed ${baseSeed}: =${written.literal}`));
  });
});
