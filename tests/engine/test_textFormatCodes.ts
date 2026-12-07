// TEXT format codes as Excel reads them where its en-US and ja-JP recordings agree (#686): letters
// that are no token, refused codes, the Buddhist year, numeral systems and fraction layout.
// Expected answers are Excel's, as formulon recorded them (tests/engine/fixtures/text-format-codes-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { textLetterRun } from "../../src/engine/formatCodeLetters.ts";
import { refusesFormatCode } from "../../src/engine/formatCodeRefusal.ts";
import { numeralSystemOf } from "../../src/engine/numeralSystems.ts";
import { digitByDigit } from "../../src/engine/doubleByteNumerals.ts";
import { formatNumber } from "../../src/engine/formatter.ts";
import { formulaValue } from "./formulaAnswers.ts";

describe("textLetterRun", () => {
  it("counts a letter that is no code, and a run of one or two a's", () => {
    assert.equal(textLetterRun("x", 0), 1);
    assert.equal(textLetterRun("TTTT", 1), 1);
    assert.equal(textLetterRun("Основной", 0), 1);
    assert.equal(textLetterRun("年", 0), 1);
    assert.equal(textLetterRun("aa", 0), 2);
    assert.equal(textLetterRun("Ab", 0), 1);
  });

  it("is 0 for a code letter, a weekday run, a full-width letter, a non-letter and past the end", () => {
    ["y", "M", "d", "h", "s", "e", "g", "b", "r", "n", "E"].forEach((letter) => assert.equal(textLetterRun(letter, 0), 0, letter));
    assert.equal(textLetterRun("aaa", 0), 0);
    assert.equal(textLetterRun("AAAA", 0), 0);
    assert.equal(textLetterRun("ｙ", 0), 0);
    ["0", "#", "/", " ", "-", ""].forEach((char) => assert.equal(textLetterRun(char, 0), 0, char));
    assert.equal(textLetterRun("", 0), 0);
    assert.equal(textLetterRun("x", 5), 0);
  });
});

describe("refusesFormatCode", () => {
  it("refuses an unknown bracket, two colours, n, a foreign General and a misplaced separator", () => {
    ["0;[Rot]0", "[Purple]0", "[Color57]0", "[色57]0.00", "[赤][青]0", "[Red][Blue]0", "[u]", "[ч]", "[€EUR]0.00"].forEach((code) =>
      assert.equal(refusesFormatCode(code), true, code),
    );
    ["n", "h:nn", "Standard", "G/표준0"].forEach((code) => assert.equal(refusesFormatCode(code), true, code));
    ["x/x", "/", "0/", "Д/ММ/ГГГГ", "0.0 ?/?", "#.##0 ?/?", "0:0", ":0", '"x":0'].forEach((code) => assert.equal(refusesFormatCode(code), true, code));
  });

  it("refuses more than 127 decimals, and a section ending in ja-JP's escape `!`", () => {
    [`0.${"0".repeat(128)}`, `0.${"#".repeat(128)}`, `0;0.${"?".repeat(128)}`, `0.${"0".repeat(128)}E+00`, "0;0;0;@!", "0!"].forEach((code) =>
      assert.equal(refusesFormatCode(code), true, code),
    );
    [`0.${"0".repeat(127)}`, `0."${"0".repeat(128)}"`, '0;0;0;@"!"', "0;0;0;@\\!", "!0"].forEach((code) => assert.equal(refusesFormatCode(code), false, code));
    assert.equal(formulaValue('=TEXT(1,"0."&REPT("0",128))'), "#VALUE!");
    assert.equal(formulaValue('=TEXT("hello","0;0;0;@!")'), "#VALUE!");
  });

  it("refuses a text section holding a digit, a placeholder or a date part", () => {
    ["@ 9", "@ 0", "text is @", "0;0;0;@ #"].forEach((code) => assert.equal(refusesFormatCode(code), true, code));
  });

  it("reads the codes Excel accepts, and those the locales disagree on", () => {
    const accepted = ["", "0.00", "#,##0", "[Red]0", "[COLOR10]0", "[h]:mm", "[MM]:ss", "[$€-407]#,##0", "[$-2000000]0", "[>=100]0", "[<=-1.5]0"];
    const alsoAccepted = [
      "yyyy/mm/dd",
      "m/d/yyyy h:mm AM/PM",
      "h:mm a/p",
      "上午/下午",
      "# ?/?",
      "0 1/8",
      "# #/#%",
      "0;[Blue]-0",
      "@",
      '0;0;0;"x"@',
      "yyyy-mm-dd;@",
    ];
    const keptAsToday = [
      "[DBNum1]0",
      "[赤]0",
      "[色12]0",
      "[水色]0",
      "General",
      "G/標準",
      "aaaa",
      "ggge",
      "rr",
      "0:",
      "0\\:0",
      '"n"0',
      "\\n0",
      "ｙｙｙｙ／ｍ／ｄ",
    ];
    [...accepted, ...alsoAccepted, ...keptAsToday].forEach((code) => assert.equal(refusesFormatCode(code), false, code));
  });
});

/** `digits` written in the numeral system `code` names (ASCII for none). */
const inSystem = (digits: string, code: string): string => {
  const system = numeralSystemOf(code);
  return system === null ? digits : digitByDigit(digits, system);
};

describe("numeral systems", () => {
  it("name the digits of the system in a locale code's top byte", () => {
    assert.equal(inSystem("1,234.50", "[$-2000000]0"), "١,٢٣٤.٥٠");
    assert.equal(inSystem("90", "[$-D000000]0"), "๙๐");
    assert.equal(inSystem("10", "[$-9000000]0"), "௧0");
    assert.equal(inSystem("1234567890", "[$-1B000000]0"), "一二三四五六七八九〇");
    assert.equal(inSystem("6", "[$-24000000]0"), "六");
  });

  it("leave ASCII digits without one, for a locale alone, an unknown system and no code", () => {
    ["[$-409]0", "[$€-407]0", "[$-x-sysdate]", "[$-1000000]0", "[$-14000000]0", "[$-28000000]0", "0.00", "", "[$-zz]"].forEach((code) =>
      assert.equal(numeralSystemOf(code), null, code),
    );
  });
});

describe("TEXT with these codes", () => {
  it("writes a letter that is no token, with a minus for a negative number", () => {
    assert.equal(formulaValue('=TEXT(5,"x")'), "x");
    assert.equal(formulaValue('=TEXT(-5,"x")'), "-x");
    assert.equal(formulaValue('=TEXT(-5,"""none""")'), "none");
    assert.equal(formulaValue('=TEXT(-5,"0;""neg""")'), "neg");
    assert.equal(formulaValue('=TEXT(TIME(13,4,5),"u:mm:ss")'), "u:04:05");
  });

  it("writes the Buddhist year, the Chinese meridiem and a numeral system", () => {
    assert.equal(formulaValue('=TEXT(45383,"bb/bbbb")'), "67/2567");
    assert.equal(formulaValue('=TEXT(0.25,"h:mm 上午/下午")'), "6:00 上午");
    assert.equal(formulaValue('=TEXT(-7,"[$-2000000]0;(0)")'), "(٧)");
    assert.equal(formulaValue('=TEXT(-7,"0;[$-2000000](0)")'), "(7)");
  });

  it("refuses a refused code for text too, and writes nothing for the empty code", () => {
    assert.equal(formulaValue('=TEXT("abc","text is @")'), "#VALUE!");
    assert.equal(formulaValue('=TEXT(42,"")'), "");
  });

  it("reads the era, weekday and [DBNum] codes as ja-JP", () => {
    assert.equal(formulaValue('=TEXT(45383,"aaaa")'), "月曜日");
    assert.equal(formulaValue('=TEXT(45383,"e")'), "6");
    assert.equal(formulaValue('=TEXT(1234,"[DBNum1]0")'), "一二三四");
  });

  it("leaves a cell's display of a refused code to its own reading", () => {
    assert.equal(formatNumber(5, "[Rot]0"), "5");
    assert.equal(formatNumber(0.7, "# ##/##"), "7/10");
    assert.equal(formatNumber(0.5, "0 1/8"), "0 1/8");
  });
});

interface RecordedCase {
  id: string;
  locale: string;
  file: string;
  formula: string;
  expect: string | number | boolean;
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "locale" in value && "file" in value && "formula" in value && "expect" in value;

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/text-format-codes-excel.json", import.meta.url), "utf8"));
const RECORDED_CASES: RecordedCase[] =
  typeof parsed === "object" && parsed !== null && "cases" in parsed && Array.isArray(parsed.cases) ? parsed.cases.filter(isRecordedCase) : [];

describe("TEXT format codes against Excel's recorded answers", () => {
  it("has the recorded cases", () => assert.ok(RECORDED_CASES.length > 0));

  RECORDED_CASES.forEach((recorded) => {
    it(`${recorded.locale} ${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assert.equal(formulaValue(recorded.formula), recorded.expect));
  });
});
