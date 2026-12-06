// A number written in a formula past 15 significant digits keeps 15, the rest dropped, as Excel reads
// number text (#822); a literal of 15 digits or fewer is left as written. Rerun the generated checks
// with LITERAL_DIGITS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { literalAsRead, significantDigitCount, tokensWithLiteralsAsRead } from "../../src/engine/literalDigits.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const KEPT_DIGITS = 15;
const MOST_DIGITS = 20;
const LARGEST_EXPONENT = 330;
const LARGEST_LEADING_EXPONENT = 307;
const SMALLEST_LEADING_EXPONENT = -309;
const SMALLEST_NORMAL = 2.2250738585072014e-308;
const GENERATED = 600;
const SEED = Number(process.env["LITERAL_DIGITS_SEED"] ?? Date.now() % 1_000_000);

describe("number literals past 15 digits, against Excel's recorded answers", () => {
  recordedCases("literal-fifteen-digits-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("significantDigitCount", () => {
  it("counts from the first nonzero digit to the last", () => {
    assert.equal(significantDigitCount("1234567890123456"), 16);
    assert.equal(significantDigitCount("99999999999999990000"), 16);
    assert.equal(significantDigitCount("0.000123"), 3);
    assert.equal(significantDigitCount("00012.3400E-5"), 4);
    assert.equal(significantDigitCount(".5e+3"), 1);
  });

  it("counts no digits in zero", () => {
    assert.equal(significantDigitCount("0"), 0);
    assert.equal(significantDigitCount("0.000E5"), 0);
    assert.equal(significantDigitCount(""), 0);
  });
});

describe("literalAsRead", () => {
  it("drops the digits past the 15th, not rounding them", () => {
    assert.equal(literalAsRead("1234567890123456"), "1234567890123450");
    assert.equal(literalAsRead("99999999999999990000"), "99999999999999900000");
    assert.equal(literalAsRead("1.23456789012345678"), "1.23456789012345");
    assert.equal(literalAsRead("1.2345678901234567E+20"), "123456789012345000000");
    assert.equal(literalAsRead("0.000099999999999999999"), "0.0000999999999999999");
  });

  it("leaves a literal of 15 digits or fewer as written", () => {
    ["123456789012345", "1.00000000000000000000", "100000000000000000000000", "0.1E-5", "9.99999999999999E+307"].forEach((text) =>
      assert.equal(literalAsRead(text), text),
    );
  });

  it("reads one below the smallest normal double as 0 and leaves one it cannot read as written", () => {
    assert.equal(literalAsRead("2.2250738585072014E-308"), "0");
    assert.equal(literalAsRead("1234567890123456789E300"), "1234567890123456789E300");
  });
});

describe("tokensWithLiteralsAsRead", () => {
  it("rewrites only number tokens past 15 digits", () => {
    const tokens = formulaTokens('SUM({1.23456789012345678,A1})&"1234567890123456"&LOG10(2)');
    const read = tokensWithLiteralsAsRead(tokens)
      .map((token) => token.text)
      .join("");
    assert.equal(read, 'SUM({1.23456789012345,A1})&"1234567890123456"&LOG10(2)');
  });

  it("returns the same tokens when no literal passes 15 digits", () => {
    const tokens = formulaTokens("A1+123456789012345*1E+300-'Sheet 1234567890123456'!B2");
    assert.equal(tokensWithLiteralsAsRead(tokens), tokens);
  });
});

/** A literal of 1 to 20 significant digits, as an integer, a fraction or a mixed number, perhaps with an exponent. */
function generatedLiteral(random: Random): string {
  const count = 1 + Math.floor(random() * MOST_DIGITS);
  const digits = Array.from({ length: count }, (_, i) => String(i === 0 ? 1 + Math.floor(random() * 9) : Math.floor(random() * 10)));
  if (random() < 0.2) digits.fill("9", 1);
  const point = Math.floor(random() * (count + 1));
  const mantissa = point === 0 ? `0.000${digits.join("")}` : `${digits.slice(0, point).join("")}.${digits.slice(point).join("")}`;
  const exponent = random() < 0.5 ? "" : `E${pick(random, ["+", "-", ""])}${Math.floor(random() * LARGEST_EXPONENT)}`;
  return mantissa + exponent;
}

/** The decimal exponent of a literal's first significant digit, read from its text. */
function leadingExponent(text: string): number {
  const [mantissa = "", exponent = "0"] = text.split(/[Ee]/);
  const [whole = "", fraction = ""] = mantissa.split(".");
  const digits = whole + fraction;
  return Number(exponent) + whole.length - digits.search(/[1-9]/) - 1;
}

/** Independent reference: each significant digit past the 15th written as 0, the result read in JavaScript. */
function referenceLiteral(text: string): string {
  if (significantDigitCount(text) <= KEPT_DIGITS) return text;
  const lead = leadingExponent(text);
  if (lead > LARGEST_LEADING_EXPONENT || lead < SMALLEST_LEADING_EXPONENT) return text;
  const seen = { digits: 0 };
  const zeroed = text.replace(/^[\d.]+/, (mantissa) =>
    [...mantissa].map((char) => (/[1-9]/.test(char) || (/\d/.test(char) && seen.digits > 0) ? (++seen.digits > KEPT_DIGITS ? "0" : char) : char)).join(""),
  );
  return Math.abs(Number(zeroed)) < SMALLEST_NORMAL ? "0" : zeroed;
}

const TEMPLATES: readonly ((a: string, b: string) => string)[] = [
  (a, b) => `=${a}-${b}`,
  (a, b) => `=${a}*${b}`,
  (a, b) => `=${a}=${b}`,
  (a, b) => `=${a}>${b}`,
  (a) => `=VALUETOTEXT(${a})`,
  (a) => `=TEXT(${a},"0.00000000000000E+00")`,
  (a, b) => `=SUM({${a},${b}})`,
  (a, b) => `=INDEX({${a};${b}},2)`,
  (a) => `=ROUND(${a},2)`,
];

const answers = (formulas: string[]): unknown[] =>
  (new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data: formulas.map((v) => [{ v }]) }])[0]?.data ?? []).map((row) => row[0]);

describe(`generated literals (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const cases = Array.from({ length: GENERATED }, () => {
    const [a, b] = [generatedLiteral(random), generatedLiteral(random)];
    const sign = pick(random, ["", "-"]);
    const template = pick(random, TEMPLATES);
    return {
      written: template(sign + a, b),
      reference: template(sign + referenceLiteral(a), referenceLiteral(b)),
      short: Math.max(significantDigitCount(a), significantDigitCount(b)) <= KEPT_DIGITS,
    };
  });

  it("answers as the formula with each literal cut to 15 digits does", () => {
    const written = answers(cases.map(({ written }) => written));
    const reference = answers(cases.map(({ reference }) => reference));
    cases.forEach(({ written: formula }, i) => assert.deepEqual(written[i], reference[i], formula));
  });

  it("reads a formula of literals of 15 digits or fewer as it is written", () => {
    cases
      .filter(({ short }) => short)
      .forEach(({ written }) => {
        const tokens = formulaTokens(written);
        assert.equal(tokensWithLiteralsAsRead(tokens), tokens, written);
      });
  });
});
