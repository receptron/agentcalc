// UNICODE.NORMALIZE, HIRAGANA and KATAKANA, which Excel and Google Sheets do not have. Checked against
// Python 3.13's unicodedata.normalize and jaconv 0.5.0 over generated strings
// (fixtures/unicode-kana-reference.json, from tests/tools/generate_unicode_kana_reference.py), the errors
// both ways, arrays, and generated strings against the identities each must keep. Generated cases print
// their seed; rerun one with UNICODE_KANA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { toHiragana, toKatakana } from "../../src/engine/functions/kana-conversion-math.ts";
import { normalizationFormOf, normalizedText, type NormalizationForm } from "../../src/engine/functions/unicode-normalize-math.ts";

const FORMS: readonly NormalizationForm[] = ["NFC", "NFD", "NFKC", "NFKD"];

interface NormalizeCase {
  text: string;
  NFC: string;
  NFD: string;
  NFKC: string;
  NFKD: string;
}
interface KanaCase {
  text: string;
  hiragana: string;
  katakana: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasTexts = (value: unknown, keys: readonly string[]): boolean => isRecord(value) && keys.every((key) => typeof value[key] === "string");
const isNormalizeCase = (value: unknown): value is NormalizeCase => hasTexts(value, ["text", ...FORMS]);
const isKanaCase = (value: unknown): value is KanaCase => hasTexts(value, ["text", "hiragana", "katakana"]);

const REFERENCE: unknown = JSON.parse(readFileSync(new URL("./fixtures/unicode-kana-reference.json", import.meta.url), "utf8"));

function casesOf<T>(key: string, isCase: (value: unknown) => value is T): T[] {
  const cases = isRecord(REFERENCE) ? REFERENCE[key] : undefined;
  assert.ok(Array.isArray(cases) && cases.length > 0 && cases.every(isCase), `the fixture holds ${key} cases`);
  return cases.filter(isCase);
}

/** What a formula answers for `text` read from a cell (A1) beside it. */
const answerFor = (text: string, call: string): unknown => spilledBeside(`=${call}`, [[text]])[0]?.[0];

describe("UNICODE.NORMALIZE against Python 3.13's unicodedata (Unicode 15.1.0)", () => {
  const cases = casesOf("normalize", isNormalizeCase);
  it("the fixture was made from Unicode 15.1.0", () => assert.equal(isRecord(REFERENCE) ? REFERENCE["unidataVersion"] : null, "15.1.0"));
  FORMS.forEach((form) => {
    it(`${form} of every generated string, through the rule and through the formula`, () =>
      cases.forEach((testCase) => {
        assert.equal(normalizedText(testCase.text, form), testCase[form], JSON.stringify(testCase.text));
        assert.equal(answerFor(testCase.text, `UNICODE.NORMALIZE(A1, "${form}")`), testCase[form], JSON.stringify(testCase.text));
      }));
  });
});

describe("HIRAGANA and KATAKANA against jaconv 0.5.0", () => {
  const cases = casesOf("kana", isKanaCase);
  it("kata2hira and hira2kata of every generated string, through the rule and through the formula", () =>
    cases.forEach((testCase) => {
      assert.equal(toHiragana(testCase.text), testCase.hiragana, testCase.text);
      assert.equal(toKatakana(testCase.text), testCase.katakana, testCase.text);
      assert.equal(answerFor(testCase.text, "HIRAGANA(A1)"), testCase.hiragana, testCase.text);
      assert.equal(answerFor(testCase.text, "KATAKANA(A1)"), testCase.katakana, testCase.text);
    }));
  it("converts the kana jaconv pairs and keeps those it does not", () => {
    assert.equal(toHiragana("ヴヵヶヽヾ"), "ゔゕゖゝゞ");
    assert.equal(toKatakana("ゔゕゖゝゞ"), "ヴヵヶヽヾ");
    assert.equal(toHiragana("ヷヸヹヺヿｶﾞ"), "ヷヸヹヺヿｶﾞ");
    assert.equal(toKatakana("ゟー・"), "ゟー・");
  });
  it("widens half-width katakana only when it is normalized first", () => {
    assert.equal(formulaValue('=HIRAGANA("ｶﾞｷﾞ")'), "ｶﾞｷﾞ");
    assert.equal(formulaValue('=HIRAGANA(UNICODE.NORMALIZE("ｶﾞｷﾞ", "NFKC"))'), "がぎ");
  });
});

const errorCode = (formula: string): string | null => {
  const value = formulaValue(formula);
  return isSpreadsheetErrorValue(value) ? value.code : typeof value === "string" && /^#[A-Z/0!?]+[!?A]?$/.test(value) ? value : null;
};

describe("the errors and readings of the three", () => {
  const cases: readonly (readonly [string, string])[] = [
    ['=UNICODE.NORMALIZE("a", "NFX")', "#VALUE!"],
    ['=UNICODE.NORMALIZE("a", "")', "#VALUE!"],
    ['=UNICODE.NORMALIZE("a", 1)', "#VALUE!"],
    ['=UNICODE.NORMALIZE(1/0, "NFC")', "#DIV/0!"],
    ['=UNICODE.NORMALIZE("a", NA())', "#N/A"],
    ["=HIRAGANA(NA())", "#N/A"],
    ["=KATAKANA(1/0)", "#DIV/0!"],
  ];
  cases.forEach(([formula, code]) => {
    it(`${formula} is ${code}`, () => assert.equal(errorCode(formula), code));
  });
  it("reads the form without regard to case or surrounding spaces", () => {
    assert.equal(formulaValue('=LEN(UNICODE.NORMALIZE("é", " nfd "))'), 2);
    assert.equal(normalizationFormOf("Nfkc"), "NFKC");
    assert.equal(normalizationFormOf("NFKC2"), null);
  });
  it("reads a number or a logical as its text", () => {
    assert.equal(formulaValue('=UNICODE.NORMALIZE(12.5, "NFC")'), "12.5");
    assert.equal(formulaValue("=KATAKANA(TRUE)"), "TRUE");
    assert.equal(formulaValue('=HIRAGANA("")'), "");
  });
  it("takes its arguments' count", () => {
    ['=UNICODE.NORMALIZE("a")', '=UNICODE.NORMALIZE("a", "NFC", 1)', "=HIRAGANA()", '=KATAKANA("a", "b")'].forEach((formula) =>
      assert.ok(errorCode(formula) !== null, formula),
    );
  });
  it("answers element by element over an array", () => {
    assert.deepEqual(spilledBeside('=UNICODE.NORMALIZE({"①","㈱"}, "NFKC")', [[]]), [["1", "(株)"]]);
    assert.deepEqual(spilledBeside('=KATAKANA({"あ";"い"})', [[]]), [["ア"], ["イ"]]);
    assert.deepEqual(spilledBeside('=HIRAGANA({"ア","イ"})', [[]]), [["あ", "い"]]);
  });
});

const SEED = Number(process.env["UNICODE_KANA_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
const LONGEST = 10;
// Kana of both scripts and both widths, marks, and other text.
const KANA_POOL = Array.from({ length: 0x3100 - 0x3041 }, (_, offset) => String.fromCodePoint(0x3041 + offset)).concat([..."ｶﾞﾊﾟｱｰ漢字abc 1①㈱é"]);
const TEXT_POOL = [...KANA_POOL, ..."AaÅÅéé①ﬁ가각ᄀ각ＡＢ²½ﾞﾟ"];

const randomText = (random: Random, pool: readonly string[]): string =>
  Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => pick(random, pool)).join("");

describe(`the three over generated strings (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const texts = Array.from({ length: TRIALS }, () => randomText(random, TEXT_POOL));
  it("each form is idempotent, and NFC of NFD is NFC", () =>
    texts.forEach((text) => {
      FORMS.forEach((form) => assert.equal(normalizedText(normalizedText(text, form), form), normalizedText(text, form), text));
      assert.equal(normalizedText(normalizedText(text, "NFD"), "NFC"), normalizedText(text, "NFC"), text);
    }));
  it("HIRAGANA leaves no paired katakana, KATAKANA no paired hiragana, and each undoes the other", () =>
    texts.forEach((text) => {
      const hiragana = toHiragana(text);
      assert.equal(toHiragana(hiragana), hiragana, text);
      assert.equal(toKatakana(toKatakana(text)), toKatakana(text), text);
      assert.equal(toKatakana(hiragana), toKatakana(text), text);
      assert.equal(toHiragana(toKatakana(text)), hiragana, text);
      assert.equal(Array.from(hiragana).length, Array.from(text).length, text);
    }));
});
