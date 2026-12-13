// Full-width code characters in a number format code (formatCodeWidth.ts): ja-JP reads them as their
// half-width counterparts, and keeps text written by a literal as written. Recorded answers in
// fixtures/fullwidth-format-code-excel.json. The generated check: a code spelled with full-width code
// characters answers as its half-width spelling, in TEXT and in the cell display, and the rule leaves
// a code whose full-width characters are all literal text as it is. Rerun with FULLWIDTH_CODE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { halfWidthFormatCode } from "../../src/engine/formatCodeWidth.ts";
import { formatNumber } from "../../src/engine/formatter.ts";
import { textOf } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("TEXT with full-width code characters, against Excel's recorded answers", () => {
  recordedCases("fullwidth-format-code-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("halfWidthFormatCode", () => {
  it("reads each full-width code character in half width", () => {
    assert.equal(halfWidthFormatCode("＃，＃＃０．００"), "#,##0.00");
    assert.equal(halfWidthFormatCode("ｙｙｙｙ／ｍ／ｄ　ｈ：ｍｍ"), "yyyy/m/d h:mm");
    assert.equal(halfWidthFormatCode("０．００Ｅ＋００；－０％"), "0.00E+00;-0%");
    assert.equal(halfWidthFormatCode("［Ｒｅｄ］［＞＝１００］０"), "[Red][>=100]0");
  });

  it("keeps quoted text, an escaped character and the fill and skip characters as written", () => {
    assert.equal(halfWidthFormatCode('０"０％"'), '0"０％"');
    assert.equal(halfWidthFormatCode("０\\０"), "0\\０");
    assert.equal(halfWidthFormatCode("＠＊Ａ"), "@*Ａ");
    assert.equal(halfWidthFormatCode("＿（０＿）"), "_（0_）");
    assert.equal(halfWidthFormatCode("０＊𠀋"), "0*𠀋");
  });

  it("reads the quote, escape and bracket marks in either width", () => {
    assert.equal(halfWidthFormatCode("０＂０＂"), '0"０"');
    assert.equal(halfWidthFormatCode('０"０＂０'), '0"０"0');
    assert.equal(halfWidthFormatCode("＼００"), "\\０0");
    assert.equal(halfWidthFormatCode("［ｈ］：ｍｍ"), "[h]:mm");
  });

  it("keeps a currency bracket's symbol as written and reads its locale", () => {
    assert.equal(halfWidthFormatCode("［＄＄－４１１］０"), "[$＄-411]0");
    assert.equal(halfWidthFormatCode("[$ＵＳＤ]０"), "[$ＵＳＤ]0");
  });

  it("leaves an unclosed quote's text and a lone bracket as they are", () => {
    assert.equal(halfWidthFormatCode('０"０'), '0"０');
    assert.equal(halfWidthFormatCode("［０"), "[0");
    assert.equal(halfWidthFormatCode("０\\"), "0\\");
    assert.equal(halfWidthFormatCode("０＊"), "0*");
  });

  it("returns a code without full-width forms, and the empty code, as it is", () => {
    ["", "#,##0.00", '"x"0', "[$€-407]0", "円0", "ｱ0", "￥0"].forEach((code) => assert.equal(halfWidthFormatCode(code), code));
  });

  it("keeps the code's length", () => {
    ["＃，＃＃０", '０"０"', "［＄＄－４１１］０", "＊𠀋０", "［０"].forEach((code) => assert.equal(halfWidthFormatCode(code).length, code.length, code));
  });
});

describe("the cell display with full-width code characters", () => {
  it("shows the number as the half-width code does", () => {
    assert.equal(formatNumber(1234.5, "＃，＃＃０．００"), formatNumber(1234.5, "#,##0.00"));
    assert.equal(formatNumber(0.25, "０％"), formatNumber(0.25, "0%"));
    assert.equal(formatNumber(45356, "ｙｙｙｙ／ｍ／ｄ"), "2024/3/5");
  });
});

const baseSeed = Number(process.env["FULLWIDTH_CODE_SEED"] ?? Date.now() % 1_000_000);
const CASES = 300;
const WIDEN_CHANCE = 0.5;
const LITERAL_CHANCE = 0.25;
const MAX_SECTIONS = 3;
const MAX_PIECES = 4;
const FULL_WIDTH_OFFSET = 0xfee0;
const ASCII_FIRST = 0x21;
const ASCII_LAST = 0x7e;
const CODE_PIECES = [
  "0",
  "#,##0.00",
  "0.0E+00",
  "0.00E-00",
  "0%",
  "# ?/?",
  "0/0",
  "??",
  "#",
  ".",
  ",",
  "yyyy/m/d",
  "yyyy-mm-dd",
  "h:mm:ss",
  "[h]:mm",
  "[mm]:ss",
  "AM/PM",
  "mmm",
  "dddd",
  "@",
  "-",
  "+",
  ":",
  "(",
  ")",
  " ",
  "$",
  "!",
  "[Red]",
  "[>=100]",
  "General",
  "G/標準",
  "[DBNum1]",
  "x",
];
// A literal: its marks (code, widened like any code character) around its text (kept as written).
const LITERAL_PIECES: readonly (readonly [string, string, string])[] = [
  ['"', "x", '"'],
  ['"', "０", '"'],
  ['"', "ＡＢ％", '"'],
  ["\\", "０", ""],
  ["\\", "－", ""],
  ["*", "-", ""],
  ["_", ")", ""],
  ["_", "（", ""],
  ["[$", "€-407", "]"],
  ["[$", "ＵＳＤ", "]"],
];
const VALUES: readonly (number | string)[] = [0, 1.5, -2.25, 1234.5, 0.25, 43832.75, 1e-5, 1e20, "ab"];

const wideForm = (character: string): string => {
  const codePoint = character.codePointAt(0) ?? 0;
  if (character === " ") return "　";
  return codePoint >= ASCII_FIRST && codePoint <= ASCII_LAST ? String.fromCodePoint(codePoint + FULL_WIDTH_OFFSET) : character;
};
const widened = (random: Random, code: string): string => Array.from(code, (character) => (random() < WIDEN_CHANCE ? wideForm(character) : character)).join("");

interface Spelling {
  half: string;
  full: string;
}

/** One piece of a code: a code piece, or a literal whose text stays as written in both spellings. */
function piece(random: Random): Spelling {
  if (random() >= LITERAL_CHANCE) {
    const code = pick(random, CODE_PIECES);
    return { half: code, full: widened(random, code) };
  }
  const [open, text, close] = pick(random, LITERAL_PIECES);
  return { half: open + text + close, full: widened(random, open) + text + widened(random, close) };
}

/** A code of one to three sections, in half width and with some of its code characters full width. */
function generatedCode(random: Random): Spelling {
  const sections = Array.from({ length: 1 + Math.floor(random() * MAX_SECTIONS) }, () =>
    Array.from({ length: 1 + Math.floor(random() * MAX_PIECES) }, () => piece(random)),
  );
  const joined = (spell: (each: Spelling) => string): string[] => sections.map((pieces) => pieces.map(spell).join(""));
  const separators = sections.map(() => widened(random, ";"));
  const interleave = (parts: string[]): string => parts.map((part, index) => (index === 0 ? part : `${separators[index] ?? ";"}${part}`)).join("");
  return { half: joined((each) => each.half).join(";"), full: interleave(joined((each) => each.full)) };
}

// A code whose full-width spelling closes a quote with `＂` holds one `"` where the half-width spelling holds two;
// a quote in a literal once ended it for the sheet passes, and the code's text was read as a reference (#1186).
const QUOTE_SEED = 153200;

describe("a full-width spelling with one half-width quote", () => {
  it("answers as the half-width code", () => {
    const full = 'ＡM/ＰＭ＂ＡＢ％"　;＼０mｍｍ0.０0Ｅ－0０ｙyｙｙ－mｍ－dｄ;??h:mm:ｓｓ!';
    const half = 'AM/PM"ＡＢ％" ;\\０mmm0.00E-00yyyy-mm-dd;??h:mm:ss!';
    [1e-5, 1.5, -2.25, 0].forEach((value) => assert.deepEqual(textOf(value, full), textOf(value, half), String(value)));
  });
});

[QUOTE_SEED, baseSeed].forEach((seed) => {
  describe(`generated full-width spellings (seed ${seed})`, () => {
    it("answer as the half-width code, in TEXT and in the cell display", () => {
      const random = seededRandom(seed);
      Array.from({ length: CASES }).forEach(() => {
        const { half, full } = generatedCode(random);
        const value = pick(random, VALUES);
        const label = `seed ${seed}: ${JSON.stringify(full)} ${JSON.stringify(half)} ${value}`;
        assert.deepEqual(textOf(value, full), textOf(value, half), label);
        if (typeof value === "number") assert.equal(formatNumber(value, full), formatNumber(value, half), label);
      });
    });

    it("leave a code whose full-width characters are all literal text as it is", () => {
      const random = seededRandom(seed);
      Array.from({ length: CASES }).forEach(() => {
        const { half } = generatedCode(random);
        assert.equal(halfWidthFormatCode(half), half, `seed ${seed}: ${JSON.stringify(half)}`);
      });
    });
  });
});
