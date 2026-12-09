// A literal in the evaluator's form (`\"` a quote) read by the sheet and range-chain passes: its text is never a
// reference, as in Excel (#1186). Rerun the generated check with EVALUATOR_FORM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluatorFormTokens, withEvaluatorLiteralsBlanked } from "../../src/engine/evaluatorFormTokens.ts";
import {
  withRangeChainsBoundedInEvaluatorForm,
  withSheetNamedOnceInEvaluatorForm,
  withSheetsWrittenInEvaluatorForm,
} from "../../src/engine/evaluatorFormReading.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { sheetOf } from "./writtenSheets.ts";

describe("withEvaluatorLiteralsBlanked", () => {
  it("blanks a literal's contents, escaped quotes and backslashes included, and keeps its length", () => {
    assert.equal(withEvaluatorLiteralsBlanked(String.raw`"a\":S!A1"`), `"________"`);
    assert.equal(withEvaluatorLiteralsBlanked(String.raw`LEN("a\\")&S!A1`), `LEN("___")&S!A1`);
    assert.equal(withEvaluatorLiteralsBlanked(String.raw`"\n"&"x"`), `"__"&"_"`);
    assert.equal(withEvaluatorLiteralsBlanked(`""&A1`), `""&A1`);
  });

  it("keeps a sheet name in apostrophes, a quote inside it included", () => {
    assert.equal(withEvaluatorLiteralsBlanked(`'A"B'!A1&"x"`), `'A"B'!A1&"_"`);
    assert.equal(withEvaluatorLiteralsBlanked(`'It''s'!A1&"'"`), `'It''s'!A1&"_"`);
  });

  it("blanks an unclosed literal to the end, an escaped last quote included", () => {
    assert.equal(withEvaluatorLiteralsBlanked(`"abc`), `"___`);
    assert.equal(withEvaluatorLiteralsBlanked(String.raw`"a\"`), `"___`);
    assert.equal(withEvaluatorLiteralsBlanked('"a\\'), `"__`);
    assert.equal(withEvaluatorLiteralsBlanked(`"`), `"`);
  });

  it("returns text without a literal, and the empty text, as it is", () => {
    ["", "S!A1:S!A2", "SUM(A1:A3)", "'My Sheet'!A1"].forEach((text) => assert.equal(withEvaluatorLiteralsBlanked(text), text));
  });
});

describe("evaluatorFormTokens", () => {
  it("reads a literal holding an escaped quote as one text token", () => {
    const tokens = evaluatorFormTokens(String.raw`LEN("a\":S!")`);
    assert.deepEqual(
      tokens.map((token) => [token.kind, token.text]),
      [
        ["word", "LEN"],
        ["other", "("],
        ["text", String.raw`"a\":S!"`],
        ["other", ")"],
      ],
    );
  });

  it("joins back to the text", () => {
    [String.raw`"x\"S!A1:S!A2"&S!A1:S!A2`, String.raw`"a\\"&'b''c'!A1`, `"unclosed`, ""].forEach((text) =>
      assert.equal(
        evaluatorFormTokens(text)
          .map((token) => token.text)
          .join(""),
        text,
      ),
    );
  });
});

describe("the sheet and range-chain passes in the evaluator's form", () => {
  it("leave the text of a literal alone", () => {
    [String.raw`"x\" S!A1:S!A2"`, String.raw`LEN("a\":s!")`, String.raw`"\"A1:S!B2"`, String.raw`"\"S!A1:S!A1:S!A2"`].forEach((text) => {
      assert.equal(withSheetsWrittenInEvaluatorForm(text, "S"), text);
      assert.equal(withSheetNamedOnceInEvaluatorForm(text), text);
      assert.equal(withRangeChainsBoundedInEvaluatorForm(text), text);
    });
  });

  it("still write a range beside such a literal", () => {
    assert.equal(withSheetNamedOnceInEvaluatorForm(String.raw`"a\""&SUM(Data!A1:Data!A3)`), String.raw`"a\""&SUM(Data!A1:A3)`);
    assert.equal(withSheetsWrittenInEvaluatorForm(String.raw`"a\""&SUM(Data!A1:Data!A3)`, "S"), String.raw`"a\""&SUM(Data!A1:A3)`);
  });
});

const BOOK = [sheetOf("Data", [[1], [2], [3]])];

/** What `formula` answers in A1 of a sheet beside Data. */
function answer(formula: string): CellValue {
  const [, own] = new SpreadsheetEngine().calculateWorkbook([...BOOK, sheetOf("S", [[formula]])]);
  return own?.data[0]?.[0] ?? "";
}

describe("a formula with a quote in its text", () => {
  it("answers the text as written", () => {
    assert.equal(formulaValue(`=LEN("a"":s!")`), 5);
    assert.equal(formulaValue(`="x"" S!A1:S!A2"`), `x" S!A1:S!A2`);
    assert.equal(formulaValue(`="""A1:S!B2"`), `"A1:S!B2`);
    assert.equal(formulaValue(`="""S!A1:S!A1:S!A2"`), `"S!A1:S!A1:S!A2`);
    assert.equal(formulaValue(`=ROWS(IF(TRUE,C1):C2)&"a"" S!A1:S!A2"`), `2a" S!A1:S!A2`);
    assert.equal(formulaValue(`=ROWS(INDEX(C1:C2,1):C2)&"a"" S!A1:S!A2"`), `2a" S!A1:S!A2`);
  });

  it("answers the text as written beside a call resolved to a reference on a sheet", () => {
    assert.equal(answer(`=ROWS(INDEX(Data!A1:A3,1):Data!A3)&"a"" S!A1:S!A2"`), `3a" S!A1:S!A2`);
    assert.equal(answer(`="a"" S!A1:S!A2"&ROWS(INDEX(Data!A1:A3,1):Data!A3)`), `a" S!A1:S!A23`);
    assert.equal(answer(`=ROWS(OFFSET(Data!A1,0,0,3,1):Data!A3)&"a"" S!A1:S!A2"`), `3a" S!A1:S!A2`);
    assert.equal(answer(`=ROWS(INDIRECT("Data!A1:Data!A3"):Data!A3)&"a"" S!A1:S!A2"`), `3a" S!A1:S!A2`);
  });

  it("still reads a range naming a sheet beside it", () => {
    assert.equal(answer(`=SUM(Data!A1:Data!A3)&"x"""`), `6x"`);
    assert.equal(answer(`="a"" Data!A1:Data!A3"&ROWS(Data!A1:Data!A3)`), `a" Data!A1:Data!A33`);
  });
});

const baseSeed = Number(process.env["EVALUATOR_FORM_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const MAX_PIECES = 6;
// Text pieces a literal may hold: quotes, escapes, and text that reads as a reference or range chain outside one.
const TEXT_PIECES = ['"', '"', "\\", "'", ":", "!", "S!A1", "A1", " ", "(", ")", ",", "A1:A2", "#REF!", "%", "@", "#", "TRUE", "1"];
const REFERENCE_PIECES = [
  "Sheet2!B2",
  "'S'!",
  "INDEX(A1:A2,1)",
  "A:A",
  "1:2",
  "S!A:A",
  "S!A1:S!A2",
  ":S!A1",
  "S!A1:S!A1:S!A2",
  "A1:S!B2",
  '" S!A1:S!A2',
  '"S!A1:S!A1:S!A2',
];
const PIECES = [...TEXT_PIECES, ...REFERENCE_PIECES];

/** A formula holding the literal `written` (in Excel's form), and what it answers for `text`, the literal's text. */
const PLACES: readonly ((written: string, text: string) => readonly [string, CellValue])[] = [
  (written, text) => [`=${written}`, text],
  (written, text) => [`=LEN(${written})`, text.length],
  (written, text) => [`=IF(TRUE,${written})`, text],
  (written, text) => [`=T(${written})&""`, text],
  (written, text) => [`=SUM(C1:C2)&${written}`, `0${text}`],
  (written, text) => [`=ROWS(INDEX(C1:C2,1):C2)&${written}`, `2${text}`],
  (written, text) => [`=ROWS(IF(TRUE,C1):C2)&${written}`, `2${text}`],
  (written, text) => [`=ROWS(INDEX(Data!A1:A3,1):Data!A3)&${written}`, `3${text}`],
  (written, text) => [`=ROWS(OFFSET(Data!A1,0,0,3,1):Data!A3)&${written}`, `3${text}`],
  (written, text) => [`=${written}&ROWS(IF(TRUE,Data!A1):Data!A3)`, `${text}3`],
];

function generatedText(random: Random): string {
  return Array.from({ length: 1 + Math.floor(random() * MAX_PIECES) }, () => pick(random, PIECES)).join("");
}

describe(`generated literals (seed ${baseSeed})`, () => {
  it("answer their text as written, wherever they stand", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const text = generatedText(random);
      const [formula, expected] = pick(random, PLACES)(`"${text.replaceAll('"', '""')}"`, text);
      assert.equal(answer(formula), expected, `seed ${baseSeed}: ${formula}`);
    });
  });
});
